import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Check,
  ChevronRight,
  Download,
  Edit3,
  FileText,
  Filter,
  Layers,
  PackageCheck,
  Plus,
  Printer,
  Scissors,
  Search,
  Send,
  Trash2,
  TrendingUp,
  X
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { addDaysToYMD, formatDate, getTodayKarachiDate, toPlainDateYMD } from '../utils/factoryFormatters';
import { openArticleCuttingPdfPreview } from '../utils/articlePdfHelper';
import {
  DAILY_PAGE_TYPE_LABELS,
  generateDailyActivityClosingPdfDocument,
  generateDailyPagePdfDocument
} from '../utils/orderPdfExport';
import { openPdfInViewer } from '../utils/pdfViewerBus';
import {
  CustomerOrder,
  DailyPage,
  DailyPageRow,
  DailyPageType
} from '../types/factory';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { DuplicateConfirmModal } from '../components/common/DuplicateConfirmModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { buildSameEntryMessage } from '../utils/formHelpers';

type ActivityFilterMode = 'all' | 'export' | 'cutting';
type MainTabMode = 'register' | 'closing';
type RegisterSubView = 'list' | 'entry' | 'detail';

interface CuttingDetailRow {
  key: string;
  date: string;
  orderId?: string;
  orderNo: string;
  customer: string;
  article: string;
  billNo: string;
  sizeCounts: Map<string, number>;
  sizeBreakdown: string;
  totalPairs: number;
}

interface ExportOutDetailRow {
  key: string;
  date: string;
  customerName: string;
  orderId?: string;
  orderNo: string;
  article: string;
  billNos: string[];
  sizeCounts: Map<string, number>;
  sizeBreakdown: string;
  totalPairsOut: number;
}

interface DeliveredDetailRow {
  id: string;
  date: string;
  gatePassNo: string;
  customerName: string;
  orderId?: string;
  orderNo: string;
  article: string;
  size: string;
  pairs: number;
}

const DAILY_PAGE_TYPE_OPTIONS: Array<{
  type: DailyPageType;
  label: string;
  shortLabel: string;
  hint: string;
  badgeClass: string;
}> = [
  {
    type: 'cutting',
    label: 'Cutting Detail',
    shortLabel: 'Cutting Detail',
    hint: 'Daily cutting receiving entries (Customer, Order, Article, Cutter, GP/Bill, Size, Pairs)',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-300'
  },
  {
    type: 'export',
    label: 'Export / Out Detail',
    shortLabel: 'Export / Out Detail',
    hint: 'Daily outward export / dispatch bills (Customer, Order, Article, Bill No, Size, Pairs)',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-300'
  },
  {
    type: 'delivered',
    label: 'Cut to Pack / Delivered Detail',
    shortLabel: 'Cut to Pack / Delivered',
    hint: 'Cut to pack / gate pass deliveries (Customer, Order, Article, Gate Pass No, Size, Pairs)',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300'
  },
  {
    type: 'receiving',
    label: 'Receiving Detail',
    shortLabel: 'Receiving Detail',
    hint: 'Stock & party receiving detail (Party / Source, Order, Article, Bill / Ref No, Size, Pairs)',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-300'
  },
  {
    type: 'other',
    label: 'Other Detail',
    shortLabel: 'Other Detail',
    hint: 'Other daily factory log / notes (Description, Party / Ref, Article, Size, Qty)',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300'
  }
];

const getTypeMeta = (t: DailyPageType) =>
  DAILY_PAGE_TYPE_OPTIONS.find(o => o.type === t) || DAILY_PAGE_TYPE_OPTIONS[0];

const formatSizeMap = (map: Map<string, number>): string => {
  const entries = Array.from(map.entries()).filter(([, qty]) => qty !== 0);
  if (entries.length === 0) return '-';
  entries.sort(([a], [b]) => {
    const nA = parseFloat(a);
    const nB = parseFloat(b);
    if (!isNaN(nA) && !isNaN(nB)) return nA - nB;
    return a.localeCompare(b, undefined, { numeric: true });
  });
  return entries.map(([sz, qty]) => `${sz}: ${qty.toLocaleString()}`).join(', ');
};

