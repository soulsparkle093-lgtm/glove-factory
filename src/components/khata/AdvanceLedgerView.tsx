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
  Link2,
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
  Unlink,
  WifiOff,
  X
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import {
  AdvanceEntry,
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
  findAutoMatchTargetForAdvanceParty,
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
import { AdminDeleteCodeModal } from '../common/AdminDeleteCodeModal';
import { ActionConfirmModal } from '../common/ActionConfirmModal';
import { exportStyledExcelTable } from '../../utils/styledExcelExport';

const DECLINED_LINKS_KEY = 'adv_declined_auto_links_v1';
const getMonogram = (name: string) => {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (name || 'P').slice(0, 2).toUpperCase();
};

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
    deleteAdvanceEntry,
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

  // Link Party to Cutter / Maker / Factory Staff Modal & Auto-match dismissal state
  const [linkingParty, setLinkingParty] = useState<AdvanceParty | null>(null);
  const [linkSearch, setLinkSearch] = useState('');
  const [isSavingLink, setIsSavingLink] = useState(false);
  const [openPartyActionMenuId, setOpenPartyActionMenuId] = useState<string | null>(null);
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

  useEffect(() => {
    if (!openPartyActionMenuId) return;
    const closeMenu = () => setOpenPartyActionMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [openPartyActionMenuId]);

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
      fileName: `advance-ledger-${selectedParty.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xlsx`,
      sheetName: selectedParty.name.slice(0, 31),
      title: `ADVANCE LEDGER — ${selectedParty.name.toUpperCase()}`,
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
    showToast(`Exported ${selectedParty.name} Advance Ledger Excel`);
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

      {/* TOP TITLE & SYNC BAR (Blue/White ERP Header) */}
      <div className="bg-white rounded-2xl border border-blue-200 px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
            <Coins className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
              Advance Ledger
            </h2>
            <p className="text-[11px] font-semibold text-slate-500">
              Cutter, Maker &amp; Staff Advances &bull; Real-Time Multi-Computer Sync &bull; Automatic Bill Recovery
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-blue-50 border border-blue-200 text-xs font-bold text-blue-700 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing...' : 'Sync Server'}</span>
          </button>
          <button
            type="button"
            onClick={() => setIsAuditModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-xs font-bold text-blue-800 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span>Audit Log ({auditLogs.length})</span>
          </button>
        </div>
      </div>

      {/* PERSISTENT TOP READY BUTTONS BAR */}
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
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold shadow-xs cursor-pointer whitespace-nowrap"
            >
              <Coins className="w-3.5 h-3.5" />
              <span>Advance Ledger</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isOnline}
            onClick={() => openAddPartyModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black bg-white hover:bg-blue-50 text-blue-800 border border-blue-300 shadow-xs transition cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / PDF</span>
          </button>
        </div>
      </div>

      {/* =====================================================================
          MASTER-DETAIL SPLIT VIEW (Blue/White Mobile-App Design)
          ===================================================================== */}
      <div className="flex flex-col lg:flex-row gap-4 items-start w-full min-w-0">
        {/* LEFT PANE: PARTY LIST (< lg visible only when no party selected; lg+ always visible) */}
        <div
          className={`w-full lg:w-[370px] xl:w-[410px] shrink-0 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex-col lg:sticky lg:top-[84px] lg:max-h-[calc(100vh-110px)] print:hidden ${
            selectedParty ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Sticky Top Net Summary (Blue/White) */}
          <div className="bg-blue-600 text-white px-4 py-3 shrink-0 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black tracking-tight truncate">
                  {activeCategoryName}
                </h3>
                <span className="text-[11px] font-semibold text-blue-100">
                  {filteredPartyRows.length} {filteredPartyRows.length === 1 ? 'Party' : 'Parties'}
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  downloadAdvancePartyListPdf({
                    tabLabel: activeCategoryName,
                    rows: filteredPartyRows,
                    totalBalance: dashboardTotals.totalBalance,
                    settings
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-[11px] font-bold text-white cursor-pointer shrink-0"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>View Report</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="bg-white rounded-xl px-3 py-2">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">You will get</span>
                <span className={`text-sm font-black font-mono tabular-nums ${YOU_GAVE_TEXT_CLASS}`}>
                  {formatCurrency(dashboardTotals.totalWillGet, settings.currency)}
                </span>
              </div>
              <div className="bg-white rounded-xl px-3 py-2">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">You will give</span>
                <span className={`text-sm font-black font-mono tabular-nums ${YOU_GOT_TEXT_CLASS}`}>
                  {formatCurrency(dashboardTotals.totalWillGive, settings.currency)}
                </span>
              </div>
            </div>
          </div>

          {/* Category Filters + Add Category + Combine + Search */}
          <div className="p-3 border-b border-slate-200 space-y-2.5 bg-blue-50/40 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setCombinedCategoryKeys(null);
                  setActiveCategory('all');
                }}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap border ${
                  !isCombineActive && activeCategory === 'all'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-50'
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
                    className={`group relative inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold transition ${
                      isActive
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-50'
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
                      <span className={`w-2 h-2 rounded-full shrink-0 ${isActive ? 'bg-white' : cat.colorDotClass}`} />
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
                      className={`p-0.5 rounded cursor-pointer transition-opacity ${
                        isActive ? 'hover:bg-white/20 text-white' : 'hover:bg-slate-200/80 text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <MoreVertical className="w-3 h-3" />
                    </button>
                    {isMenuOpen && (
                      <div
                        onClick={e => e.stopPropagation()}
                        className="absolute right-0 top-full mt-1 w-40 rounded-xl border border-slate-200 bg-white shadow-xl py-1 z-40"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenEditCategory(cat.key)}
                          className="w-full px-3 py-1.5 text-left text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2 cursor-pointer"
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
              <button
                type="button"
                onClick={handleOpenAddCategory}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 border border-blue-200 text-xs font-bold text-blue-700 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                <span>Add Category</span>
              </button>
              <button
                type="button"
                onClick={() => setIsCombineModalOpen(true)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer whitespace-nowrap transition ${
                  isCombineActive
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white hover:bg-blue-50 border-blue-200 text-blue-700'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>Combine Data</span>
              </button>
            </div>

            {isCombineActive && (
              <div className="rounded-xl bg-white border border-blue-200 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="font-black text-blue-700 block truncate">{activeCategoryName}</span>
                  <span className="text-[11px] text-slate-500">{filteredPartyRows.length} Parties sorted A–Z</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCombinedCategoryKeys(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-rose-50 border border-blue-200 text-[11px] font-bold text-blue-800 hover:text-rose-700 cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              </div>
            )}

            {/* Search Bar */}
            <div className="relative w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search party name, phone or bill no..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Scrollable Party Rows */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-200 bg-white min-h-[220px]">
            {filteredPartyRows.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-400 text-xs">
                <Coins className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                <p>No advance parties found in this section.</p>
              </div>
            ) : (
              filteredPartyRows.map(row => {
                const rowBalColor = getBalanceColor(row.balance);
                const isSelected = selectedParty?.id === row.party.id;
                const catKey = normalizeAdvanceCategoryKey(row.party.category);
                const linkButtonLabel = row.party.linkedTargetName
                  ? `Linked: ${row.party.linkedTargetName}`
                  : catKey === 'maker'
                    ? 'Link to Maker'
                    : catKey === 'job_holder'
                      ? 'Link to Staff'
                      : 'Link to Cutter';
                const isMenuOpen = openPartyActionMenuId === row.party.id;

                return (
                  <div
                    key={row.party.id}
                    onClick={() => {
                      setSelectedPartyId(row.party.id);
                      setKhataSearch('');
                    }}
                    className={`px-3.5 py-3 transition cursor-pointer flex items-center justify-between gap-2.5 ${
                      isSelected
                        ? 'bg-blue-50 border-l-4 border-l-blue-600'
                        : 'hover:bg-blue-50/40'
                    }`}
                  >
                    {/* Left: Monogram + Name + Date · Category */}
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div
                        className={`w-9 h-9 rounded-full font-black text-xs flex items-center justify-center shrink-0 border ${
                          isSelected
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-blue-50 text-blue-700 border-blue-200'
                        }`}
                      >
                        {getMonogram(row.party.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-bold text-sm text-slate-900 truncate">
                            {row.party.name}
                          </span>
                          {row.party.linkedTargetName && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                              <Link2 className="w-2.5 h-2.5" />
                              <span className="truncate max-w-[90px]">{row.party.linkedTargetName}</span>
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {formatKhataDateTime(row.lastActivityDate, row.lastActivityTs)} &bull;{' '}
                          <span className="font-semibold text-blue-700">{row.categoryLabel}</span>
                        </div>
                      </div>
                    </div>

                    {/* Right: Balance + 3-Dot Menu */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="text-right">
                        <div className={`text-sm font-black font-mono tabular-nums ${rowBalColor.textClass}`}>
                          {formatCurrency(Math.abs(row.balance), settings.currency)}
                        </div>
                        <div className={`text-[10px] font-bold ${rowBalColor.textClass}`}>
                          {rowBalColor.shortHint}
                        </div>
                      </div>

                      <div className="relative" onClick={e => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenPartyActionMenuId(prev => (prev === row.party.id ? null : row.party.id))
                          }
                          className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                          title="Party Options"
                          aria-label={`Options for ${row.party.name}`}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                        {isMenuOpen && (
                          <div className="absolute right-0 top-full mt-1 w-48 rounded-xl border border-slate-200 bg-white shadow-xl py-1 z-40">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenPartyActionMenuId(null);
                                setLinkSearch('');
                                setLinkingParty(row.party);
                              }}
                              className="w-full px-3 py-2 text-left text-xs font-bold text-blue-700 hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              <span>{linkButtonLabel}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenPartyActionMenuId(null);
                                openAddPartyModal(row.party);
                              }}
                              className="w-full px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                            >
                              <Edit className="w-3.5 h-3.5" />
                              <span>Edit Party</span>
                            </button>
                            {canDeleteRecords && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenPartyActionMenuId(null);
                                  setPartyToDelete(row.party);
                                }}
                                className="w-full px-3 py-2 text-left text-xs font-bold text-red-600 hover:bg-red-50 flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete Party</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Sticky Bottom Add Party Button */}
          <div className="p-3 bg-white border-t border-slate-200 shrink-0">
            <button
              type="button"
              disabled={!isOnline}
              onClick={() => openAddPartyModal()}
              className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>Add Advance Party</span>
            </button>
          </div>
        </div>

        {/* RIGHT PANE: SELECTED PARTY LEDGER OR EMPTY PLACEHOLDER */}
        <div
          className={`flex-1 min-w-0 w-full bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex-col ${
            selectedParty ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {selectedParty && selectedPartyStats ? (
            <>
              {/* Blue/White Party Header */}
              <div className="px-4 sm:px-5 py-4 bg-blue-600 text-white flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPartyId(null);
                      setKhataSearch('');
                    }}
                    className="lg:hidden mt-0.5 p-2 rounded-xl bg-white/15 border border-white/20 text-white hover:bg-white/25 cursor-pointer shrink-0 print:hidden"
                    title="Back to Party List"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="w-10 h-10 rounded-full bg-white text-blue-700 font-black text-xs flex items-center justify-center shrink-0 shadow-xs">
                    {getMonogram(selectedParty.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="text-base sm:text-lg font-black text-white truncate">
                        {selectedParty.name}
                      </h2>
                      <span className="px-2 py-0.5 rounded-md bg-white/20 border border-white/30 text-[10px] font-bold uppercase text-white">
                        {getAdvanceCategoryLabel(selectedParty.category, advanceCustomCategories, settings.ledgerCategoryMeta)}
                      </span>
                      {selectedParty.linkedTargetName && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500 text-white text-[10px] font-black uppercase">
                          <Link2 className="w-3 h-3" />
                          <span>Linked: {selectedParty.linkedTargetName}</span>
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-blue-100">
                      {selectedParty.phone && (
                        <span className="inline-flex items-center gap-1 font-mono font-semibold">
                          <Phone className="w-3 h-3" />
                          {selectedParty.phone}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => openAddPartyModal(selectedParty)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-white hover:underline cursor-pointer print:hidden disabled:opacity-50"
                      >
                        <Edit className="w-3 h-3" />
                        <span>Edit Party</span>
                      </button>
                    </div>
                  </div>
                </div>

                {(() => {
                  const partyColor = getBalanceColor(selectedPartyStats.balance);
                  return (
                    <div className="text-right rounded-xl px-3.5 py-2 bg-white shadow-xs shrink-0">
                      <div className={`text-lg sm:text-xl font-black font-mono tabular-nums ${partyColor.textClass}`}>
                        {formatCurrency(Math.abs(selectedPartyStats.balance), settings.currency)}
                      </div>
                      <div className={`text-[11px] font-black ${partyColor.textClass}`}>
                        {partyColor.englishFull}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Totals Strip */}
              <div className="px-4 sm:px-5 py-2 bg-blue-50/70 border-b border-blue-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-slate-500 font-semibold">Advance Given: </span>
                  <span className={`font-black font-mono ${YOU_GAVE_TEXT_CLASS}`}>
                    {formatCurrency(selectedPartyStats.totalGiven, settings.currency)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold">Recovered / Cut: </span>
                  <span className={`font-black font-mono ${YOU_GOT_TEXT_CLASS}`}>
                    {formatCurrency(selectedPartyStats.totalRecovered, settings.currency)}
                  </span>
                </div>
              </div>

              {/* Auto-Match Prompt Banner */}
              {selectedPartyAutoMatch && (
                <div className="px-4 sm:px-5 py-3 bg-blue-50 border-b border-blue-200 flex flex-wrap items-center justify-between gap-3 print:hidden">
                  <div className="flex items-center gap-2 text-xs">
                    <Link2 className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="font-bold text-slate-800">
                      Link <strong>{selectedParty.name}</strong> to {selectedPartyAutoMatch.moduleLabel}{' '}
                      <strong>{selectedPartyAutoMatch.targetName}</strong> for automatic two-way sync?
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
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
                      className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                    >
                      Yes, Link
                    </button>
                    <button
                      type="button"
                      onClick={() => declineAutoMatch(selectedParty.id)}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                </div>
              )}

              {/* Quick Action Strip (Link / Report / Excel / Print / Delete) */}
              <div className="px-4 sm:px-5 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center gap-2 print:hidden">
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => {
                    setLinkSearch('');
                    setLinkingParty(selectedParty);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-xs font-bold text-blue-700 cursor-pointer disabled:opacity-50"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>
                    {selectedParty.linkedTargetName
                      ? `Linked: ${selectedParty.linkedTargetName}`
                      : normalizeAdvanceCategoryKey(selectedParty.category) === 'maker'
                        ? 'Link to Maker'
                        : normalizeAdvanceCategoryKey(selectedParty.category) === 'job_holder'
                          ? 'Link to Staff'
                          : 'Link to Cutter'}
                  </span>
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 border border-blue-200 text-xs font-bold text-blue-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Report PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportPartyKhataExcel}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-slate-200 text-xs font-bold text-emerald-700 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                {canDeleteRecords && (
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => setPartyToDelete(selectedParty)}
                    className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-xs font-bold text-red-700 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Party</span>
                  </button>
                )}
              </div>

              {/* Search inside Ledger */}
              <div className="px-4 sm:px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 print:hidden">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search by Bill No / Ref No, Detail, or Date"
                    value={khataSearch}
                    onChange={e => setKhataSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 bg-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Clean 3-Column Mobile-App Ledger View: Entries | Advance Given | Recovered / Cut */}
              <div className="bg-white flex-1">
                <div className="px-4 sm:px-5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <div className="min-w-0 flex-1">Entries</div>
                  <div className={`w-[86px] sm:w-[115px] text-right shrink-0 ${YOU_GAVE_TEXT_CLASS}`}>You Gave</div>
                  <div className={`w-[86px] sm:w-[115px] text-right shrink-0 ${YOU_GOT_TEXT_CLASS}`}>You Got</div>
                  <div className="w-[54px] sm:w-[82px] text-right shrink-0 print:hidden">Action</div>
                </div>

                {selectedPartyKhataRows.length === 0 ? (
                  <div className="py-14 px-4 text-center text-slate-400 text-xs sm:text-sm">
                    <Coins className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                    <p>No advance entries recorded for {selectedParty.name} yet.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {selectedPartyKhataRows.map(row => {
                      const rowColor = getBalanceColor(row.balance);
                      return (
                        <div
                          key={row.entry.id}
                          className="px-4 sm:px-5 py-3 bg-white hover:bg-blue-50/40 transition flex items-center justify-between gap-2"
                        >
                          {/* Left: Date & Time + Ref + Detail + Running Bal */}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-mono text-slate-500">
                                {formatKhataDateTime(row.date, row.createdAt)}
                              </span>
                              {row.refNo && row.refNo !== '-' && (
                                <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-mono text-[10px] font-bold">
                                  {row.refNo}
                                </span>
                              )}
                              {row.entry.type === 'correction' && (
                                <span className="px-1.5 py-0.5 rounded bg-blue-100 text-[9px] font-bold text-blue-800">
                                  Correction
                                </span>
                              )}
                            </div>
                            <div className="text-xs sm:text-sm font-bold text-slate-900 mt-0.5 break-words">
                              {row.detail}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono font-bold ${rowColor.badgeClass}`}>
                                Bal. {formatCurrency(Math.abs(row.balance), settings.currency)} ({rowColor.shortHint})
                              </span>
                              {row.entry.createdBy && (
                                <span className="text-[10px] text-slate-400">
                                  By {row.entry.createdBy}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Middle: You Gave (Red) */}
                          <div className={`w-[86px] sm:w-[115px] text-right font-mono tabular-nums text-xs sm:text-sm font-black shrink-0 ${YOU_GAVE_TEXT_CLASS}`}>
                            {row.givenDebit > 0 ? formatCurrency(row.givenDebit, settings.currency) : '-'}
                          </div>

                          {/* Right: You Got (Green) */}
                          <div className={`w-[86px] sm:w-[115px] text-right font-mono tabular-nums text-xs sm:text-sm font-black shrink-0 ${YOU_GOT_TEXT_CLASS}`}>
                            {row.recoveredCredit > 0 ? formatCurrency(row.recoveredCredit, settings.currency) : '-'}
                          </div>

                          {/* Actions: Adjust / Delete */}
                          <div className="w-[54px] sm:w-[82px] flex items-center justify-end gap-1 shrink-0 print:hidden">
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
                              className="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[10px] font-bold text-blue-700 cursor-pointer disabled:opacity-50"
                              title="Adjust Entry"
                            >
                              Adjust
                            </button>
                            {canDeleteRecords && (
                              <button
                                type="button"
                                disabled={!isOnline}
                                onClick={() => setEntryToDelete(row.entry)}
                                className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                                title="Delete Entry"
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

              {/* Sticky Bottom YOU GAVE / YOU GOT Action Bar */}
              <div className="sticky bottom-0 z-20 px-4 sm:px-5 py-3 bg-white border-t border-slate-200 grid grid-cols-2 gap-3 print:hidden shadow-[0_-4px_12px_rgba(15,23,42,0.06)]">
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => openEntryModal('advance_given', selectedParty.id)}
                  className={`py-3 px-4 rounded-xl font-black text-xs sm:text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${YOU_GAVE_BTN_CLASS}`}
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>YOU GAVE {settings.currency}</span>
                </button>
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => openEntryModal('advance_recovered', selectedParty.id)}
                  className={`py-3 px-4 rounded-xl font-black text-xs sm:text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${YOU_GOT_BTN_CLASS}`}
                >
                  <ArrowDownLeft className="w-4 h-4" />
                  <span>YOU GOT {settings.currency}</span>
                </button>
              </div>
            </>
          ) : (
            /* Desktop Empty State when no party selected yet */
            <div className="py-24 px-6 text-center flex flex-col items-center justify-center">
              <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center mb-4">
                <Coins className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-black text-slate-900">Select an Advance Party</h3>
              <p className="text-xs sm:text-sm text-slate-500 max-w-sm mt-1">
                Click any Cutter, Maker, or Staff party from the left list to view their ledger and record advances or recoveries.
              </p>
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => openAddPartyModal()}
                className="mt-5 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                <span>Add New Advance Party</span>
              </button>
            </div>
          )}
        </div>
      </div>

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
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-700">Category *</label>
                  <button
                    type="button"
                    onClick={() => setIsAddCatOpen(true)}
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
                className="py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs cursor-pointer disabled:opacity-50"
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