const createEmptyDailyRow = (): DailyPageRow => ({
  id: `dprow-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  customerName: '',
  partyName: '',
  orderId: '',
  orderNo: '',
  article: '',
  cutterId: '',
  cutterName: '',
  billNo: '',
  gatePassNo: '',
  size: 'Standard',
  pairs: 0,
  rate: 0,
  amount: 0,
  description: '',
  notes: ''
});

export const DailyActivityReportPage: React.FC = () => {
  const {
    orders = [],
    parties = [],
    cutters = [],
    orderCompanies = [],
    cuttingEntries = [],
    cuttingTransactions = [],
    cuttings = [],
    deletedCuttingIdsList = [],
    deliveryHistory = [],
    orderDispatchHistory = [],
    deletedDeliveryIdsList = [],
    extraCuttingTransfers = [],
    cuttingStockTransfers = [],
    exportBills = [],
    invoices = [],
    extraCuttingSales = [],
    stitchingHistory = [],
    receiveBills = [],
    stockLedger = [],
    dailyPages = [],
    addDailyPage,
    updateDailyPage,
    deleteDailyPage,
    canDeleteRecords,
    getOrderDerivedMetrics,
    settings,
    setSelectedOrderId,
    setSelectedCompanyName,
    setActiveModule,
    showToast
  } = useFactory();

  const todayStr = getTodayKarachiDate();
  const yesterdayStr = addDaysToYMD(todayStr, -1);

  // Main View Toggle (Register Diary default, Closing Summary optional)
  const [mainTab, setMainTab] = useState<MainTabMode>('register');

  // Register Diary States
  const [registerSubView, setRegisterSubView] = useState<RegisterSubView>('list');
  const [searchDate, setSearchDate] = useState<string>('');
  const [searchText, setSearchText] = useState<string>('');

  // Step 1 Create Modal State
  const [isStep1Open, setIsStep1Open] = useState(false);
  const [step1Date, setStep1Date] = useState<string>(todayStr);
  const [step1Type, setStep1Type] = useState<DailyPageType | null>(null);
  const [step1Title, setStep1Title] = useState<string>('');

  // Step 2 Entry / Edit Page State
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [draftDate, setDraftDate] = useState<string>(todayStr);
  const [draftType, setDraftType] = useState<DailyPageType>('cutting');
  const [draftTitle, setDraftTitle] = useState<string>('');
  const [draftRows, setDraftRows] = useState<DailyPageRow[]>([createEmptyDailyRow()]);
  const [isSavingPage, setIsSavingPage] = useState(false);

  // Detail View + Delete Confirm State
  const [viewingPageId, setViewingPageId] = useState<string | null>(null);
  const [pageToDelete, setPageToDelete] = useState<DailyPage | null>(null);
  const [isDeletingPage, setIsDeletingPage] = useState(false);
  const [duplicateDailyConfirm, setDuplicateDailyConfirm] = useState<{
    message: string;
    onConfirmAdd: () => Promise<void>;
  } | null>(null);

  // Diary Filters + Closing Summary States
  const [diaryTypeFilter, setDiaryTypeFilter] = useState<'all' | 'cutting' | 'export'>('all');
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [filterMode, setFilterMode] = useState<ActivityFilterMode>('all');

  const deletedCuttingSet = useMemo(() => new Set(deletedCuttingIdsList), [deletedCuttingIdsList]);
  const deletedDeliverySet = useMemo(() => new Set(deletedDeliveryIdsList), [deletedDeliveryIdsList]);

  const findLinkedOrder = (orderId?: string, orderNo?: string, customerName?: string): CustomerOrder | undefined => {
    if (orderId) {
      const byId = orders.find(o => o.id === orderId);
      if (byId) return byId;
    }
    if (orderNo && orderNo !== '-' && orderNo !== 'DirectStock') {
      const custNorm = (customerName || '').trim().toLowerCase();
      return (
        orders.find(
          o =>
            o.orderNo.trim().toLowerCase() === orderNo.trim().toLowerCase() &&
            (!custNorm || o.customerName.trim().toLowerCase() === custNorm)
        ) || orders.find(o => o.orderNo.trim().toLowerCase() === orderNo.trim().toLowerCase())
      );
    }
    return undefined;
  };

  // Distinct customer/party suggestions for quick entry
  const customerNameOptions = useMemo(() => {
    const names = new Set<string>();
    orders.forEach(o => {
      if (o.customerName?.trim()) names.add(o.customerName.trim());
    });
    orderCompanies.forEach(c => {
      if (c.name?.trim()) names.add(c.name.trim());
    });
    parties.forEach(p => {
      if (p.name?.trim()) names.add(p.name.trim());
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [orders, orderCompanies, parties]);

  // Sequence badges (2), (3) for multiple pages on same Date + Type (never merge!)
  const pageSequenceSuffixMap = useMemo(() => {
    const grouped = new Map<string, DailyPage[]>();
    dailyPages.forEach(p => {
      const key = `${p.date}___${p.type}`;
      const list = grouped.get(key) || [];
      list.push(p);
      grouped.set(key, list);
    });
    const suffixMap = new Map<string, number>();
    grouped.forEach(list => {
      if (list.length <= 1) return;
      const asc = [...list].sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
      asc.forEach((p, idx) => {
        if (idx > 0) suffixMap.set(p.id, idx + 1);
      });
    });
    return suffixMap;
  }, [dailyPages]);

  const filteredDailyPages = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return dailyPages.filter(p => {
      if (searchDate && p.date !== searchDate) return false;
      if (diaryTypeFilter === 'cutting' && p.type !== 'cutting') return false;
      if (diaryTypeFilter === 'export' && p.type !== 'export') return false;
      if (!q) return true;
      const typeLabel = (DAILY_PAGE_TYPE_LABELS[p.type] || p.type).toLowerCase();
      if (p.date.toLowerCase().includes(q)) return true;
      if (formatDate(p.date).toLowerCase().includes(q)) return true;
      if (typeLabel.includes(q)) return true;
      if ((p.title || '').toLowerCase().includes(q)) return true;
      return (p.rows || []).some(
        r =>
          (r.customerName || '').toLowerCase().includes(q) ||
          (r.partyName || '').toLowerCase().includes(q) ||
          (r.orderNo || '').toLowerCase().includes(q) ||
          (r.article || '').toLowerCase().includes(q) ||
          (r.billNo || '').toLowerCase().includes(q) ||
          (r.gatePassNo || '').toLowerCase().includes(q) ||
          (r.cutterName || '').toLowerCase().includes(q)
      );
    });
  }, [dailyPages, searchDate, diaryTypeFilter, searchText]);

  const viewingPage = useMemo(
    () => (viewingPageId ? dailyPages.find(p => p.id === viewingPageId) || null : null),
    [dailyPages, viewingPageId]
  );

  // =========================================================================
  // REGISTER DIARY HANDLERS
  // =========================================================================
  const handleOpenStep1Modal = () => {
    setStep1Date(todayStr);
    setStep1Type(null);
    setStep1Title('');
    setIsStep1Open(true);
  };

  const handleConfirmStep1 = () => {
    if (!step1Type) {
      showToast('Pehle Page Type select karein.', 'error');
      return;
    }
    setIsStep1Open(false);
    setEditingPageId(null);
    setDraftDate(step1Date || todayStr);
    setDraftType(step1Type);
    setDraftTitle(step1Title.trim());
    setDraftRows([
      {
        ...createEmptyDailyRow(),
        cutterId: step1Type === 'cutting' && cutters[0] ? cutters[0].id : '',
        cutterName: step1Type === 'cutting' && cutters[0] ? cutters[0].name : ''
      }
    ]);
    setRegisterSubView('entry');
  };

  const handleStartEditPage = (page: DailyPage) => {
    setEditingPageId(page.id);
    setDraftDate(page.date);
    setDraftType(page.type);
    setDraftTitle(page.title || '');
    setDraftRows(
      page.rows && page.rows.length > 0
        ? page.rows.map(r => ({ ...r }))
        : [createEmptyDailyRow()]
    );
    setRegisterSubView('entry');
  };

  const handleAddDraftRow = () => {
    setDraftRows(prev => [
      ...prev,
      {
        ...createEmptyDailyRow(),
        cutterId: draftType === 'cutting' && cutters[0] ? cutters[0].id : '',
        cutterName: draftType === 'cutting' && cutters[0] ? cutters[0].name : ''
      }
    ]);
  };

  const handleRemoveDraftRow = (rowId: string) => {
    setDraftRows(prev => {
      if (prev.length <= 1) return [createEmptyDailyRow()];
      return prev.filter(r => r.id !== rowId);
    });
  };

  const updateDraftRow = (rowId: string, patch: Partial<DailyPageRow>) => {
    setDraftRows(prev => prev.map(r => (r.id === rowId ? { ...r, ...patch } : r)));
  };

  const handleSelectOrderForRow = (rowId: string, orderId: string) => {
    const ord = orders.find(o => o.id === orderId);
    if (!ord) {
      updateDraftRow(rowId, { orderId: '', orderNo: '' });
      return;
    }
    const firstItem = ord.items?.[0];
    const firstArt = firstItem?.title || firstItem?.gloveType || firstItem?.article || '';
    const firstCustomSz = firstItem?.customSizes?.[0]?.size;
    const defaultSize =
      firstCustomSz ||
      (firstItem?.sizes?.small ? 'Small' : firstItem?.sizes?.medium ? 'Medium' : firstItem?.sizes?.large ? 'Large' : firstItem?.sizes?.xl ? 'XL' : firstItem?.sizes?.xxl ? 'XXL' : 'Standard');
    const rate = Number(firstItem?.manualUnitRate ?? firstItem?.rate) || 0;
    updateDraftRow(rowId, {
      orderId: ord.id,
      orderNo: ord.orderNo,
      customerName: ord.customerName,
      article: firstArt || undefined,
      size: defaultSize,
      rate
    });
  };

  const handleSelectArticleForRow = (rowId: string, row: DailyPageRow, articleName: string) => {
    const ord = row.orderId ? orders.find(o => o.id === row.orderId) : undefined;
    const matchedItem = ord?.items?.find(
      i => (i.title || i.gloveType || i.article || '').trim().toLowerCase() === articleName.trim().toLowerCase()
    );
    const rate = matchedItem ? Number(matchedItem.manualUnitRate ?? matchedItem.rate) || row.rate || 0 : row.rate;
    updateDraftRow(rowId, { article: articleName, rate });
  };

  const executeSaveDailyPage = async (validRows: DailyPageRow[]) => {
    setIsSavingPage(true);
    try {
      const normalizedRows: DailyPageRow[] = validRows.map(r => {
        const pairs = Math.max(0, Number(r.pairs) || 0);
        const rate = Number(r.rate) || 0;
        const amount = Number(r.amount) > 0 ? Number(r.amount) : pairs * rate;
        return {
          ...r,
          pairs,
          rate,
          amount,
          size: (r.size || 'Standard').trim() || 'Standard'
        };
      });

      if (editingPageId) {
        const saved = await updateDailyPage(editingPageId, {
          date: draftDate,
          type: draftType,
          title: draftTitle,
          rows: normalizedRows
        });
        showToast('Daily Page updated & synced successfully.', 'success');
        setViewingPageId(saved.id);
        setRegisterSubView('detail');
      } else {
        await addDailyPage({
          date: draftDate,
          type: draftType,
          title: draftTitle,
          rows: normalizedRows
        });
        showToast('Daily Page saved & synced to ERP records.', 'success');
        setRegisterSubView('list');
      }
    } catch (err: any) {
      showToast(err?.message || 'Daily Page save karne mein error aya.', 'error');
    } finally {
      setIsSavingPage(false);
    }
  };

  const handleSaveDailyPage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPage) return;

    const validRows = draftRows.filter(r => {
      const pairs = Number(r.pairs) || 0;
      const hasContent =
        pairs > 0 ||
        Boolean((r.article || '').trim()) ||
        Boolean((r.description || '').trim());
      return hasContent;
    });

    if (validRows.length === 0) {
      showToast('Kam se kam 1 row mein Article / Pairs enter karein.', 'error');
      return;
    }

    if (draftType !== 'other') {
      const missingPairs = validRows.some(r => (Number(r.pairs) || 0) <= 0);
      if (missingPairs) {
        showToast('Har row mein Pairs 0 se zyada honay chahiye.', 'error');
        return;
      }
      if (draftType === 'cutting' || draftType === 'delivered' || draftType === 'export') {
        const missingArt = validRows.some(r => !(r.article || '').trim());
        if (missingArt) {
          showToast('Har row mein Article select ya enter karein.', 'error');
          return;
        }
      }
      if (draftType === 'delivered' || draftType === 'export') {
        const missingCust = validRows.some(r => !(r.customerName || '').trim());
        if (missingCust) {
          showToast('Har row mein Customer Name enter karein.', 'error');
          return;
        }
      }
    }

    const norm = (v?: string) => (v || '').trim().toLowerCase();
    const normSz = (v?: string) => (v || '').trim().replace(/^size\s+/i, '').toLowerCase() || 'standard';
    const targetDate = (draftDate || '').slice(0, 10);

    let matchedDupRow: DailyPageRow | undefined;
    if (!editingPageId) {
      matchedDupRow = validRows.find((r, idx) => {
        const rPairs = Math.max(0, Number(r.pairs) || 0);
        if (rPairs <= 0) return false;
        const rArt = norm(r.article);
        const rSz = normSz(r.size);
        const rActor = norm(draftType === 'cutting' ? r.cutterName : (r.customerName || r.partyName));
        const rOrdNo = norm(r.orderNo);
        const rOrdId = r.orderId || '';

        const dupInBatch = validRows.slice(0, idx).some(prev => {
          if (Math.abs((Number(prev.pairs) || 0) - rPairs) >= 0.01) return false;
          if (norm(prev.article) !== rArt || normSz(prev.size) !== rSz) return false;
          const pActor = norm(draftType === 'cutting' ? prev.cutterName : (prev.customerName || prev.partyName));
          return (!rActor && !pActor) || pActor === rActor;
        });
        if (dupInBatch) return true;

        const dupInDailyPages = (dailyPages || []).some(p => {
          if (p.id === editingPageId || p.type !== draftType) return false;
          if ((p.date || '').slice(0, 10) !== targetDate) return false;
          return (p.rows || []).some(pr => {
            if (Math.abs((Number(pr.pairs) || 0) - rPairs) >= 0.01) return false;
            if (norm(pr.article) !== rArt || normSz(pr.size) !== rSz) return false;
            const prActor = norm(draftType === 'cutting' ? pr.cutterName : (pr.customerName || pr.partyName));
            if (rActor && prActor !== rActor) return false;
            if (rOrdId && pr.orderId && pr.orderId !== rOrdId) return false;
            if (rOrdNo && pr.orderNo && norm(pr.orderNo) !== rOrdNo) return false;
            return true;
          });
        });
        if (dupInDailyPages) return true;

        if (draftType === 'cutting') {
          return (cuttingEntries || []).some(e => {
            if (e.isDeleted || e.type !== 'RECEIVE') return false;
            if ((e.date || '').slice(0, 10) !== targetDate) return false;
            if (norm(e.articleTitle || e.article) !== rArt) return false;
            if (normSz(e.sizeName || e.size) !== rSz) return false;
            if (Math.abs(Math.abs(Number(e.pairs ?? (e as any).totalQty ?? 0)) - rPairs) >= 0.01) return false;
            if (r.cutterId && e.cutterId !== r.cutterId) return false;
            if (!r.cutterId && rActor && norm(e.cutterName) !== rActor) return false;
            if (rOrdId && e.orderId !== rOrdId && (!rOrdNo || norm(e.orderNo) !== rOrdNo)) return false;
            return true;
          });
        }

        if (draftType === 'delivered') {
          return (deliveryHistory || []).some(d => {
            if ((d as any).isDeleted || d.entryType === 'return_inward') return false;
            if ((d.date || d.deliveryDate || '').slice(0, 10) !== targetDate) return false;
            if (norm(d.article) !== rArt) return false;
            if (normSz(d.size) !== rSz) return false;
            if (Math.abs(Math.abs(Number(d.quantity) || 0) - rPairs) >= 0.01) return false;
            if (rActor && norm(d.customerName || d.partyName) !== rActor) return false;
            if (rOrdId && d.orderId !== rOrdId && d.customerOrderId !== rOrdId) return false;
            return true;
          });
        }

        if (draftType === 'export') {
          return (exportBills || []).some(b => {
            if ((b as any).isCancelled || (b as any).isDeleted) return false;
            if ((b.date || '').slice(0, 10) !== targetDate) return false;
            if (rActor && norm(b.companyName) !== rActor) return false;
            if (rOrdId && b.orderId !== rOrdId && (!rOrdNo || norm(b.orderNo) !== rOrdNo)) return false;
            return (b.items || []).some(it =>
              norm(it.article) === rArt &&
              normSz(it.size) === rSz &&
              Math.abs((Number(it.qty) || 0) - rPairs) < 0.01
            );
          });
        }

        if (draftType === 'receiving') {
          return (receiveBills || []).some(rb => {
            if ((rb as any).isDeleted) return false;
            if ((rb.date || rb.receiveDate || '').slice(0, 10) !== targetDate) return false;
            if (rActor && norm(rb.partyName) !== rActor) return false;
            return (rb.items || []).some(it =>
              norm(it.article) === rArt &&
              normSz(it.size) === rSz &&
              Math.abs((Number(it.qty) || 0) - rPairs) < 0.01
            );
          });
        }

        return false;
      });
    }

    if (matchedDupRow) {
      const actor =
        draftType === 'cutting'
          ? (matchedDupRow.cutterName || matchedDupRow.customerName || 'Cutter')
          : (matchedDupRow.customerName || matchedDupRow.partyName || 'Party');
      setDuplicateDailyConfirm({
        message: buildSameEntryMessage({
          date: draftDate,
          actor,
          article: matchedDupRow.article || matchedDupRow.description || getTypeMeta(draftType).shortLabel,
          size: matchedDupRow.size,
          qty: Number(matchedDupRow.pairs) || 0,
          orderNo: matchedDupRow.orderNo
        }),
        onConfirmAdd: async () => {
          await executeSaveDailyPage(validRows);
        }
      });
      return;
    }

    await executeSaveDailyPage(validRows);
  };

  const handleConfirmDeleteDailyPage = async () => {
    if (!pageToDelete || isDeletingPage) return;
    setIsDeletingPage(true);
    try {
      await deleteDailyPage(pageToDelete.id);
      showToast('Daily Page deleted.', 'info');
      setPageToDelete(null);
      if (viewingPageId === pageToDelete.id) {
        setViewingPageId(null);
        setRegisterSubView('list');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete Daily Page.', 'error');
    } finally {
      setIsDeletingPage(false);
    }
  };

  const handlePrintDailyPagePdf = (page: DailyPage) => {
    const res = generateDailyPagePdfDocument(page, settings?.factoryName || 'Glove Factory ERP');
    try {
      URL.revokeObjectURL(res.blobUrl);
    } catch {
      // ignore cleanup errors
    }
    const typeLabel = DAILY_PAGE_TYPE_LABELS[page.type] || 'Daily Detail';
    openPdfInViewer(res.doc, res.fileName, {
      title: `Daily Activity - ${formatDate(page.date)} - ${typeLabel}`
    });
  };

  const draftTotalPairs = useMemo(
    () => draftRows.reduce((s, r) => s + (Math.max(0, Number(r.pairs) || 0)), 0),
    [draftRows]
  );

  // =========================================================================
  // CLOSING SUMMARY COMPUTATIONS (PRESERVED EXACTLY AS BEFORE)
  // =========================================================================
  const { cuttingDetailRows, cuttingReceivedToday } = useMemo(() => {
    const groups = new Map<string, CuttingDetailRow>();
    const seenIds = new Set<string>();
    const matchedEntries: Array<{
      id: string;
      date: string;
      orderId?: string;
      orderNo: string;
      customer: string;
      article: string;
      size: string;
      billNo: string;
      signedQty: number;
    }> = [];

    cuttingEntries.forEach(entry => {
      if (!entry || entry.isDeleted || deletedCuttingSet.has(entry.id) || seenIds.has(entry.id)) return;
      if (entry.type !== 'RECEIVE' && entry.type !== 'RETURN') return;
      const dStr = toPlainDateYMD(entry.date || entry.createdAt);
      if (dStr !== selectedDate) return;
      const art = (entry.articleTitle || entry.article || '').trim();
      if (!art || art.includes(',')) return;
      const rawQty = Math.abs(Number(entry.pairs ?? entry.totalQty ?? entry.quantity ?? 0));
      if (rawQty <= 0) return;

      seenIds.add(entry.id);
      const linkedOrd = findLinkedOrder(entry.orderId || entry.customerOrder, entry.orderNo, entry.customerName);
      matchedEntries.push({
        id: entry.id,
        date: dStr,
        orderId: linkedOrd?.id || entry.orderId || entry.customerOrder,
        orderNo: linkedOrd?.orderNo || entry.orderNo || 'Stock - No Order',
        customer: linkedOrd?.customerName || entry.customerName || 'Direct Stock',
        article: art,
        size: (entry.sizeName || entry.size || '-').trim() || '-',
        billNo: (entry.billNo || '').trim(),
        signedQty: entry.type === 'RETURN' ? -rawQty : rawQty
      });
    });

    if (matchedEntries.length === 0) {
      cuttingTransactions.forEach(tx => {
        if (!tx || tx.isDeleted || deletedCuttingSet.has(tx.id) || seenIds.has(tx.id)) return;
        if (tx.type !== 'RECEIVE' && tx.type !== 'RETURN') return;
        const dStr = toPlainDateYMD(tx.date || tx.createdAt);
        if (dStr !== selectedDate) return;
        const art = (tx.articleTitle || tx.article || '').trim();
        if (!art || art.includes(',')) return;
        const rawQty = Math.abs(Number(tx.totalQty ?? tx.qty ?? 0));
        if (rawQty <= 0) return;
        seenIds.add(tx.id);
        const linkedOrd = findLinkedOrder(tx.orderId || tx.customerOrder, tx.orderNo, tx.customerName);
        matchedEntries.push({
          id: tx.id,
          date: dStr,
          orderId: linkedOrd?.id || tx.orderId || tx.customerOrder,
          orderNo: linkedOrd?.orderNo || tx.orderNo || 'Stock - No Order',
          customer: linkedOrd?.customerName || tx.customerName || 'Direct Stock',
          article: art,
          size: (tx.sizeName || tx.size || '-').trim() || '-',
          billNo: (tx.billNo || '').trim(),
          signedQty: tx.type === 'RETURN' ? -rawQty : rawQty
        });
      });
    }

    if (matchedEntries.length === 0) {
      cuttings.forEach(c => {
        if (!c || (c as any).isDeleted || deletedCuttingSet.has(c.id) || seenIds.has(c.id)) return;
        if (c.status !== 'Received') return;
        const dStr = toPlainDateYMD(c.receivedDate || c.date || c.createdAt);
        if (dStr !== selectedDate) return;
        const art = (c.gloveType || (c as any).article || '').trim();
        if (!art) return;
        const qty = Math.abs(Number(c.qty) || 0);
        if (qty <= 0) return;
        seenIds.add(c.id);
        const linkedOrd = findLinkedOrder(c.orderId, c.orderNo);
        matchedEntries.push({
          id: c.id,
          date: dStr,
          orderId: linkedOrd?.id || c.orderId,
          orderNo: linkedOrd?.orderNo || c.orderNo || 'Stock - No Order',
          customer: linkedOrd?.customerName || 'Direct Stock',
          article: art,
          size: (c.size || '-').trim() || '-',
          billNo: '',
          signedQty: qty
        });
      });
    }

    // Include any unlinked Daily Register 'cutting' rows for selectedDate so zero-skip visibility matches Daily Pages
    (dailyPages || []).forEach(page => {
      if (page.type !== 'cutting' || toPlainDateYMD(page.date) !== selectedDate) return;
      (page.rows || []).forEach(row => {
        if (row.linkedRecordId && seenIds.has(row.linkedRecordId)) return;
        const art = (row.article || '').trim();
        const qty = Math.abs(Number(row.pairs) || 0);
        if (!art || qty <= 0) return;
        const recId = row.linkedRecordId || `dp-cut-${page.id}-${row.id}`;
        if (seenIds.has(recId)) return;
        seenIds.add(recId);
        const linkedOrd = findLinkedOrder(row.orderId, row.orderNo, row.customerName);
        matchedEntries.push({
          id: recId,
          date: selectedDate,
          orderId: linkedOrd?.id || row.orderId,
          orderNo: linkedOrd?.orderNo || row.orderNo || 'Stock - No Order',
          customer: linkedOrd?.customerName || row.customerName || 'Direct Stock',
          article: art,
          size: (row.size || '-').trim() || '-',
          billNo: (row.billNo || row.gatePassNo || '').trim(),
          signedQty: qty
        });
      });
    });

    matchedEntries.forEach(item => {
      const billKey = item.billNo.toLowerCase() || '-';
      const key = `${item.orderId || item.orderNo.toLowerCase()}___${item.customer.toLowerCase()}___${item.article.toLowerCase()}___${billKey}`;
      let grp = groups.get(key);
      if (!grp) {
        grp = {
          key,
          date: item.date,
          orderId: item.orderId,
          orderNo: item.orderNo,
          customer: item.customer,
          article: item.article,
          billNo: item.billNo ? `Bill: ${item.billNo}` : '-',
          sizeCounts: new Map<string, number>(),
          sizeBreakdown: '-',
          totalPairs: 0
        };
        groups.set(key, grp);
      }
      grp.totalPairs += item.signedQty;
      grp.sizeCounts.set(item.size, (grp.sizeCounts.get(item.size) || 0) + item.signedQty);
    });

    const rows = Array.from(groups.values())
      .map(g => ({
        ...g,
        sizeBreakdown: formatSizeMap(g.sizeCounts)
      }))
      .sort((a, b) => a.customer.localeCompare(b.customer) || a.article.localeCompare(b.article));

    const total = Math.max(
      0,
      rows.reduce((s, r) => s + r.totalPairs, 0)
    );

    return { cuttingDetailRows: rows, cuttingReceivedToday: total };
  }, [cuttingEntries, cuttingTransactions, cuttings, dailyPages, deletedCuttingSet, selectedDate, orders]);

  const { deliveredRows, deliveredToday } = useMemo(() => {
    const list: DeliveredDetailRow[] = [];
    const seenIds = new Set<string>();

    (deliveryHistory || []).forEach(entry => {
      if (!entry || deletedDeliverySet.has(entry.id) || seenIds.has(entry.id)) return;
      const dStr = toPlainDateYMD(entry.date || entry.deliveryDate || entry.createdAt);
      if (dStr !== selectedDate) return;
      const isReturn = entry.entryType === 'return_inward';
      const qty = Math.abs(Number(entry.quantity) || 0);
      if (qty <= 0) return;
      seenIds.add(entry.id);
      const linkedOrd = findLinkedOrder(entry.orderId, entry.orderNo, entry.customerName);
      list.push({
        id: entry.id,
        date: dStr,
        gatePassNo: isReturn ? entry.returnNo || entry.gatePassNo || 'Return' : entry.gatePassNo || '-',
        customerName: linkedOrd?.customerName || entry.customerName || 'Direct Customer',
        orderId: linkedOrd?.id || entry.orderId,
        orderNo: linkedOrd?.orderNo || entry.orderNo || '-',
        article: (entry.article || linkedOrd?.items?.[0]?.title || 'Article').trim(),
        size: (entry.size || '-').trim() || '-',
        pairs: isReturn ? -qty : qty
      });
    });

    const hasDeliveryForOrder = new Set(list.map(r => r.orderId).filter(Boolean));
    (orderDispatchHistory || []).forEach(dh => {
      if (dh.actionType !== 'dispatched_to_customer' || seenIds.has(dh.id)) return;
      if (dh.orderId && hasDeliveryForOrder.has(dh.orderId)) return;
      const dStr = toPlainDateYMD(dh.date || dh.createdAt);
      if (dStr !== selectedDate) return;
      const qty = Math.abs(Number(dh.quantity) || 0);
      if (qty <= 0) return;
      seenIds.add(dh.id);
      const linkedOrd = findLinkedOrder(dh.orderId, dh.orderNo, dh.personName);
      list.push({
        id: dh.id,
        date: dStr,
        gatePassNo: '-',
        customerName: linkedOrd?.customerName || dh.personName || 'Customer',
        orderId: linkedOrd?.id || dh.orderId,
        orderNo: linkedOrd?.orderNo || dh.orderNo || '-',
        article: (dh.article || linkedOrd?.items?.[0]?.title || 'Article').trim(),
        size: (dh.size || '-').trim() || '-',
        pairs: qty
      });
    });

    // Include any unlinked Daily Register 'delivered' rows on selectedDate
    (dailyPages || []).forEach(page => {
      if (page.type !== 'delivered' || toPlainDateYMD(page.date) !== selectedDate) return;
      (page.rows || []).forEach(row => {
        if (row.linkedRecordId && seenIds.has(row.linkedRecordId)) return;
        const art = (row.article || '').trim();
        const qty = Math.abs(Number(row.pairs) || 0);
        if (!art || qty <= 0) return;
        const recId = row.linkedRecordId || `dp-del-${page.id}-${row.id}`;
        if (seenIds.has(recId)) return;
        seenIds.add(recId);
        const linkedOrd = findLinkedOrder(row.orderId, row.orderNo, row.customerName);
        list.push({
          id: recId,
          date: selectedDate,
          gatePassNo: (row.gatePassNo || row.billNo || '-').trim() || '-',
          customerName: linkedOrd?.customerName || row.customerName || 'Direct Customer',
          orderId: linkedOrd?.id || row.orderId,
          orderNo: linkedOrd?.orderNo || row.orderNo || '-',
          article: art,
          size: (row.size || '-').trim() || '-',
          pairs: qty
        });
      });
    });

    list.sort((a, b) => a.customerName.localeCompare(b.customerName) || a.article.localeCompare(b.article));
    const total = Math.max(
      0,
      list.reduce((s, r) => s + r.pairs, 0)
    );

    return { deliveredRows: list, deliveredToday: total };
  }, [deliveryHistory, orderDispatchHistory, dailyPages, deletedDeliverySet, selectedDate, orders]);

  const { exportRows, exportCustomerTotals, exportOutToday } = useMemo(() => {
    const groups = new Map<string, ExportOutDetailRow>();

    const ensureExportRow = (params: {
      date: string;
      customerName: string;
      orderId?: string;
      orderNo: string;
      article: string;
      billNo?: string;
    }) => {
      const cust = (params.customerName || 'Customer').trim();
      const ordNo = (params.orderNo || '-').trim();
      const art = (params.article || 'Article').trim();
      const key = `${cust.toLowerCase()}___${(params.orderId || ordNo).toLowerCase()}___${art.toLowerCase()}`;
      let grp = groups.get(key);
      if (!grp) {
        grp = {
          key,
          date: params.date,
          customerName: cust,
          orderId: params.orderId,
          orderNo: ordNo,
          article: art,
          billNos: [],
          sizeCounts: new Map<string, number>(),
          sizeBreakdown: '-',
          totalPairsOut: 0
        };
        groups.set(key, grp);
      }
      if (params.billNo && !grp.billNos.includes(params.billNo)) {
        grp.billNos.push(params.billNo);
      }
      return grp;
    };

    (exportBills || []).forEach(bill => {
      if (!bill || bill.isCancelled || bill.entryType === 'give') return;
      const dStr = toPlainDateYMD(bill.date || bill.createdAt);
      if (dStr !== selectedDate) return;

      const linkedOrd = findLinkedOrder(bill.orderId, bill.orderNo, bill.companyName);
      const customerName = bill.companyName || linkedOrd?.customerName || 'Customer';
      const orderNo = bill.orderNo || linkedOrd?.orderNo || '-';
      const billLabel = bill.billNo ? `Bill #${bill.billNo}` : undefined;

      if (bill.items && bill.items.length > 0) {
        bill.items.forEach(item => {
          if (item.rowType === 'minus') return;
          const qty = Math.abs(Number(item.qty) || 0);
          if (qty <= 0) return;
          const grp = ensureExportRow({
            date: dStr,
            customerName,
            orderId: linkedOrd?.id || bill.orderId,
            orderNo,
            article: (item.article || linkedOrd?.items?.[0]?.title || 'Article').trim(),
            billNo: billLabel
          });
          const sz = (item.size || '-').trim() || '-';
          grp.totalPairsOut += qty;
          grp.sizeCounts.set(sz, (grp.sizeCounts.get(sz) || 0) + qty);
        });
      } else {
        const pairs = Math.abs(Number(bill.totalPairs) || 0);
        if (pairs > 0) {
          const grp = ensureExportRow({
            date: dStr,
            customerName,
            orderId: linkedOrd?.id || bill.orderId,
            orderNo,
            article: (linkedOrd?.items?.[0]?.title || 'Assorted').trim(),
            billNo: billLabel
          });
          grp.totalPairsOut += pairs;
          grp.sizeCounts.set('-', (grp.sizeCounts.get('-') || 0) + pairs);
        }
      }
    });

    (invoices || []).forEach(inv => {
      const dStr = toPlainDateYMD(inv.date || inv.createdAt);
      if (dStr !== selectedDate) return;
      const linkedOrd = findLinkedOrder(inv.orderId, inv.orderNo, inv.customerName);
      (inv.items || []).forEach(item => {
        const qty = Math.abs(Number(item.qty) || 0);
        if (qty <= 0) return;
        const grp = ensureExportRow({
          date: dStr,
          customerName: inv.customerName || 'Customer',
          orderId: linkedOrd?.id || inv.orderId,
          orderNo: inv.orderNo || linkedOrd?.orderNo || '-',
          article: (item.gloveType || 'Article').trim(),
          billNo: inv.invoiceNo
        });
        const sz = (item.size || '-').trim() || '-';
        grp.totalPairsOut += qty;
        grp.sizeCounts.set(sz, (grp.sizeCounts.get(sz) || 0) + qty);
      });
    });

    (extraCuttingSales || []).forEach(sale => {
      const dStr = toPlainDateYMD(sale.date || sale.createdAt);
      if (dStr !== selectedDate) return;
      const qty = Math.abs(Number(sale.qty) || 0);
      if (qty <= 0) return;
      const linkedOrd = findLinkedOrder(sale.sourceOrderId, sale.sourceOrderNo, sale.customerName);
      const grp = ensureExportRow({
        date: dStr,
        customerName: sale.customerName || 'Extra Cutting Sale',
        orderId: linkedOrd?.id || sale.sourceOrderId,
        orderNo: sale.sourceOrderNo || linkedOrd?.orderNo || '-',
        article: (sale.article || 'Article').trim(),
        billNo: 'Extra Sale'
      });
      const sz = (sale.size || '-').trim() || '-';
      grp.totalPairsOut += qty;
      grp.sizeCounts.set(sz, (grp.sizeCounts.get(sz) || 0) + qty);
    });

    // Include any Daily Register 'export' rows without a linked ExportBill (e.g. rate 0 or offline)
    const linkedExportBillIds = new Set(
      (exportBills || []).filter(b => !b.isCancelled).map(b => b.id)
    );
    (dailyPages || []).forEach(page => {
      if (page.type !== 'export' || toPlainDateYMD(page.date) !== selectedDate) return;
      (page.rows || []).forEach(row => {
        if (row.linkedRecordId && linkedExportBillIds.has(row.linkedRecordId)) return;
        const qty = Math.abs(Number(row.pairs) || 0);
        const art = (row.article || '').trim();
        if (!art || qty <= 0) return;
        const linkedOrd = findLinkedOrder(row.orderId, row.orderNo, row.customerName);
        const billRef = (row.billNo || row.gatePassNo || '').trim();
        const grp = ensureExportRow({
          date: selectedDate,
          customerName: row.customerName || linkedOrd?.customerName || 'Customer',
          orderId: linkedOrd?.id || row.orderId,
          orderNo: row.orderNo || linkedOrd?.orderNo || '-',
          article: art,
          billNo: billRef ? `Bill #${billRef}` : undefined
        });
        const sz = (row.size || '-').trim() || '-';
        grp.totalPairsOut += qty;
        grp.sizeCounts.set(sz, (grp.sizeCounts.get(sz) || 0) + qty);
      });
    });

    const rows = Array.from(groups.values())
      .map(g => ({
        ...g,
        sizeBreakdown: formatSizeMap(g.sizeCounts)
      }))
      .sort((a, b) => a.customerName.localeCompare(b.customerName) || a.article.localeCompare(b.article));

    const custMap = new Map<string, number>();
    rows.forEach(r => {
      custMap.set(r.customerName, (custMap.get(r.customerName) || 0) + r.totalPairsOut);
    });
    const customerTotals = Array.from(custMap.entries())
      .map(([customerName, totalPairsOut]) => ({ customerName, totalPairsOut }))
      .sort((a, b) => b.totalPairsOut - a.totalPairsOut || a.customerName.localeCompare(b.customerName));

    const totalOut = rows.reduce((s, r) => s + r.totalPairsOut, 0);
    return { exportRows: rows, exportCustomerTotals: customerTotals, exportOutToday: totalOut };
  }, [exportBills, invoices, extraCuttingSales, dailyPages, selectedDate, orders]);

  const otherReceivingToday = useMemo(() => {
    const cuttingAndStitchIds = new Set<string>();
    cuttingEntries.forEach(e => cuttingAndStitchIds.add(e.id));
    cuttingTransactions.forEach(t => cuttingAndStitchIds.add(t.id));

    let total = 0;

    (stitchingHistory || []).forEach(h => {
      if (h.type !== 'RECEIVE') return;
      const dStr = toPlainDateYMD(h.date || h.createdAt);
      if (dStr !== selectedDate) return;
      cuttingAndStitchIds.add(h.id);
      total += Math.abs(Number(h.quantity) || 0);
    });

    (receiveBills || []).forEach(rb => {
      const dStr = toPlainDateYMD(rb.receiveDate || rb.date || rb.createdAt);
      if (dStr !== selectedDate) return;
      const pairs =
        Number(rb.totalPairs) ||
        Number(rb.qty) ||
        (rb.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
      total += Math.abs(pairs);
    });

    (stockLedger || []).forEach(sl => {
      if (sl.type !== 'in') return;
      if (sl.referenceId && cuttingAndStitchIds.has(sl.referenceId)) return;
      const dStr = toPlainDateYMD(sl.date || sl.createdAt);
      if (dStr !== selectedDate) return;
      total += Math.abs(Number(sl.qty) || 0);
    });

    return total;
  }, [cuttingEntries, cuttingTransactions, stitchingHistory, receiveBills, stockLedger, selectedDate]);

  const totalReceivedToday = cuttingReceivedToday + otherReceivingToday;
  const closingBalance = cuttingReceivedToday - deliveredToday - exportOutToday;

  const hasAnyEntry =
    cuttingDetailRows.length > 0 ||
    exportRows.length > 0 ||
    deliveredRows.length > 0 ||
    otherReceivingToday > 0;

  const exportQuestionHeading =
    selectedDate === todayStr
      ? 'Aaj bahar kitna gaya hai'
      : selectedDate === yesterdayStr
        ? 'Kal bahar kitna gaya hai'
        : `${formatDate(selectedDate)} ko bahar kitna gaya hai`;

  const handleOpenArticlePdf = (params: {
    article: string;
    orderId?: string;
    orderNo: string;
    customerName: string;
    fallbackDate?: string;
  }) => {
    const linkedOrd = findLinkedOrder(params.orderId, params.orderNo, params.customerName);
    openArticleCuttingPdfPreview({
      articleName: params.article,
      order: linkedOrd,
      derivedMetrics: linkedOrd ? getOrderDerivedMetrics(linkedOrd) : null,
      cuttingEntries,
      cuttingTransactions,
      cuttings,
      deletedCuttingIds: deletedCuttingIdsList,
      deliveryHistory,
      orderDispatchHistory,
      deletedDeliveryIds: deletedDeliveryIdsList,
      extraCuttingTransfers,
      cuttingStockTransfers,
      factoryName: settings?.factoryName,
      fallbackCustomerName: params.customerName,
      fallbackOrderNo: params.orderNo,
      fallbackDate: params.fallbackDate || selectedDate
    });
  };

  const handleOpenOrder = (orderId?: string, orderNo?: string, customerName?: string) => {
    const linked = findLinkedOrder(orderId, orderNo, customerName);
    if (!linked) return;
    setSelectedCompanyName(linked.customerName);
    setSelectedOrderId(linked.id);
    setActiveModule('order_detail');
  };

  const handlePrintClosingPdf = () => {
    const filterLabel =
      filterMode === 'all'
        ? 'All Activity'
        : filterMode === 'export'
          ? 'Only Export / Out'
          : 'Only Cutting';
    const res = generateDailyActivityClosingPdfDocument({
      factoryName: settings?.factoryName || 'Glove Factory ERP',
      selectedDate,
      filterLabel,
      showCutting: filterMode === 'all' || filterMode === 'cutting',
      showExport: filterMode === 'all' || filterMode === 'export',
      showDelivered: filterMode === 'all',
      summary: {
        cuttingReceivedToday,
        deliveredToday,
        exportOutToday,
        totalReceivedToday,
        closingBalance
      },
      cuttingRows: cuttingDetailRows.map(r => ({
        date: r.date,
        orderNo: r.orderNo,
        customer: r.customer,
        article: r.article,
        billNo: r.billNo,
        sizeBreakdown: r.sizeBreakdown,
        totalPairs: r.totalPairs
      })),
      exportRows: exportRows.map(r => ({
        date: r.date,
        billNos: r.billNos.join(', '),
        customerName: r.customerName,
        orderNo: r.orderNo,
        article: r.article,
        sizeBreakdown: r.sizeBreakdown,
        totalPairsOut: r.totalPairsOut
      })),
      exportCustomerTotals,
      deliveredRows: deliveredRows.map(r => ({
        date: r.date,
        gatePassNo: r.gatePassNo,
        customerName: r.customerName,
        orderNo: r.orderNo,
        article: r.article,
        size: r.size,
        pairs: r.pairs
      }))
    });

    try {
      URL.revokeObjectURL(res.blobUrl);
    } catch {
      // ignore cleanup errors
    }

    openPdfInViewer(res.doc, res.fileName, {
      title: `Daily Activity & Closing Report — ${formatDate(selectedDate)}`
    });
  };

  const showCuttingSection = filterMode === 'all' || filterMode === 'cutting';
  const showExportSection = filterMode === 'all' || filterMode === 'export';
  const showDeliveredSection = filterMode === 'all';

  return (
    <div className="space-y-6 pb-8">
      {/* Shared Datalists for fast row entry */}
      <datalist id="daily-register-customers-list">
        {customerNameOptions.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {/* TOP MODULE HEADER & VIEW MODE SWITCHER */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-rose-600" />
            <span>Daily Activity Register (Diary)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Date-wise Daily Register Pages &amp; ERP Auto-Sync + Daily Closing Summary
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 self-start md:self-auto">
          <button
            type="button"
            onClick={() => setMainTab('register')}
            className={`px-3.5 py-2 rounded-lg text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${
              mainTab === 'register'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-rose-600" />
            <span>Daily Register (Diary)</span>
          </button>
          <button
            type="button"
            onClick={() => setMainTab('closing')}
            className={`px-3.5 py-2 rounded-lg text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${
              mainTab === 'closing'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5 text-blue-600" />
            <span>Closing Summary View</span>
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: DAILY REGISTER / DIARY (DEFAULT MAIN VIEW)                     */}
      {/* ===================================================================== */}
      {mainTab === 'register' && (
        <>
          {/* SUB-VIEW 1: MAIN REGISTER LIST */}
          {registerSubView === 'list' && (
            <div className="space-y-4">
              {/* Big Red [+ Create Daily Page] + Search by Date / Text */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <button
                  type="button"
                  onClick={handleOpenStep1Modal}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-[0.99] px-5 py-3 text-sm font-black text-white shadow-sm transition cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[3]" />
                  <span>Create Daily Page</span>
                </button>

                <div className="flex flex-wrap items-center gap-2.5 flex-1 lg:justify-end">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSearchDate(todayStr)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        searchDate === todayStr
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => setSearchDate(yesterdayStr)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        searchDate === yesterdayStr
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Yesterday
                    </button>
                    {searchDate && (
                      <button
                        type="button"
                        onClick={() => setSearchDate('')}
                        className="px-2.5 py-2 rounded-xl text-xs font-bold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        All Dates
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    <span className="text-[11px] font-bold text-slate-600">Date:</span>
                    <input
                      type="date"
                      value={searchDate}
                      onChange={e => setSearchDate(e.target.value)}
                      aria-label="Search Daily Pages by Date"
                      className="bg-transparent text-xs font-mono font-bold text-slate-900 outline-none cursor-pointer"
                    />
                    {searchDate && (
                      <button
                        type="button"
                        onClick={() => setSearchDate('')}
                        className="ml-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Clear Date Filter"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setDiaryTypeFilter('all')}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black cursor-pointer transition ${
                        diaryTypeFilter === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiaryTypeFilter('export')}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black cursor-pointer transition ${
                        diaryTypeFilter === 'export' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Only Export
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiaryTypeFilter('cutting')}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black cursor-pointer transition ${
                        diaryTypeFilter === 'cutting' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Only Cutting
                    </button>
                  </div>

                  <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchText}
                      onChange={e => setSearchText(e.target.value)}
                      placeholder="Search type, customer, order, article..."
                      className="w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Register Pages List: ONE-LINE per Daily Page */}
              <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                <div className="px-4 sm:px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <div className="text-xs font-black uppercase tracking-wider text-slate-600">
                    Saved Daily Register Pages ({filteredDailyPages.length})
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    Newest Date on Top
                  </div>
                </div>

                {filteredDailyPages.length === 0 ? (
                  <div className="p-10 sm:p-14 text-center">
                    <BookOpen className="w-10 h-10 mx-auto mb-3 text-slate-300" />
                    <h3 className="text-sm sm:text-base font-black text-slate-700">
                      {dailyPages.length === 0
                        ? 'Abhi koi Daily Page nahi bana hai'
                        : 'Is filter ke mutabiq koi Daily Page nahi mila'}
                    </h3>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      Upar <strong className="text-rose-600">+ Create Daily Page</strong> button dabayein, Date aur Page Type select karein aur apni daily entries add karein.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {filteredDailyPages.map(page => {
                      const meta = getTypeMeta(page.type);
                      const seqNum = pageSequenceSuffixMap.get(page.id);
                      const typeDisplay = seqNum ? `${meta.shortLabel} (${seqNum})` : meta.shortLabel;
                      return (
                        <div
                          key={page.id}
                          onClick={() => {
                            setViewingPageId(page.id);
                            setRegisterSubView('detail');
                          }}
                          className="group px-4 sm:px-5 py-3.5 hover:bg-blue-50/50 transition cursor-pointer flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-4"
                        >
                          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                            <span className="font-mono text-xs sm:text-sm font-black text-slate-900 whitespace-nowrap shrink-0">
                              {formatDate(page.date)}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-[11px] font-black whitespace-nowrap shrink-0 ${meta.badgeClass}`}
                            >
                              {typeDisplay}
                            </span>
                            {page.title ? (
                              <span className="text-xs font-semibold text-slate-600 truncate">
                                {page.title}
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400 truncate hidden md:inline">
                                {(page.rows || []).length} row(s)
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-3 shrink-0 ml-auto">
                            <span className="font-mono text-xs sm:text-sm font-black text-slate-900 whitespace-nowrap">
                              Total: {(Number(page.totalPairs) || 0).toLocaleString()} Pairs
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white group-hover:border-blue-400 group-hover:text-blue-700 px-2.5 py-1 text-xs font-bold text-slate-700 transition whitespace-nowrap">
                              <span>View</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUB-VIEW 2: STEP 2 ENTRY / EDIT FULL PAGE */}
          {registerSubView === 'entry' && (
            <form onSubmit={handleSaveDailyPage} className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        if (editingPageId) {
                          setViewingPageId(editingPageId);
                          setRegisterSubView('detail');
                        } else {
                          setRegisterSubView('list');
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>

                    <span
                      className={`inline-flex items-center rounded-lg border px-3 py-1 text-xs font-black ${getTypeMeta(draftType).badgeClass}`}
                    >
                      {DAILY_PAGE_TYPE_LABELS[draftType]}
                    </span>

                    <span className="text-xs font-bold text-slate-500">
                      {editingPageId ? 'Editing Daily Page' : 'New Daily Page Entry'}
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={isSavingPage}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-900 hover:bg-blue-950 disabled:opacity-60 px-5 py-2.5 text-xs sm:text-sm font-black text-white shadow-sm transition cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>{isSavingPage ? 'Saving...' : 'Save Daily Page'}</span>
                  </button>
                </div>

                {/* Page Header Fields: Date + Optional Title */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Page Date
                    </label>
                    <input
                      type="date"
                      value={draftDate}
                      onChange={e => setDraftDate(e.target.value || todayStr)}
                      required
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs sm:text-sm font-mono font-bold text-slate-900 outline-none focus:border-blue-500"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Optional Note / Title (e.g. Aaj ki cutting - OSHAWA wali)
                    </label>
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={e => setDraftTitle(e.target.value)}
                      placeholder="Optional note or heading for this daily page..."
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              </div>

              {/* Multi-row Entry Form / Table */}
              <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                <div className="px-4 sm:px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black text-slate-900">
                      {DAILY_PAGE_TYPE_LABELS[draftType]} — Entry Rows
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Saving also syncs linked Order / Stock / Cutter / Ledger entries automatically.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddDraftRow}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-black text-white shadow-2xs transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Add Row</span>
                  </button>
                </div>

                <DragScrollDiv className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse min-w-[920px]">
                    <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-2.5 w-[44px] min-w-[44px] text-center sticky left-0 z-10 bg-slate-100">#</th>
                        {draftType === 'other' ? (
                          <>
                            <th className="py-2.5 px-2.5 sticky left-[44px] z-10 bg-slate-100 min-w-[180px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Description / Item</th>
                            <th className="py-2.5 px-2.5">Party / Reference</th>
                            <th className="py-2.5 px-2.5">Article</th>
                            <th className="py-2.5 px-2.5">Size</th>
                            <th className="py-2.5 px-2.5 w-28">Pairs / Qty</th>
                            <th className="py-2.5 px-2.5">Note</th>
                          </>
                        ) : (
                          <>
                            <th className="py-2.5 px-2.5 sticky left-[44px] z-10 bg-slate-100 min-w-[170px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                              {draftType === 'receiving' ? 'Party / Source' : 'Customer'}
                            </th>
                            <th className="py-2.5 px-2.5">Order No</th>
                            <th className="py-2.5 px-2.5">Article</th>
                            {draftType === 'cutting' && (
                              <th className="py-2.5 px-2.5">Cutter</th>
                            )}
                            <th className="py-2.5 px-2.5">
                              {draftType === 'delivered'
                                ? 'Gate Pass No'
                                : draftType === 'export'
                                  ? 'Bill No'
                                  : draftType === 'receiving'
                                    ? 'Bill / Ref No'
                                    : 'Bill / Gate Pass No'}
                            </th>
                            <th className="py-2.5 px-2.5 w-28">Size</th>
                            <th className="py-2.5 px-2.5 w-24">Pairs</th>
                            {(draftType === 'export' || draftType === 'receiving' || draftType === 'cutting') && (
                              <th className="py-2.5 px-2.5 w-24">Rate</th>
                            )}
                          </>
                        )}
                        <th className="py-2.5 px-2.5 w-12 text-center">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {draftRows.map((row, idx) => {
                        const custOrders = (row.customerName || '').trim()
                          ? orders.filter(
                              o =>
                                o.customerName.trim().toLowerCase() === row.customerName!.trim().toLowerCase() &&
                                o.status !== 'Closed' &&
                                o.status !== 'Closed - Force Closed'
                            )
                          : orders.filter(o => o.status !== 'Closed' && o.status !== 'Closed - Force Closed');
                        const selectedOrd = row.orderId ? orders.find(o => o.id === row.orderId) : undefined;
                        const ordArticles = selectedOrd
                          ? Array.from(
                              new Set(
                                (selectedOrd.items || [])
                                  .map(i => (i.title || i.gloveType || i.article || '').trim())
                                  .filter(Boolean)
                              )
                            )
                          : [];

                        return (
                          <tr key={row.id} className="group bg-white hover:bg-slate-50/70 align-top">
                            <td className="py-2.5 px-2.5 text-center font-mono font-bold text-slate-500 pt-4 sticky left-0 z-10 bg-white group-hover:bg-slate-50">
                              {idx + 1}
                            </td>

                            {draftType === 'other' ? (
                              <>
                                <td className="py-2 px-2 sticky left-[44px] z-10 bg-white group-hover:bg-slate-50 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                                  <input
                                    type="text"
                                    value={row.description || ''}
                                    onChange={e => updateDraftRow(row.id, { description: e.target.value })}
                                    placeholder="Description / Work item..."
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <input
                                    type="text"
                                    list="daily-register-customers-list"
                                    value={row.partyName || ''}
                                    onChange={e => updateDraftRow(row.id, { partyName: e.target.value })}
                                    placeholder="Party / Ref"
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <input
                                    type="text"
                                    value={row.article || ''}
                                    onChange={e => updateDraftRow(row.id, { article: e.target.value })}
                                    placeholder="Article (optional)"
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <input
                                    type="text"
                                    value={row.size || ''}
                                    onChange={e => updateDraftRow(row.id, { size: e.target.value })}
                                    placeholder="Size"
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <input
                                    type="number"
                                    min={0}
                                    value={row.pairs || ''}
                                    onChange={e => updateDraftRow(row.id, { pairs: Number(e.target.value) || 0 })}
                                    placeholder="0"
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono font-bold text-right outline-none focus:border-blue-500"
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <input
                                    type="text"
                                    value={row.notes || ''}
                                    onChange={e => updateDraftRow(row.id, { notes: e.target.value })}
                                    placeholder="Note"
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                                  />
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="py-2 px-2 sticky left-[44px] z-10 bg-white group-hover:bg-slate-50 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                                  <input
                                    type="text"
                                    list="daily-register-customers-list"
                                    value={draftType === 'receiving' ? row.partyName || row.customerName || '' : row.customerName || ''}
                                    onChange={e =>
                                      updateDraftRow(
                                        row.id,
                                        draftType === 'receiving'
                                          ? { partyName: e.target.value, customerName: e.target.value }
                                          : { customerName: e.target.value }
                                      )
                                    }
                                    placeholder={draftType === 'receiving' ? 'Party / Source' : 'Customer Name'}
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                                  />
                                </td>

                                <td className="py-2 px-2">
                                  <select
                                    value={row.orderId || ''}
                                    onChange={e => handleSelectOrderForRow(row.id, e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono outline-none focus:border-blue-500"
                                  >
                                    <option value="">Direct / No Order</option>
                                    {custOrders.map(o => (
                                      <option key={o.id} value={o.id}>
                                        {o.orderNo} ({o.customerName})
                                      </option>
                                    ))}
                                  </select>
                                </td>

                                <td className="py-2 px-2">
                                  {ordArticles.length > 0 ? (
                                    <select
                                      value={row.article || ''}
                                      onChange={e => handleSelectArticleForRow(row.id, row, e.target.value)}
                                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-bold outline-none focus:border-blue-500"
                                    >
                                      <option value="">Select Article</option>
                                      {ordArticles.map(art => (
                                        <option key={art} value={art}>
                                          {art}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      type="text"
                                      value={row.article || ''}
                                      onChange={e => updateDraftRow(row.id, { article: e.target.value })}
                                      placeholder="Article e.g. HA-1282"
                                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold outline-none focus:border-blue-500"
                                    />
                                  )}
                                </td>

                                {draftType === 'cutting' && (
                                  <td className="py-2 px-2">
                                    <select
                                      value={row.cutterId || ''}
                                      onChange={e => {
                                        const c = cutters.find(ct => ct.id === e.target.value);
                                        updateDraftRow(row.id, {
                                          cutterId: e.target.value,
                                          cutterName: c?.name || 'Direct Cutter'
                                        });
                                      }}
                                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-blue-500"
                                    >
                                      <option value="">Direct Cutter</option>
                                      {cutters.map(c => (
                                        <option key={c.id} value={c.id}>
                                          {c.name}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                )}

                                <td className="py-2 px-2">
                                  <input
                                    type="text"
                                    value={draftType === 'delivered' ? row.gatePassNo || '' : row.billNo || ''}
                                    onChange={e =>
                                      updateDraftRow(
                                        row.id,
                                        draftType === 'delivered'
                                          ? { gatePassNo: e.target.value }
                                          : { billNo: e.target.value }
                                      )
                                    }
                                    placeholder={draftType === 'delivered' ? 'GP-001' : 'Bill / GP No'}
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono outline-none focus:border-blue-500"
                                  />
                                </td>

                                <td className="py-2 px-2">
                                  <input
                                    type="text"
                                    value={row.size || ''}
                                    onChange={e => updateDraftRow(row.id, { size: e.target.value })}
                                    placeholder="Size e.g. 9 / L"
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                                  />
                                </td>

                                <td className="py-2 px-2">
                                  <input
                                    type="number"
                                    min={1}
                                    value={row.pairs || ''}
                                    onChange={e => updateDraftRow(row.id, { pairs: Number(e.target.value) || 0 })}
                                    placeholder="0"
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono font-bold text-right outline-none focus:border-blue-500"
                                  />
                                </td>

                                {(draftType === 'export' || draftType === 'receiving' || draftType === 'cutting') && (
                                  <td className="py-2 px-2">
                                    <input
                                      type="number"
                                      min={0}
                                      step="any"
                                      value={row.rate || ''}
                                      onChange={e => updateDraftRow(row.id, { rate: Number(e.target.value) || 0 })}
                                      placeholder="0"
                                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono text-right outline-none focus:border-blue-500"
                                    />
                                  </td>
                                )}
                              </>
                            )}

                            <td className="py-2 px-2 text-center pt-2.5">
                              <button
                                type="button"
                                onClick={() => handleRemoveDraftRow(row.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Remove Row"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </DragScrollDiv>

                <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs sm:text-sm font-black text-slate-800">
                    Total Pairs on This Page:{' '}
                    <span className="font-mono text-blue-800">{draftTotalPairs.toLocaleString()} Pairs</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (editingPageId) {
                          setViewingPageId(editingPageId);
                          setRegisterSubView('detail');
                        } else {
                          setRegisterSubView('list');
                        }
                      }}
                      className="rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingPage}
                      className="rounded-xl bg-blue-900 hover:bg-blue-950 disabled:opacity-60 px-5 py-2 text-xs font-black text-white shadow-xs cursor-pointer"
                    >
                      {isSavingPage ? 'Saving...' : 'Save Daily Page'}
                    </button>
                  </div>
                </div>
              </div>
            </form>
          )}

          {/* SUB-VIEW 3: DETAIL VIEW OF A SAVED DAILY PAGE */}
          {registerSubView === 'detail' && viewingPage && (
            <div className="space-y-4">
              {/* Top Action Header */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setViewingPageId(null);
                        setRegisterSubView('list');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>
                    <span className="font-mono text-sm sm:text-base font-black text-slate-900">
                      {formatDate(viewingPage.date)}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-black ${getTypeMeta(viewingPage.type).badgeClass}`}
                    >
                      {DAILY_PAGE_TYPE_LABELS[viewingPage.type]}
                      {pageSequenceSuffixMap.get(viewingPage.id)
                        ? ` (${pageSequenceSuffixMap.get(viewingPage.id)})`
                        : ''}
                    </span>
                  </div>
                  {viewingPage.title && (
                    <p className="text-xs sm:text-sm font-semibold text-slate-700">
                      {viewingPage.title}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleStartEditPage(viewingPage)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3.5 py-2 text-xs font-bold text-blue-800 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePrintDailyPagePdf(viewingPage)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-bold text-white shadow-xs cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print / PDF</span>
                  </button>

                  {canDeleteRecords && (
                    <button
                      type="button"
                      onClick={() => setPageToDelete(viewingPage)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Daily Page</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Detail Table */}
              <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                <DragScrollDiv className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left text-xs border-collapse">
                    <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-3 w-[56px] min-w-[56px] text-center sticky left-0 z-10 bg-slate-100">Sr No</th>
                        <th className="py-3 px-4 sticky left-[56px] z-10 bg-slate-100 min-w-[160px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Customer / Party</th>
                        <th className="py-3 px-4">Order No</th>
                        <th className="py-3 px-4">Article</th>
                        <th className="py-3 px-4">Size</th>
                        <th className="py-3 px-4 text-right">Pairs</th>
                        <th className="py-3 px-4">Bill / Gate Pass</th>
                        <th className="py-3 px-4">Cutter / Note</th>
                        <th className="py-3 px-3 text-center">PDF</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(viewingPage.rows || []).map((row, idx) => {
                        const partyOrCust =
                          viewingPage.type === 'receiving' || viewingPage.type === 'other'
                            ? row.partyName || row.customerName || '-'
                            : row.customerName || row.partyName || '-';
                        const gpBill =
                          [
                            row.billNo ? `Bill: ${row.billNo}` : '',
                            row.gatePassNo ? `GP: ${row.gatePassNo}` : ''
                          ]
                            .filter(Boolean)
                            .join(' / ') || '-';
                        const canOpenArticlePdf = Boolean((row.article || '').trim());
                        return (
                          <tr key={row.id || idx} className="group bg-white hover:bg-slate-50 transition">
                            <td className="py-3 px-3 text-center font-mono text-slate-500 sticky left-0 z-10 bg-white group-hover:bg-slate-50">{idx + 1}</td>
                            <td className="py-3 px-4 font-bold text-slate-900 sticky left-[56px] z-10 bg-white group-hover:bg-slate-50 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">{partyOrCust}</td>
                            <td className="py-3 px-4">
                              {row.orderId ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenOrder(row.orderId, row.orderNo, row.customerName)}
                                  className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono font-bold text-[11px] hover:bg-blue-100 cursor-pointer"
                                >
                                  {row.orderNo || 'Order'}
                                </button>
                              ) : (
                                <span className="font-mono text-slate-600">{row.orderNo || '-'}</span>
                              )}
                            </td>
                            <td className="py-3 px-4 font-black text-slate-900">
                              {row.article || row.description || '-'}
                            </td>
                            <td className="py-3 px-4 text-slate-700">{row.size || '-'}</td>
                            <td className="py-3 px-4 text-right font-mono font-black text-slate-900">
                              {(Number(row.pairs) || 0).toLocaleString()}
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-600">{gpBill}</td>
                            <td className="py-3 px-4 text-slate-700">
                              {viewingPage.type === 'cutting'
                                ? row.cutterName || row.notes || '-'
                                : row.description || row.notes || '-'}
                            </td>
                            <td className="py-3 px-3 text-center">
                              {canOpenArticlePdf ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenArticlePdf({
                                      article: row.article!,
                                      orderId: row.orderId,
                                      orderNo: row.orderNo || '-',
                                      customerName: partyOrCust,
                                      fallbackDate: viewingPage.date
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer"
                                  title={`Per-Article PDF for ${row.article}`}
                                >
                                  <FileText className="w-3 h-3 text-rose-600" />
                                  <span>PDF</span>
                                </button>
                              ) : (
                                <span className="text-slate-300">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-blue-50 font-black text-xs border-t border-blue-200 text-blue-950">
                      <tr>
                        <td className="py-3 px-4" colSpan={5}>
                          TOTAL ({(viewingPage.rows || []).length} Row(s))
                        </td>
                        <td className="py-3 px-4 text-right font-mono">
                          {(Number(viewingPage.totalPairs) || 0).toLocaleString()} Pairs
                        </td>
                        <td colSpan={3} />
                      </tr>
                    </tfoot>
                  </table>
                </DragScrollDiv>
              </div>
            </div>
          )}
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: CLOSING SUMMARY VIEW (ALL EXISTING SECTIONS PRESERVED)         */}
      {/* ===================================================================== */}
      {mainTab === 'closing' && (
        <>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div>
                <h3 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-blue-600" />
                  <span>Date Closing Summary</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Daily Cutting Receiving, Cut to Pack Delivery, Export / Out Summary &amp; Closing Balance
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5">
                  <span className="text-[11px] font-bold text-slate-600">Date:</span>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={e => setSelectedDate(e.target.value || todayStr)}
                    className="bg-transparent text-xs sm:text-sm font-mono font-bold text-slate-900 outline-none cursor-pointer"
                    aria-label="Select Activity Date"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedDate(todayStr)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    selectedDate === todayStr
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(yesterdayStr)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    selectedDate === yesterdayStr
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Yesterday
                </button>

                <button
                  type="button"
                  onClick={handlePrintClosingPdf}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Print / PDF Closing Report</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 mr-1">
                  <Filter className="w-3.5 h-3.5" />
                  <span>Show:</span>
                </span>
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    filterMode === 'all'
                      ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('export')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    filterMode === 'export'
                      ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-blue-50'
                  }`}
                >
                  Only Export / Out
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('cutting')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    filterMode === 'cutting'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-amber-50'
                  }`}
                >
                  Only Cutting
                </button>
              </div>

              <div className="text-xs font-semibold text-slate-500">
                Showing report for <strong className="text-slate-900 font-mono">{formatDate(selectedDate)}</strong>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-amber-800">
                <span className="text-xs font-bold uppercase tracking-wider">Cutting Received Today</span>
                <Scissors className="w-4 h-4 text-amber-600" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-amber-950">
                {cuttingReceivedToday.toLocaleString()} <span className="text-xs font-sans font-bold">Pairs</span>
              </div>
              <p className="text-[11px] text-amber-800/80 mt-1">
                {cuttingDetailRows.length} Article batch row(s) on {formatDate(selectedDate)}
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-emerald-800">
                <span className="text-xs font-bold uppercase tracking-wider">Cut to Pack / Delivered Today</span>
                <PackageCheck className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-emerald-950">
                {deliveredToday.toLocaleString()} <span className="text-xs font-sans font-bold">Pairs</span>
              </div>
              <p className="text-[11px] text-emerald-800/80 mt-1">
                {deliveredRows.length} Delivery pass entry(s)
              </p>
            </div>

            <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-blue-800">
                <span className="text-xs font-bold uppercase tracking-wider">Export / Out Today</span>
                <Send className="w-4 h-4 text-blue-600" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-blue-950">
                {exportOutToday.toLocaleString()} <span className="text-xs font-sans font-bold">Pairs</span>
              </div>
              <p className="text-[11px] text-blue-800/80 mt-1">
                {exportCustomerTotals.length} Customer(s) billed / out
              </p>
            </div>

            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-2xs">
              <div className="flex items-center justify-between text-indigo-800">
                <span className="text-xs font-bold uppercase tracking-wider">Total Received Today</span>
                <TrendingUp className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-indigo-950">
                {totalReceivedToday.toLocaleString()} <span className="text-xs font-sans font-bold">Pairs</span>
              </div>
              <p className="text-[11px] text-indigo-800/80 mt-1">
                Cutting ({cuttingReceivedToday.toLocaleString()}) + Other Receiving ({otherReceivingToday.toLocaleString()})
              </p>
            </div>
          </div>

          {!hasAnyEntry ? (
            <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-12 text-center">
              <Layers className="w-10 h-10 mx-auto mb-3 text-slate-300" />
              <h3 className="text-base font-black text-slate-700">Is date ko koi entry nahi hai</h3>
              <p className="text-xs text-slate-500 mt-1">
                No Cutting, Delivery, or Export records found for {formatDate(selectedDate)}. Select another date above.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {showCuttingSection && (
                <section className="rounded-2xl border border-amber-200 bg-white shadow-xs overflow-hidden">
                  <div className="px-5 py-3.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm sm:text-base font-black text-amber-950">
                        Section 1 — Cutting Detail (Is date ko itni Cutting hui hai)
                      </h3>
                      <p className="text-xs text-amber-800">
                        {formatDate(selectedDate)} &bull; Total Cutting Received: <strong className="font-mono">{cuttingReceivedToday.toLocaleString()} Pairs</strong>
                      </p>
                    </div>
                  </div>

                  {cuttingDetailRows.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Is date ko koi Cutting entry nahi hai.
                    </div>
                  ) : (
                    <>
                      <div className="erp-mobile-only divide-y divide-slate-200">
                        {cuttingDetailRows.map(row => (
                          <div key={row.key} className="p-3.5 space-y-2 bg-white">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-black text-slate-900">{row.article}</div>
                                <div className="text-xs font-semibold text-slate-700">{row.customer} &bull; {row.orderNo}</div>
                                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                  {formatDate(row.date)} &bull; {row.billNo}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="text-sm font-mono font-black text-amber-700">
                                  {row.totalPairs.toLocaleString()} Pairs
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleOpenArticlePdf({
                                    article: row.article,
                                    orderId: row.orderId,
                                    orderNo: row.orderNo,
                                    customerName: row.customer
                                  })}
                                  className="mt-1 inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 cursor-pointer"
                                >
                                  <FileText className="w-3 h-3 text-rose-600" />
                                  <span>PDF</span>
                                </button>
                              </div>
                            </div>
                            <div className="text-[11px] font-mono text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200">
                              Sizes: {row.sizeBreakdown}
                            </div>
                          </div>
                        ))}
                      </div>

                      <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                        <table className="w-full min-w-[820px] text-left text-xs border-collapse">
                          <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                            <tr>
                              <th className="py-3 px-4 sticky left-0 z-10 bg-slate-100 w-[108px] min-w-[108px]">Date</th>
                              <th className="py-3 px-3 sticky left-[108px] z-10 bg-slate-100 w-[135px] min-w-[135px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Bill / Gate Pass No</th>
                              <th className="py-3 px-4">Order No</th>
                              <th className="py-3 px-4">Customer</th>
                              <th className="py-3 px-4">Article</th>
                              <th className="py-3 px-4">Size-wise Cutting Received</th>
                              <th className="py-3 px-4 text-right">Total Pairs</th>
                              <th className="py-3 px-3 text-center">PDF</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {cuttingDetailRows.map(row => (
                              <tr key={row.key} className="group bg-white hover:bg-amber-50/40 transition">
                                <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-amber-50">{formatDate(row.date)}</td>
                                <td className="py-3 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap sticky left-[108px] z-10 bg-white group-hover:bg-amber-50 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">{row.billNo}</td>
                                <td className="py-3 px-4">
                                  {row.orderId ? (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenOrder(row.orderId, row.orderNo, row.customer)}
                                      className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono font-bold text-[11px] hover:bg-blue-100 cursor-pointer"
                                    >
                                      {row.orderNo}
                                    </button>
                                  ) : (
                                    <span className="font-mono text-slate-500">{row.orderNo}</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 font-semibold text-slate-800">{row.customer}</td>
                                <td className="py-3 px-4 font-black text-slate-900">{row.article}</td>
                                <td className="py-3 px-4 font-mono text-slate-700">{row.sizeBreakdown}</td>
                                <td className="py-3 px-4 text-right font-mono font-black text-amber-700">
                                  {row.totalPairs.toLocaleString()}
                                </td>
                                <td className="py-3 px-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenArticlePdf({
                                      article: row.article,
                                      orderId: row.orderId,
                                      orderNo: row.orderNo,
                                      customerName: row.customer
                                    })}
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer"
                                    title={`PDF Preview for ${row.article}`}
                                  >
                                    <FileText className="w-3 h-3 text-rose-600" />
                                    <span>PDF</span>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot className="bg-amber-50 font-black text-xs border-t border-amber-200 text-amber-950">
                            <tr>
                              <td className="py-3 px-4" colSpan={6}>TOTAL CUTTING RECEIVED ({formatDate(selectedDate)})</td>
                              <td className="py-3 px-4 text-right font-mono">{cuttingReceivedToday.toLocaleString()} Pairs</td>
                              <td />
                            </tr>
                          </tfoot>
                        </table>
                      </DragScrollDiv>
                    </>
                  )}
                </section>
              )}

              {showExportSection && (
                <section className="rounded-2xl border border-blue-200 bg-white shadow-xs overflow-hidden">
                  <div className="px-5 py-3.5 bg-blue-50 border-b border-blue-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm sm:text-base font-black text-blue-950">
                        Section 2 — Export / Out Detail ({exportQuestionHeading})
                      </h3>
                      <p className="text-xs text-blue-800">
                        Kis kis ko hua: <strong className="font-mono">{exportCustomerTotals.length}</strong> Customer(s) &bull; Total Export / Out: <strong className="font-mono">{exportOutToday.toLocaleString()} Pairs</strong>
                      </p>
                    </div>
                  </div>

                  {exportRows.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Is date ko koi Export / Out entry nahi hai.
                    </div>
                  ) : (
                    <>
                      <div className="erp-mobile-only divide-y divide-slate-200">
                        {exportRows.map(row => (
                          <div key={row.key} className="p-3.5 space-y-2 bg-white">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-black text-slate-900">{row.customerName}</div>
                                <div className="text-xs font-bold text-slate-700">{row.article} &bull; {row.orderNo}</div>
                                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                  {formatDate(row.date)}{row.billNos.length > 0 ? ` • ${row.billNos.join(', ')}` : ''}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="text-sm font-mono font-black text-blue-700">
                                  {row.totalPairsOut.toLocaleString()} Pairs
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleOpenArticlePdf({
                                    article: row.article,
                                    orderId: row.orderId,
                                    orderNo: row.orderNo,
                                    customerName: row.customerName
                                  })}
                                  className="mt-1 inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 cursor-pointer"
                                >
                                  <FileText className="w-3 h-3 text-rose-600" />
                                  <span>PDF</span>
                                </button>
                              </div>
                            </div>
                            <div className="text-[11px] font-mono text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200">
                              Sizes: {row.sizeBreakdown}
                            </div>
                          </div>
                        ))}
                      </div>

                      <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                        <table className="w-full min-w-[820px] text-left text-xs border-collapse">
                          <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                            <tr>
                              <th className="py-3 px-4 sticky left-0 z-10 bg-slate-100 w-[108px] min-w-[108px]">Date</th>
                              <th className="py-3 px-4 sticky left-[108px] z-10 bg-slate-100 min-w-[160px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Customer Name</th>
                              <th className="py-3 px-3">Bill / Gate Pass No</th>
                              <th className="py-3 px-4">Order No</th>
                              <th className="py-3 px-4">Article</th>
                              <th className="py-3 px-4">Size-wise Export</th>
                              <th className="py-3 px-4 text-right">Total Pairs Out</th>
                              <th className="py-3 px-3 text-center">PDF</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {exportRows.map(row => (
                              <tr key={row.key} className="group bg-white hover:bg-blue-50/40 transition">
                                <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-blue-50">{formatDate(row.date)}</td>
                                <td className="py-3 px-4 font-bold text-slate-900 sticky left-[108px] z-10 bg-white group-hover:bg-blue-50 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                                  <div>{row.customerName}</div>
                                </td>
                                <td className="py-3 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                                  {row.billNos.length > 0 ? row.billNos.join(', ') : '-'}
                                </td>
                                <td className="py-3 px-4">
                                  {row.orderId ? (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenOrder(row.orderId, row.orderNo, row.customerName)}
                                      className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono font-bold text-[11px] hover:bg-blue-100 cursor-pointer"
                                    >
                                      {row.orderNo}
                                    </button>
                                  ) : (
                                    <span className="font-mono text-slate-500">{row.orderNo}</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 font-black text-slate-900">{row.article}</td>
                                <td className="py-3 px-4 font-mono text-slate-700">{row.sizeBreakdown}</td>
                                <td className="py-3 px-4 text-right font-mono font-black text-blue-700">
                                  {row.totalPairsOut.toLocaleString()}
                                </td>
                                <td className="py-3 px-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenArticlePdf({
                                      article: row.article,
                                      orderId: row.orderId,
                                      orderNo: row.orderNo,
                                      customerName: row.customerName
                                    })}
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer"
                                    title={`PDF Preview for ${row.article}`}
                                  >
                                    <FileText className="w-3 h-3 text-rose-600" />
                                    <span>PDF</span>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot className="bg-blue-50 font-black text-xs border-t border-blue-200 text-blue-950">
                            <tr>
                              <td className="py-3 px-4" colSpan={6}>TOTAL EXPORT / OUT ({formatDate(selectedDate)})</td>
                              <td className="py-3 px-4 text-right font-mono">{exportOutToday.toLocaleString()} Pairs</td>
                              <td />
                            </tr>
                          </tfoot>
                        </table>
                      </DragScrollDiv>

                      {exportCustomerTotals.length > 0 && (
                        <div className="border-t border-blue-100 bg-slate-50 px-5 py-3.5">
                          <div className="text-[11px] font-black uppercase tracking-wider text-slate-600 mb-2">
                            Customer-Wise Export Totals (Kis kis ko hua)
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {exportCustomerTotals.map(c => (
                              <div
                                key={c.customerName}
                                className="flex items-center justify-between rounded-xl border border-blue-200 bg-white px-3.5 py-2 text-xs"
                              >
                                <span className="font-bold text-slate-800 truncate">{c.customerName}</span>
                                <span className="font-mono font-black text-blue-700 shrink-0 ml-2">
                                  {c.totalPairsOut.toLocaleString()} Pairs
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}

              {showDeliveredSection && deliveredRows.length > 0 && (
                <section className="rounded-2xl border border-emerald-200 bg-white shadow-xs overflow-hidden">
                  <div className="px-5 py-3.5 bg-emerald-50 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm sm:text-base font-black text-emerald-950">
                        Section 3 — Cut to Pack / Delivered Detail
                      </h3>
                      <p className="text-xs text-emerald-800">
                        {formatDate(selectedDate)} &bull; Total Cut to Pack / Delivered: <strong className="font-mono">{deliveredToday.toLocaleString()} Pairs</strong>
                      </p>
                    </div>
                  </div>
                  <DragScrollDiv className="overflow-x-auto">
                    <table className="w-full min-w-[820px] text-left text-xs border-collapse">
                      <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-4 sticky left-0 z-10 bg-slate-100 w-[108px] min-w-[108px]">Date</th>
                          <th className="py-3 px-4 sticky left-[108px] z-10 bg-slate-100 w-[135px] min-w-[135px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">Gate Pass No</th>
                          <th className="py-3 px-4">Customer</th>
                          <th className="py-3 px-4">Order No</th>
                          <th className="py-3 px-4">Article</th>
                          <th className="py-3 px-4">Size</th>
                          <th className="py-3 px-4 text-right">Delivered Pairs</th>
                          <th className="py-3 px-3 text-center">PDF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {deliveredRows.map(row => (
                          <tr key={row.id} className="group bg-white hover:bg-emerald-50/40 transition">
                            <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-emerald-50">{formatDate(row.date)}</td>
                            <td className="py-3 px-4 font-mono text-slate-600 sticky left-[108px] z-10 bg-white group-hover:bg-emerald-50 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">{row.gatePassNo}</td>
                            <td className="py-3 px-4 font-semibold text-slate-900">{row.customerName}</td>
                            <td className="py-3 px-4 font-mono text-blue-700 font-bold">{row.orderNo}</td>
                            <td className="py-3 px-4 font-black text-slate-900">{row.article}</td>
                            <td className="py-3 px-4 text-slate-700">{row.size}</td>
                            <td className={`py-3 px-4 text-right font-mono font-black ${row.pairs < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                              {row.pairs.toLocaleString()}
                            </td>
                            <td className="py-3 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => handleOpenArticlePdf({
                                  article: row.article,
                                  orderId: row.orderId,
                                  orderNo: row.orderNo,
                                  customerName: row.customerName
                                })}
                                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700 cursor-pointer"
                                title={`PDF Preview for ${row.article}`}
                              >
                                <FileText className="w-3 h-3 text-rose-600" />
                                <span>PDF</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </DragScrollDiv>
                </section>
              )}
            </div>
          )}

          <div className="rounded-2xl border-2 border-blue-200 bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white p-5 sm:p-6 shadow-md">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h3 className="text-base sm:text-lg font-black tracking-tight">
                  Closing Report - {formatDate(selectedDate)}
                </h3>
                <p className="text-xs sm:text-sm text-blue-200 font-mono mt-1.5">
                  Total Cutting Received ({cuttingReceivedToday.toLocaleString()}) &minus; Total Delivered ({deliveredToday.toLocaleString()}) &minus; Total Export ({exportOutToday.toLocaleString()}) ={' '}
                  <strong className="text-white text-base">
                    Balance: {closingBalance.toLocaleString()} Pairs
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={handlePrintClosingPdf}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white text-slate-900 hover:bg-blue-50 px-4 py-2.5 text-xs font-black shadow-sm transition cursor-pointer shrink-0"
              >
                <FileText className="w-4 h-4 text-rose-600" />
                <span>View / Download Closing PDF</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* STEP 1 POPUP: CREATE DAILY PAGE (DATE + TYPE CHECKBOX + NOTE)         */}
      {/* ===================================================================== */}
      {isStep1Open && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
          onClick={() => setIsStep1Open(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-rose-400" />
                <div>
                  <h3 className="text-sm sm:text-base font-black">Create Daily Page</h3>
                  <p className="text-[11px] text-slate-300">
                    Date aur Page Type choose karein (1 page = 1 type)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsStep1Open(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* Date Picker */}
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1.5">
                  1. Date Select Karein
                </label>
                <input
                  type="date"
                  value={step1Date}
                  onChange={e => setStep1Date(e.target.value || todayStr)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-mono font-bold text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              {/* Type Selector (whole-row clickable >= 24x24px checkbox cards) */}
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1.5">
                  2. Page Type Select Karein (Compulsory)
                </label>
                <div className="space-y-2">
                  {DAILY_PAGE_TYPE_OPTIONS.map(opt => {
                    const checked = step1Type === opt.type;
                    return (
                      <div
                        key={opt.type}
                        role="checkbox"
                        aria-checked={checked}
                        tabIndex={0}
                        onClick={() => setStep1Type(checked ? null : opt.type)}
                        onKeyDown={e => {
                          if (e.key === ' ' || e.key === 'Enter') {
                            e.preventDefault();
                            setStep1Type(checked ? null : opt.type);
                          }
                        }}
                        className={`flex items-start gap-3 rounded-xl border-2 p-3 transition cursor-pointer select-none ${
                          checked
                            ? 'border-blue-600 bg-blue-50 shadow-2xs'
                            : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-blue-50/40'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 w-6 h-6 min-w-[24px] min-h-[24px] rounded-md border-2 flex items-center justify-center transition ${
                            checked
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-400 text-transparent'
                          }`}
                        >
                          <Check className="w-4 h-4 stroke-[3]" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-black text-slate-900">
                            {opt.label}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {opt.hint}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Note / Title */}
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1.5">
                  3. Note / Title (Optional)
                </label>
                <input
                  type="text"
                  value={step1Title}
                  onChange={e => setStep1Title(e.target.value)}
                  placeholder="e.g. Aaj ki cutting - OSHAWA wali"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsStep1Open(false)}
                className="rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!step1Type}
                onClick={handleConfirmStep1}
                className={`rounded-xl px-5 py-2 text-xs sm:text-sm font-black transition ${
                  step1Type
                    ? 'bg-blue-900 hover:bg-blue-950 text-white shadow-sm cursor-pointer'
                    : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                }`}
              >
                OK - Open Page
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DUPLICATE ENTRY CONFIRM MODAL */}
      <DuplicateConfirmModal
        isOpen={Boolean(duplicateDailyConfirm)}
        title="Same Entry Dobara?"
        message={duplicateDailyConfirm?.message || ''}
        confirmLabel="YES - Add Karain"
        cancelLabel="NO - Mat Karain"
        isBusy={isSavingPage}
        onConfirmYes={async () => {
          const pending = duplicateDailyConfirm;
          setDuplicateDailyConfirm(null);
          if (pending) await pending.onConfirmAdd();
        }}
        onCancelNo={() => setDuplicateDailyConfirm(null)}
      />

      {/* DELETE DAILY PAGE CONFIRM MODAL */}
      <ActionConfirmModal
        isOpen={Boolean(pageToDelete)}
        mode="confirm"
        title="Delete Daily Page?"
        message={
          pageToDelete
            ? `Kya aap ${formatDate(pageToDelete.date)} (${DAILY_PAGE_TYPE_LABELS[pageToDelete.type]}) ka Daily Page delete karna chahte hain? Is ke linked records bhi clean honge.`
            : ''
        }
        confirmText={isDeletingPage ? 'Deleting...' : 'Delete Daily Page'}
        onConfirm={handleConfirmDeleteDailyPage}
        onClose={() => {
          if (!isDeletingPage) setPageToDelete(null);
        }}
      />
    </div>
  );
};
