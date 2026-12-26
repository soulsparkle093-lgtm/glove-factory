import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  ArrowLeft,
  Calendar,
  ChevronRight,
  Eye,
  FileText,
  History,
  Layers,
  Paperclip,
  Printer,
  Search,
  Share2,
  X
} from 'lucide-react';
import {
  AdvanceEntry,
  AdvanceParty,
  CustomPartyCategory,
  ExportBill,
  Party,
  PartyTransaction,
  ReceiveBill
} from '../../types/factory';
import { FactorySettings } from '../../data/initialFactoryData';
import { formatCurrency, getTodayKarachiDate, toPlainDateYMD } from '../../utils/factoryFormatters';
import {
  formatDDMMYYYY,
  getExportSellerName
} from '../../utils/exportLedgerPdf';
import {
  formatLedgerEntryDisplay,
  getBalanceColor,
  getBalancePdfColors,
  sanitizeLedgerText,
  SETTLED_RGB
} from '../../utils/ledgerBalanceColor';
import { formatGloveItemName } from '../../utils/formHelpers';
import { openPdfInViewer, sharePdfDocument } from '../../utils/pdfViewerBus';
import { getAdvanceStatsForParty, hasExplicitOpeningEntry } from '../../utils/advanceLedger';
import { DateInputDMY } from '../common/DateInputDMY';
import { LazyLoadFooter, useLazyVisibleCount } from '../../hooks/useLazyVisibleCount';

export type AllTxCategoryFilter = 'all' | 'customers' | 'suppliers' | 'banks' | 'advance';

export interface AllTxNavigationTarget {
  scope: 'local' | 'export' | 'advance';
  partyId: string;
  rawTx?: PartyTransaction;
  linkedBill?: ExportBill;
  receiveBill?: ReceiveBill;
  advanceEntry?: AdvanceEntry;
}

interface AllTransactionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isExportUnlocked: boolean;
  parties: Party[];
  partyTransactions: PartyTransaction[];
  exportBills: ExportBill[];
  receiveBills: ReceiveBill[];
  advanceParties: AdvanceParty[];
  advanceEntries: AdvanceEntry[];
  customPartyCategories?: CustomPartyCategory[];
  settings: FactorySettings;
  initialCategory?: AllTxCategoryFilter;
  ledgerScopeFilter?: 'local' | 'export' | 'advance' | 'all';
  onSelectEntry?: (target: AllTxNavigationTarget) => void;
}

interface UnifiedTxRow {
  id: string;
  scope: 'local' | 'export' | 'advance';
  companyLabel: string;
  categoryBucket: Exclude<AllTxCategoryFilter, 'all'>;
  categoryLabel: string;
  partyId: string;
  partyName: string;
  date: string;
  ymd: string;
  createdAt?: unknown;
  timeMs: number;
  isRealBill: boolean;
  billNo: string;
  detail: string;
  hasAttachments: boolean;
  youGave: number;
  youGot: number;
  combinedBalanceAfter: number;
  navTarget: AllTxNavigationTarget;
}

interface MixedCompanyRecord {
  scope: 'local' | 'export' | 'advance';
  companyLabel: string;
  partyId: string;
  partyName: string;
  openingBalance: number;
  balance: number;
  txCount: number;
}

interface MixedPartyGroup {
  key: string;
  displayName: string;
  scopes: Array<'local' | 'export' | 'advance'>;
  records: MixedCompanyRecord[];
  combinedOpeningBalance: number;
  combinedBalance: number;
  totalYouGave: number;
  totalYouGot: number;
  rowsNewestFirst: UnifiedTxRow[];
}

const normalizePartyNameKey = (name?: string): string =>
  String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const getScopeBadgeMeta = (
  scope: 'local' | 'export' | 'advance'
): {
  label: string;
  className: string;
  textRgb: [number, number, number];
  fillRgb: [number, number, number];
  borderRgb: [number, number, number];
} => {
  if (scope === 'local') {
    return {
      label: 'LOCAL',
      className: 'bg-blue-50 text-blue-700 border border-blue-200',
      textRgb: [29, 78, 216],
      fillRgb: [239, 246, 255],
      borderRgb: [191, 219, 254]
    };
  }
  if (scope === 'export') {
    return {
      label: 'EXPORT',
      className: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
      textRgb: [67, 56, 202],
      fillRgb: [238, 242, 255],
      borderRgb: [199, 210, 254]
    };
  }
  return {
    label: 'ADVANCE',
    className: 'bg-amber-50 text-amber-800 border border-amber-200',
    textRgb: [180, 83, 9],
    fillRgb: [255, 251, 235],
    borderRgb: [253, 230, 138]
  };
};

const getScopeDisplayName = (scope: 'local' | 'export' | 'advance'): string =>
  scope === 'local' ? 'Local' : scope === 'export' ? 'Export' : 'Advance';

const parseCleanNum = (val: unknown): number => {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '').replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
};

const parseTimestampMs = (timestampStr?: unknown): number => {
  if (timestampStr === null || timestampStr === undefined || timestampStr === '') return 0;
  if (typeof timestampStr === 'number') return Number.isFinite(timestampStr) ? timestampStr : 0;
  if (timestampStr instanceof Date) {
    const ms = timestampStr.getTime();
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof timestampStr === 'string') {
    const trimmed = timestampStr.trim();
    if (!trimmed) return 0;
    const ms = Date.parse(trimmed);
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof timestampStr === 'object') {
    const obj = timestampStr as { toDate?: () => Date; toMillis?: () => number; seconds?: number; nanoseconds?: number };
    if (typeof obj.toMillis === 'function') {
      try {
        const ms = obj.toMillis();
        return Number.isFinite(ms) ? ms : 0;
      } catch {
        // ignore
      }
    }
    if (typeof obj.toDate === 'function') {
      try {
        const ms = obj.toDate().getTime();
        return Number.isNaN(ms) ? 0 : ms;
      } catch {
        // ignore
      }
    }
    if (typeof obj.seconds === 'number') {
      const nanos = typeof obj.nanoseconds === 'number' ? obj.nanoseconds : 0;
      return obj.seconds * 1000 + Math.floor(nanos / 1e6);
    }
  }
  return 0;
};

const normalizeRowYmd = (dateStr?: string, timestampStr?: unknown): string => {
  const cleanDate = dateStr && dateStr !== '-' ? toPlainDateYMD(dateStr) : '';
  if (cleanDate) return cleanDate;
  const fromTs = timestampStr ? toPlainDateYMD(timestampStr) : '';
  return fromTs || '1970-01-01';
};

const compareByDateTimeAsc = (
  a: { ymd: string; timeMs: number; id: string },
  b: { ymd: string; timeMs: number; id: string }
): number => {
  const dateCmp = a.ymd.localeCompare(b.ymd);
  if (dateCmp !== 0) return dateCmp;
  if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
  return a.id.localeCompare(b.id);
};

const TX_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TX_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Consistent report palette (Req 41):
// You Gave = RED, You Got = GREEN
// Balance > 0 (You Will Get) = RED, Balance < 0 (You Will Give) = GREEN, 0 = GREY
const REPORT_GAVE_TEXT = 'text-[#DC2626]';
const REPORT_GOT_TEXT = 'text-[#16A34A]';
const REPORT_GAVE_RGB: [number, number, number] = [220, 38, 38];
const REPORT_GOT_RGB: [number, number, number] = [22, 163, 74];
const REPORT_GAVE_BG_RGB: [number, number, number] = [254, 242, 242];
const REPORT_GOT_BG_RGB: [number, number, number] = [240, 253, 244];
const REPORT_GOT_BORDER_RGB: [number, number, number] = [187, 247, 208];
const REPORT_GAVE_BORDER_RGB: [number, number, number] = [254, 202, 202];
const REPORT_SETTLED_BG_RGB: [number, number, number] = [241, 245, 249];
const REPORT_SETTLED_BORDER_RGB: [number, number, number] = [203, 213, 225];
const REPORT_SETTLED_TEXT_RGB: [number, number, number] = [71, 85, 105];

const formatAllTxDateTime = (dateStr?: string, timestampStr?: unknown): string => {
  const baseYmd =
    (dateStr && dateStr !== '-' ? toPlainDateYMD(dateStr) : '') ||
    (timestampStr ? toPlainDateYMD(timestampStr) : '');
  if (!baseYmd) return '-';

  const parts = baseYmd.split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => Number.isNaN(n))) return formatDDMMYYYY(baseYmd);

  const [y, m, d] = parts;
  const utcDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const weekday = TX_WEEKDAYS[utcDate.getUTCDay()];
  const month = TX_MONTHS[utcDate.getUTCMonth()];
  const yy = String(y).slice(-2);
  const dd = String(d).padStart(2, '0');
  const datePart = `${weekday}, ${dd} ${month} ${yy}`;

  let parsedTs: Date | null = null;
  if (typeof timestampStr === 'string' && timestampStr.includes('T')) {
    const dt = new Date(timestampStr);
    if (!Number.isNaN(dt.getTime())) parsedTs = dt;
  } else if (timestampStr instanceof Date && !Number.isNaN(timestampStr.getTime())) {
    parsedTs = timestampStr;
  } else if (timestampStr && typeof timestampStr === 'object') {
    const obj = timestampStr as { toDate?: () => Date; toMillis?: () => number; seconds?: number };
    if (typeof obj.toDate === 'function') {
      try {
        const dt = obj.toDate();
        if (!Number.isNaN(dt.getTime())) parsedTs = dt;
      } catch {
        // ignore
      }
    } else if (typeof obj.toMillis === 'function') {
      try {
        const dt = new Date(obj.toMillis());
        if (!Number.isNaN(dt.getTime())) parsedTs = dt;
      } catch {
        // ignore
      }
    } else if (typeof obj.seconds === 'number') {
      const dt = new Date(obj.seconds * 1000);
      if (!Number.isNaN(dt.getTime())) parsedTs = dt;
    }
  }

  if (!parsedTs) return datePart;
  const timePart = parsedTs.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Karachi',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
  return `${datePart} - ${timePart}`;
};

const fmtRs = (val: number, currency = 'Rs.') =>
  formatCurrency(Math.abs(Number(val) || 0), currency);

export const AllTransactionsModal: React.FC<AllTransactionsModalProps> = ({
  isOpen,
  onClose,
  isExportUnlocked,
  parties,
  partyTransactions,
  exportBills,
  receiveBills,
  advanceParties,
  advanceEntries,
  customPartyCategories = [],
  settings,
  initialCategory = 'all',
  ledgerScopeFilter = 'all',
  onSelectEntry
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<AllTxCategoryFilter>(initialCategory);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [quickDateFilter, setQuickDateFilter] = useState<'today' | 'month' | 'all'>('all');
  const [isReportView, setIsReportView] = useState(false);
  const [viewMode, setViewMode] = useState<'single' | 'mixed'>('single');
  const [selectedMixedPartyKey, setSelectedMixedPartyKey] = useState<string | null>(null);
  const [mixedFilterMultiOnly, setMixedFilterMultiOnly] = useState(false);

  const applyQuickDateFilter = (preset: 'today' | 'month' | 'all') => {
    setQuickDateFilter(preset);
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
      return;
    }
    const today = getTodayKarachiDate();
    if (preset === 'today') {
      setStartDate(today);
      setEndDate(today);
      return;
    }
    // This Month: 1st of current Karachi month through today
    const monthStart = `${today.slice(0, 7)}-01`;
    setStartDate(monthStart);
    setEndDate(today);
  };

  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery('');
    setCategoryFilter(initialCategory);
    setStartDate('');
    setEndDate('');
    setQuickDateFilter('all');
    setIsReportView(false);
    setViewMode('single');
    setSelectedMixedPartyKey(null);
    setMixedFilterMultiOnly(false);
  }, [isOpen, initialCategory]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedMixedPartyKey) setSelectedMixedPartyKey(null);
        else if (isReportView) setIsReportView(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isReportView, selectedMixedPartyKey, onClose]);

  const customCatMap = useMemo(() => {
    const map = new Map<string, CustomPartyCategory>();
    customPartyCategories.forEach(c => map.set(c.id, c));
    return map;
  }, [customPartyCategories]);

  const billById = useMemo(() => {
    const map = new Map<string, ExportBill>();
    exportBills.forEach(b => map.set(b.id, b));
    return map;
  }, [exportBills]);

  const receiveBillById = useMemo(() => {
    const map = new Map<string, ReceiveBill>();
    receiveBills.forEach(r => map.set(r.id, r));
    return map;
  }, [receiveBills]);

  // Build chronologically accurate unified transactions list (strictly hides Export when !isExportUnlocked).
  // ALL companies in the active ledger are mixed together and sorted ONLY by date & time.
  // Each row's Bal. is the COMBINED running balance across ALL parties in the ledger (including all opening balances),
  // computed from oldest -> newest so the very top (latest) entry ALWAYS equals NET BALANCE.
  const allRowsNewestFirst = useMemo<UnifiedTxRow[]>(() => {
    if (!isOpen) return [];
    const results: UnifiedTxRow[] = [];
    let combinedOpeningBalance = 0;

    const dedupedTxs = Array.from(new Map(partyTransactions.map(t => [t.id, t])).values());
    const txsByParty = new Map<string, PartyTransaction[]>();
    for (let i = 0; i < dedupedTxs.length; i++) {
      const tx = dedupedTxs[i];
      if (!tx.partyId) continue;
      let list = txsByParty.get(tx.partyId);
      if (!list) {
        list = [];
        txsByParty.set(tx.partyId, list);
      }
      list.push(tx);
    }

    // 1. Local & Export (ONLY IF isExportUnlocked) party transactions
    parties.forEach(party => {
      const scope: 'local' | 'export' = party.ledgerScope === 'local' ? 'local' : 'export';
      if (scope === 'export' && !isExportUnlocked) return;
      if (ledgerScopeFilter === 'local' && scope !== 'local') return;
      if (ledgerScopeFilter === 'export' && scope !== 'export') return;
      if (ledgerScopeFilter === 'advance') return;

      const customCat =
        party.customCategory && party.customCategory !== '__all_only__'
          ? customCatMap.get(party.customCategory)
          : undefined;
      const rawCatName = (customCat?.name || '').toLowerCase();

      let categoryBucket: 'customers' | 'suppliers' | 'banks' = 'customers';
      let categoryLabel = 'Customer';

      if (party.exportCategory === 'bank' || rawCatName.includes('bank')) {
        categoryBucket = 'banks';
        categoryLabel = customCat?.name || 'Bank';
      } else if (
        party.exportCategory === 'supplier' ||
        party.type === 'supplier' ||
        party.type === 'cutter_maker' ||
        rawCatName.includes('supplier') ||
        rawCatName.includes('cutter') ||
        rawCatName.includes('maker')
      ) {
        categoryBucket = 'suppliers';
        categoryLabel = customCat?.name || (party.type === 'cutter_maker' ? 'Makers' : 'Supplier');
      } else {
        categoryBucket = 'customers';
        categoryLabel = customCat?.name || 'Customer';
      }

      // Include every party's opening balance in the combined starting balance
      // (even parties with 0 transactions, so top entry Bal. matches NET BALANCE)
      // Local Ledger values are interchanged; Export & Advance stay untouched.
      const rawOpening = (Number(party.openingBalance) || 0) * (scope === 'local' ? -1 : 1);
      combinedOpeningBalance += rawOpening;

      const pTxs = (txsByParty.get(party.id) || []).filter(t => {
        if (scope === 'local' && t.ledgerScope === 'export') return false;
        if (scope === 'export' && t.ledgerScope === 'local') return false;
        return true;
      });

      pTxs.forEach(tx => {
        const linkedBill =
          tx.entryKind !== 'random_entry' &&
          tx.referenceType !== 'cash_payment' &&
          !tx.billAdjustmentType &&
          (tx.exportBillId || tx.referenceId)
            ? billById.get(tx.exportBillId || tx.referenceId || '')
            : undefined;

        const receiveBill =
          tx.referenceType === 'receive_bill' &&
          tx.entryKind !== 'random_entry' &&
          tx.receiveBillId
            ? receiveBillById.get(tx.receiveBillId)
            : undefined;

        if (linkedBill?.isCancelled) return;

        const ymd = normalizeRowYmd(tx.date, tx.createdAt);
        const timeMs = parseTimestampMs(tx.createdAt);
        const amt = Math.abs(Number(tx.amount) || 0);
        // Local Ledger values are interchanged; Export & Advance keep debit => You Gave (+), credit => You Got (-)
        const isYouGave = scope === 'local' ? tx.type !== 'debit' : tx.type === 'debit';

        const isRealBill =
          tx.entryKind !== 'random_entry' &&
          (Boolean(linkedBill && linkedBill.entryKind !== 'random_entry') ||
            Boolean(receiveBill && receiveBill.entryKind !== 'random_entry') ||
            tx.entryKind === 'bill');

        const isMat = Boolean(linkedBill?.billCategory === 'material_receipt');
        const rawDesc = isMat
          ? tx.description || linkedBill?.description || ''
          : formatGloveItemName(tx.description || '');
        const fallbackLabel = isRealBill
          ? receiveBill
            ? 'Receive Bill'
            : 'Bill'
          : isYouGave
            ? 'You Gave'
            : 'You Got';
        const detailText = sanitizeLedgerText(rawDesc, fallbackLabel);
        const billNo = tx.billNo || linkedBill?.billNo || receiveBill?.billNo || '-';
        const hasAtt = Boolean(
          (tx.attachments && tx.attachments.length > 0) ||
            (linkedBill?.attachments && linkedBill.attachments.length > 0) ||
            (receiveBill?.attachments && receiveBill.attachments.length > 0)
        );

        results.push({
          id: `${scope}_${tx.id}`,
          scope,
          companyLabel: getScopeDisplayName(scope),
          categoryBucket,
          categoryLabel: `${scope === 'local' ? 'Local' : 'Export'} • ${categoryLabel}`,
          partyId: party.id,
          partyName: party.name,
          date: tx.date || (typeof tx.createdAt === 'string' ? tx.createdAt.slice(0, 10) : ymd) || '-',
          ymd,
          createdAt: tx.createdAt,
          timeMs,
          isRealBill,
          billNo,
          detail: detailText,
          hasAttachments: hasAtt,
          youGave: isYouGave ? amt : 0,
          youGot: isYouGave ? 0 : amt,
          combinedBalanceAfter: 0,
          navTarget: {
            scope,
            partyId: party.id,
            rawTx: tx,
            linkedBill: linkedBill && !linkedBill.isCancelled ? linkedBill : undefined,
            receiveBill
          }
        });
      });
    });

    // 2. Advance Ledger entries
    const dedupedAdvEntries = Array.from(new Map(advanceEntries.map(e => [e.id, e])).values());
    if (ledgerScopeFilter !== 'local' && ledgerScopeFilter !== 'export') {
      const advByParty = new Map<string, AdvanceEntry[]>();
      for (let i = 0; i < dedupedAdvEntries.length; i++) {
        const entry = dedupedAdvEntries[i];
        if (!entry.partyId) continue;
        let list = advByParty.get(entry.partyId);
        if (!list) {
          list = [];
          advByParty.set(entry.partyId, list);
        }
        list.push(entry);
      }

      advanceParties.forEach(advParty => {
        const rawPartyEntries = advByParty.get(advParty.id) || [];
        const openingFallback = Math.max(0, parseCleanNum(advParty.openingBalance));
        if (openingFallback > 0 && !hasExplicitOpeningEntry(rawPartyEntries)) {
          combinedOpeningBalance += openingFallback;
        }

        rawPartyEntries.forEach(entry => {
          const ymd = normalizeRowYmd(entry.date, entry.createdAt);
          const timeMs = parseTimestampMs(entry.createdAt);
          const signedAmt = parseCleanNum(entry.amount);
          const absAmt = Math.abs(signedAmt);
          const isYouGave = signedAmt >= 0;
          const billNo = entry.billNo || entry.refNo || entry.linkedBillNo || '-';
          const detailText = sanitizeLedgerText(
            entry.detail || entry.note || '',
            isYouGave ? 'Advance Given' : 'Advance Recovered'
          );

          results.push({
            id: `advance_${entry.id}`,
            scope: 'advance',
            companyLabel: 'Advance',
            categoryBucket: 'advance',
            categoryLabel: 'Advance',
            partyId: advParty.id,
            partyName: advParty.name,
            date: entry.date || (typeof entry.createdAt === 'string' ? entry.createdAt.slice(0, 10) : ymd) || '-',
            ymd,
            createdAt: entry.createdAt,
            timeMs,
            isRealBill: entry.entryKind === 'bill',
            billNo,
            detail: detailText,
            hasAttachments: Boolean(entry.attachments && entry.attachments.length > 0),
            youGave: isYouGave ? absAmt : 0,
            youGot: isYouGave ? 0 : absAmt,
            combinedBalanceAfter: 0,
            navTarget: {
              scope: 'advance',
              partyId: advParty.id,
              advanceEntry: entry
            }
          });
        });
      });
    }

    // Mix ALL parties together and sort strictly oldest -> newest by date & time
    results.sort(compareByDateTimeAsc);

    // Compute single COMBINED running total across ALL companies (including all opening balances).
    // You Gave adds (+), You Got subtracts (-).
    let combinedRunning = combinedOpeningBalance;
    for (let i = 0; i < results.length; i++) {
      const row = results[i];
      combinedRunning += row.youGave - row.youGot;
      row.combinedBalanceAfter =
        Math.abs(combinedRunning) < 0.005 ? 0 : Number(combinedRunning.toFixed(2));
    }

    // Reverse so LATEST transaction is on top (its Bal. === NET BALANCE when all entries are included)
    return results.reverse();
  }, [
    isOpen,
    isExportUnlocked,
    ledgerScopeFilter,
    parties,
    partyTransactions,
    advanceParties,
    advanceEntries,
    customCatMap,
    billById,
    receiveBillById
  ]);

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const filteredRows = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    const fromYmd = toPlainDateYMD(startDate);
    const toYmd = toPlainDateYMD(endDate);

    return allRowsNewestFirst.filter(r => {
      if (categoryFilter !== 'all' && r.categoryBucket !== categoryFilter) return false;
      if (fromYmd && (!r.ymd || r.ymd < fromYmd)) return false;
      if (toYmd && (!r.ymd || r.ymd > toYmd)) return false;
      if (!q) return true;
      const disp = formatLedgerEntryDisplay({
        isRealBill: r.isRealBill,
        billNo: r.billNo,
        detail: r.detail,
        fallback: 'Entry'
      });
      return (
        r.partyName.toLowerCase().includes(q) ||
        r.categoryLabel.toLowerCase().includes(q) ||
        (disp.billNoLabel || '').toLowerCase().includes(q) ||
        disp.detailText.toLowerCase().includes(q) ||
        r.detail.toLowerCase().includes(q) ||
        r.date.toLowerCase().includes(q)
      );
    });
  }, [allRowsNewestFirst, categoryFilter, startDate, endDate, deferredSearchQuery]);

  const lazyTxRows = useLazyVisibleCount(filteredRows.length, {
    initialCount: 40,
    step: 40,
    resetKey: `${isOpen ? 1 : 0}|${categoryFilter}|${startDate}|${endDate}|${deferredSearchQuery}`
  });

  // Sum of positive final party balances = YOU WILL GET (RED)
  // Sum of negative final party balances = YOU WILL GIVE (GREEN)
  // NET BALANCE = YOU WILL GET - YOU WILL GIVE
  const ledgerPartyBalanceSummary = useMemo(() => {
    let totalLena = 0;
    let totalDena = 0;
    const dedupedTxs = Array.from(new Map(partyTransactions.map(t => [t.id, t])).values());
    const txsByParty = new Map<string, PartyTransaction[]>();
    for (let i = 0; i < dedupedTxs.length; i++) {
      const tx = dedupedTxs[i];
      if (!tx.partyId) continue;
      let list = txsByParty.get(tx.partyId);
      if (!list) {
        list = [];
        txsByParty.set(tx.partyId, list);
      }
      list.push(tx);
    }

    if (categoryFilter !== 'advance' && ledgerScopeFilter !== 'advance') {
      parties.forEach(p => {
        const scope: 'local' | 'export' = p.ledgerScope === 'local' ? 'local' : 'export';
        if (scope === 'export' && !isExportUnlocked) return;
        if (ledgerScopeFilter === 'local' && scope !== 'local') return;
        if (ledgerScopeFilter === 'export' && scope !== 'export') return;
        const customCat =
          p.customCategory && p.customCategory !== '__all_only__'
            ? customCatMap.get(p.customCategory)
            : undefined;
        const rawCatName = (customCat?.name || '').toLowerCase();
        let bucket: 'customers' | 'suppliers' | 'banks' = 'customers';
        if (p.exportCategory === 'bank' || rawCatName.includes('bank')) bucket = 'banks';
        else if (
          p.exportCategory === 'supplier' ||
          p.type === 'supplier' ||
          p.type === 'cutter_maker' ||
          rawCatName.includes('supplier') ||
          rawCatName.includes('cutter') ||
          rawCatName.includes('maker')
        ) {
          bucket = 'suppliers';
        }
        if (categoryFilter !== 'all' && bucket !== categoryFilter) return;

        const opening = (Number(p.openingBalance) || 0) * (scope === 'local' ? -1 : 1);
        const pTxs = (txsByParty.get(p.id) || []).filter(tx => {
          if (scope === 'local' && tx.ledgerScope === 'export') return false;
          if (scope === 'export' && tx.ledgerScope === 'local') return false;
          const linkedBill =
            tx.entryKind !== 'random_entry' &&
            tx.referenceType !== 'cash_payment' &&
            !tx.billAdjustmentType &&
            (tx.exportBillId || tx.referenceId)
              ? billById.get(tx.exportBillId || tx.referenceId || '')
              : undefined;
          return !linkedBill?.isCancelled;
        });
        const bal = pTxs.reduce((s, tx) => {
          const amt = Math.abs(Number(tx.amount) || 0);
          const isYouGave = scope === 'local' ? tx.type !== 'debit' : tx.type === 'debit';
          return s + (isYouGave ? amt : -amt);
        }, opening);

        if (bal > 0.005) totalLena += bal;
        else if (bal < -0.005) totalDena += Math.abs(bal);
      });
    }

    if (
      (ledgerScopeFilter === 'all' || ledgerScopeFilter === 'advance') &&
      (categoryFilter === 'all' || categoryFilter === 'advance')
    ) {
      const dedupedAdv = Array.from(new Map(advanceEntries.map(e => [e.id, e])).values());
      advanceParties.forEach(ap => {
        const stats = getAdvanceStatsForParty(
          ap.id,
          dedupedAdv,
          ap.createdAt,
          ap.openingBalance
        );
        const bal = stats.balance;
        if (bal > 0.005) totalLena += bal;
        else if (bal < -0.005) totalDena += Math.abs(bal);
      });
    }

    const net = totalLena - totalDena;
    return {
      totalLena,
      totalDena,
      net: Math.abs(net) < 0.005 ? 0 : net
    };
  }, [
    categoryFilter,
    ledgerScopeFilter,
    isExportUnlocked,
    parties,
    partyTransactions,
    advanceParties,
    advanceEntries,
    customCatMap,
    billById
  ]);

  const totalBalanceSummary = ledgerPartyBalanceSummary.net;

  // READ-ONLY Mixed Companies grouping (like DigiKhata).
  // Strictly respects isExportUnlocked and NEVER modifies or merges any Firestore data.
  const mixedGroupsAll = useMemo<MixedPartyGroup[]>(() => {
    if (!isOpen || viewMode !== 'mixed') return [];

    const groupsMap = new Map<
      string,
      {
        key: string;
        displayName: string;
        records: MixedCompanyRecord[];
        rawRows: UnifiedTxRow[];
        combinedOpeningBalance: number;
      }
    >();

    const getOrCreateGroup = (partyName: string) => {
      const cleanedName = String(partyName || '').trim() || 'Unnamed Party';
      const key = normalizePartyNameKey(cleanedName);
      let g = groupsMap.get(key);
      if (!g) {
        g = {
          key,
          displayName: cleanedName,
          records: [],
          rawRows: [],
          combinedOpeningBalance: 0
        };
        groupsMap.set(key, g);
      }
      return g;
    };

    const dedupedTxs = Array.from(new Map(partyTransactions.map(t => [t.id, t])).values());
    const txsByParty = new Map<string, PartyTransaction[]>();
    for (let i = 0; i < dedupedTxs.length; i++) {
      const tx = dedupedTxs[i];
      if (!tx.partyId) continue;
      let list = txsByParty.get(tx.partyId);
      if (!list) {
        list = [];
        txsByParty.set(tx.partyId, list);
      }
      list.push(tx);
    }

    // 1. Local + Export (ONLY if isExportUnlocked)
    parties.forEach(party => {
      const scope: 'local' | 'export' = party.ledgerScope === 'local' ? 'local' : 'export';
      if (scope === 'export' && !isExportUnlocked) return;

      const customCat =
        party.customCategory && party.customCategory !== '__all_only__'
          ? customCatMap.get(party.customCategory)
          : undefined;
      const rawCatName = (customCat?.name || '').toLowerCase();
      let categoryBucket: 'customers' | 'suppliers' | 'banks' = 'customers';
      let categoryLabel = 'Customer';
      if (party.exportCategory === 'bank' || rawCatName.includes('bank')) {
        categoryBucket = 'banks';
        categoryLabel = customCat?.name || 'Bank';
      } else if (
        party.exportCategory === 'supplier' ||
        party.type === 'supplier' ||
        party.type === 'cutter_maker' ||
        rawCatName.includes('supplier') ||
        rawCatName.includes('cutter') ||
        rawCatName.includes('maker')
      ) {
        categoryBucket = 'suppliers';
        categoryLabel = customCat?.name || (party.type === 'cutter_maker' ? 'Makers' : 'Supplier');
      } else {
        categoryBucket = 'customers';
        categoryLabel = customCat?.name || 'Customer';
      }

      const group = getOrCreateGroup(party.name);
      const opening = (Number(party.openingBalance) || 0) * (scope === 'local' ? -1 : 1);
      group.combinedOpeningBalance += opening;

      const pTxs = (txsByParty.get(party.id) || []).filter(t => {
        if (scope === 'local' && t.ledgerScope === 'export') return false;
        if (scope === 'export' && t.ledgerScope === 'local') return false;
        return true;
      });

      let recordBal = opening;
      let validCount = 0;

      pTxs.forEach(tx => {
        const linkedBill =
          tx.entryKind !== 'random_entry' &&
          tx.referenceType !== 'cash_payment' &&
          !tx.billAdjustmentType &&
          (tx.exportBillId || tx.referenceId)
            ? billById.get(tx.exportBillId || tx.referenceId || '')
            : undefined;
        const receiveBill =
          tx.referenceType === 'receive_bill' &&
          tx.entryKind !== 'random_entry' &&
          tx.receiveBillId
            ? receiveBillById.get(tx.receiveBillId)
            : undefined;
        if (linkedBill?.isCancelled) return;

        validCount += 1;
        const ymd = normalizeRowYmd(tx.date, tx.createdAt);
        const timeMs = parseTimestampMs(tx.createdAt);
        const amt = Math.abs(Number(tx.amount) || 0);
        // Local Ledger values are interchanged; Export & Advance keep debit => You Gave (+), credit => You Got (-)
        const isYouGave = scope === 'local' ? tx.type !== 'debit' : tx.type === 'debit';
        recordBal += isYouGave ? amt : -amt;

        const isRealBill =
          tx.entryKind !== 'random_entry' &&
          (Boolean(linkedBill && linkedBill.entryKind !== 'random_entry') ||
            Boolean(receiveBill && receiveBill.entryKind !== 'random_entry') ||
            tx.entryKind === 'bill');
        const isMat = Boolean(linkedBill?.billCategory === 'material_receipt');
        const rawDesc = isMat
          ? tx.description || linkedBill?.description || ''
          : formatGloveItemName(tx.description || '');
        const fallbackLabel = isRealBill
          ? receiveBill
            ? 'Receive Bill'
            : 'Bill'
          : isYouGave
            ? 'You Gave'
            : 'You Got';
        const detailText = sanitizeLedgerText(rawDesc, fallbackLabel);
        const billNo = tx.billNo || linkedBill?.billNo || receiveBill?.billNo || '-';
        const hasAtt = Boolean(
          (tx.attachments && tx.attachments.length > 0) ||
            (linkedBill?.attachments && linkedBill.attachments.length > 0) ||
            (receiveBill?.attachments && receiveBill.attachments.length > 0)
        );

        group.rawRows.push({
          id: `${scope}_${tx.id}`,
          scope,
          companyLabel: getScopeDisplayName(scope),
          categoryBucket,
          categoryLabel: `${getScopeDisplayName(scope)} • ${categoryLabel}`,
          partyId: party.id,
          partyName: party.name,
          date: tx.date || (typeof tx.createdAt === 'string' ? tx.createdAt.slice(0, 10) : ymd) || '-',
          ymd,
          createdAt: tx.createdAt,
          timeMs,
          isRealBill,
          billNo,
          detail: detailText,
          hasAttachments: hasAtt,
          youGave: isYouGave ? amt : 0,
          youGot: isYouGave ? 0 : amt,
          combinedBalanceAfter: 0,
          navTarget: {
            scope,
            partyId: party.id,
            rawTx: tx,
            linkedBill: linkedBill && !linkedBill.isCancelled ? linkedBill : undefined,
            receiveBill
          }
        });
      });

      group.records.push({
        scope,
        companyLabel: getScopeDisplayName(scope),
        partyId: party.id,
        partyName: party.name,
        openingBalance: opening,
        balance: Math.abs(recordBal) < 0.005 ? 0 : Number(recordBal.toFixed(2)),
        txCount: validCount
      });
    });

    // 2. Advance Ledger parties & entries
    const dedupedAdvEntries = Array.from(new Map(advanceEntries.map(e => [e.id, e])).values());
    const advByParty = new Map<string, AdvanceEntry[]>();
    for (let i = 0; i < dedupedAdvEntries.length; i++) {
      const entry = dedupedAdvEntries[i];
      if (!entry.partyId) continue;
      let list = advByParty.get(entry.partyId);
      if (!list) {
        list = [];
        advByParty.set(entry.partyId, list);
      }
      list.push(entry);
    }

    advanceParties.forEach(advParty => {
      const group = getOrCreateGroup(advParty.name);
      const rawPartyEntries = advByParty.get(advParty.id) || [];
      const openingFallback = Math.max(0, parseCleanNum(advParty.openingBalance));
      const useFallback = openingFallback > 0 && !hasExplicitOpeningEntry(rawPartyEntries);
      if (useFallback) {
        group.combinedOpeningBalance += openingFallback;
      }

      const advStats = getAdvanceStatsForParty(
        advParty.id,
        dedupedAdvEntries,
        advParty.createdAt,
        advParty.openingBalance
      );

      rawPartyEntries.forEach(entry => {
        const ymd = normalizeRowYmd(entry.date, entry.createdAt);
        const timeMs = parseTimestampMs(entry.createdAt);
        const signedAmt = parseCleanNum(entry.amount);
        const absAmt = Math.abs(signedAmt);
        const isYouGave = signedAmt >= 0;
        const billNo = entry.billNo || entry.refNo || entry.linkedBillNo || '-';
        const detailText = sanitizeLedgerText(
          entry.detail || entry.note || '',
          isYouGave ? 'Advance Given' : 'Advance Recovered'
        );

        group.rawRows.push({
          id: `advance_${entry.id}`,
          scope: 'advance',
          companyLabel: 'Advance',
          categoryBucket: 'advance',
          categoryLabel: 'Advance',
          partyId: advParty.id,
          partyName: advParty.name,
          date: entry.date || (typeof entry.createdAt === 'string' ? entry.createdAt.slice(0, 10) : ymd) || '-',
          ymd,
          createdAt: entry.createdAt,
          timeMs,
          isRealBill: entry.entryKind === 'bill',
          billNo,
          detail: detailText,
          hasAttachments: Boolean(entry.attachments && entry.attachments.length > 0),
          youGave: isYouGave ? absAmt : 0,
          youGot: isYouGave ? 0 : absAmt,
          combinedBalanceAfter: 0,
          navTarget: {
            scope: 'advance',
            partyId: advParty.id,
            advanceEntry: entry
          }
        });
      });

      group.records.push({
        scope: 'advance',
        companyLabel: 'Advance',
        partyId: advParty.id,
        partyName: advParty.name,
        openingBalance: useFallback ? openingFallback : 0,
        balance: Math.abs(advStats.balance) < 0.005 ? 0 : Number(advStats.balance.toFixed(2)),
        txCount: rawPartyEntries.length
      });
    });

    const scopeOrder: Array<'local' | 'export' | 'advance'> = ['local', 'export', 'advance'];
    const finalGroups: MixedPartyGroup[] = [];

    groupsMap.forEach(g => {
      g.rawRows.sort(compareByDateTimeAsc);
      let running = g.combinedOpeningBalance;
      let totalGave = 0;
      let totalGot = 0;
      for (let i = 0; i < g.rawRows.length; i++) {
        const r = g.rawRows[i];
        totalGave += r.youGave;
        totalGot += r.youGot;
        running += r.youGave - r.youGot;
        r.combinedBalanceAfter = Math.abs(running) < 0.005 ? 0 : Number(running.toFixed(2));
      }

      const combinedBalRaw = g.records.reduce((s, rec) => s + rec.balance, 0);
      const combinedBalance = Math.abs(combinedBalRaw) < 0.005 ? 0 : Number(combinedBalRaw.toFixed(2));
      const uniqueScopes = scopeOrder.filter(sc => g.records.some(rec => rec.scope === sc));

      finalGroups.push({
        key: g.key,
        displayName: g.displayName,
        scopes: uniqueScopes,
        records: g.records,
        combinedOpeningBalance: g.combinedOpeningBalance,
        combinedBalance,
        totalYouGave: totalGave,
        totalYouGot: totalGot,
        rowsNewestFirst: [...g.rawRows].reverse()
      });
    });

    // Show multi-company matches first, then alphabetical by display name
    finalGroups.sort((a, b) => {
      const aMulti = a.scopes.length > 1 || a.records.length > 1 ? 1 : 0;
      const bMulti = b.scopes.length > 1 || b.records.length > 1 ? 1 : 0;
      if (bMulti !== aMulti) return bMulti - aMulti;
      return a.displayName.localeCompare(b.displayName);
    });

    return finalGroups;
  }, [
    isOpen,
    viewMode,
    isExportUnlocked,
    parties,
    partyTransactions,
    advanceParties,
    advanceEntries,
    customCatMap,
    billById,
    receiveBillById
  ]);

  const mixedMultiCount = useMemo(
    () => mixedGroupsAll.filter(g => g.scopes.length > 1 || g.records.length > 1).length,
    [mixedGroupsAll]
  );

  const filteredMixedGroups = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    return mixedGroupsAll.filter(g => {
      if (mixedFilterMultiOnly && g.scopes.length <= 1 && g.records.length <= 1) return false;
      if (!q) return true;
      return (
        g.displayName.toLowerCase().includes(q) ||
        g.scopes.some(s => getScopeDisplayName(s).toLowerCase().includes(q)) ||
        g.rowsNewestFirst.some(r => r.detail.toLowerCase().includes(q) || (r.billNo || '').toLowerCase().includes(q))
      );
    });
  }, [mixedGroupsAll, deferredSearchQuery, mixedFilterMultiOnly]);

  const selectedMixedParty = useMemo(
    () => (viewMode === 'mixed' && selectedMixedPartyKey ? mixedGroupsAll.find(g => g.key === selectedMixedPartyKey) || null : null),
    [viewMode, selectedMixedPartyKey, mixedGroupsAll]
  );

  const filteredSelectedMixedRows = useMemo(() => {
    if (!selectedMixedParty) return [];
    const q = deferredSearchQuery.trim().toLowerCase();
    const fromYmd = toPlainDateYMD(startDate);
    const toYmd = toPlainDateYMD(endDate);

    return selectedMixedParty.rowsNewestFirst.filter(r => {
      if (fromYmd && (!r.ymd || r.ymd < fromYmd)) return false;
      if (toYmd && (!r.ymd || r.ymd > toYmd)) return false;
      if (!q) return true;
      const disp = formatLedgerEntryDisplay({
        isRealBill: r.isRealBill,
        billNo: r.billNo,
        detail: r.detail,
        fallback: 'Entry'
      });
      return (
        r.partyName.toLowerCase().includes(q) ||
        r.companyLabel.toLowerCase().includes(q) ||
        r.categoryLabel.toLowerCase().includes(q) ||
        (disp.billNoLabel || '').toLowerCase().includes(q) ||
        disp.detailText.toLowerCase().includes(q) ||
        r.detail.toLowerCase().includes(q) ||
        r.date.toLowerCase().includes(q)
      );
    });
  }, [selectedMixedParty, deferredSearchQuery, startDate, endDate]);

  const mixedSummary = useMemo(() => {
    let totalLena = 0;
    let totalDena = 0;
    const source = selectedMixedParty ? [selectedMixedParty] : filteredMixedGroups;
    source.forEach(g => {
      if (g.combinedBalance > 0.005) totalLena += g.combinedBalance;
      else if (g.combinedBalance < -0.005) totalDena += Math.abs(g.combinedBalance);
    });
    const net = totalLena - totalDena;
    return {
      totalLena,
      totalDena,
      net: Math.abs(net) < 0.005 ? 0 : net
    };
  }, [selectedMixedParty, filteredMixedGroups]);

  const lazyMixedGroups = useLazyVisibleCount(filteredMixedGroups.length, {
    initialCount: 50,
    step: 50,
    resetKey: `${isOpen ? 1 : 0}|${viewMode}|${mixedFilterMultiOnly ? 1 : 0}|${deferredSearchQuery}`
  });

  const lazyMixedRows = useLazyVisibleCount(filteredSelectedMixedRows.length, {
    initialCount: 40,
    step: 40,
    resetKey: `${isOpen ? 1 : 0}|${viewMode}|${selectedMixedPartyKey || ''}|${startDate}|${endDate}|${deferredSearchQuery}`
  });

  if (!isOpen) return null;

  const activeSummary = viewMode === 'mixed' ? mixedSummary : ledgerPartyBalanceSummary;
  const activeNetSummary = activeSummary.net;
  const activeBalanceScope = ledgerScopeFilter === 'local' ? 'local' : ledgerScopeFilter === 'advance' ? 'advance' : 'export';
  const netBalColor = getBalanceColor(activeNetSummary, activeBalanceScope);
  const sellerName = getExportSellerName(settings.factoryName || 'HIGH AIMS ENTERPRISES');
  const currency = settings.currency || 'Rs.';

  const accessibleMixedScopesLabel = isExportUnlocked ? 'Local + Export + Advance' : 'Local + Advance';
  const scopeHeading =
    viewMode === 'mixed'
      ? selectedMixedParty
        ? `${selectedMixedParty.displayName}`
        : 'Mixed Companies View'
      : ledgerScopeFilter === 'local'
        ? 'Local - All Transactions'
        : ledgerScopeFilter === 'export'
          ? 'Export - All Transactions'
          : ledgerScopeFilter === 'advance'
            ? 'Advance - All Transactions'
            : 'ALL TRANSACTIONS';
  const scopeSubtitle =
    viewMode === 'mixed'
      ? selectedMixedParty
        ? `Combined Read-Only History • ${selectedMixedParty.scopes.map(getScopeDisplayName).join(' + ')}`
        : `Read-Only Grouping • ${accessibleMixedScopesLabel}`
      : ledgerScopeFilter === 'local'
        ? 'Local Ledger Only'
        : ledgerScopeFilter === 'export'
          ? 'Export Ledger Only'
          : ledgerScopeFilter === 'advance'
            ? 'Advance Ledger Only'
            : accessibleMixedScopesLabel;
  const pdfStatementTitle =
    viewMode === 'mixed'
      ? selectedMixedParty
        ? 'MIXED COMBINED STATEMENT'
        : 'MIXED COMPANIES SUMMARY'
      : ledgerScopeFilter === 'local'
        ? 'LOCAL - ALL TRANSACTIONS'
        : ledgerScopeFilter === 'export'
          ? 'EXPORT - ALL TRANSACTIONS'
          : ledgerScopeFilter === 'advance'
            ? 'ADVANCE - ALL TRANSACTIONS'
            : 'ALL TRANSACTIONS STATEMENT';
  const pdfFilePrefix =
    viewMode === 'mixed'
      ? selectedMixedParty
        ? `Mixed_${selectedMixedParty.displayName.replace(/[^a-zA-Z0-9]+/g, '_')}_Statement`
        : 'Mixed_Companies_Summary'
      : ledgerScopeFilter === 'local'
        ? 'Local_All_Transactions'
        : ledgerScopeFilter === 'export'
          ? 'Export_All_Transactions'
          : ledgerScopeFilter === 'advance'
            ? 'Advance_All_Transactions'
            : 'All_Transactions';

  const buildPdfDoc = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginX = 10;
    const contentW = pageWidth - marginX * 2;
    const colGaveW = 36;
    const colGotW = 36;
    const colLeftW = contentW - colGaveW - colGotW;
    const colGaveX = marginX + colLeftW;
    const colGotX = colGaveX + colGaveW;
    const bottomSafeY = pageHeight - 16;

    const isMixedSummaryPdf = viewMode === 'mixed' && !selectedMixedParty;
    const drawColumnStrip = (stripY: number) => {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.rect(marginX, stripY, contentW, 7.5, 'FD');
      doc.setFillColor(...REPORT_GAVE_BG_RGB);
      doc.rect(colGaveX, stripY, colGaveW, 7.5, 'F');
      doc.setFillColor(...REPORT_GOT_BG_RGB);
      doc.rect(colGotX, stripY, colGotW, 7.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text(isMixedSummaryPdf ? 'PARTY / COMPANIES' : 'ENTRY / DETAIL', marginX + 2.5, stripY + 5);
      doc.setTextColor(...REPORT_GAVE_RGB);
      doc.text(isMixedSummaryPdf ? 'YOU WILL GET' : 'YOU GAVE', colGaveX + colGaveW - 2.5, stripY + 5, { align: 'right' });
      doc.setTextColor(...REPORT_GOT_RGB);
      doc.text(isMixedSummaryPdf ? 'YOU WILL GIVE' : 'YOU GOT', colGotX + colGotW - 2.5, stripY + 5, { align: 'right' });
      return stripY + 7.5;
    };

    // Header
    doc.setFillColor(29, 78, 216);
    doc.roundedRect(marginX, 10, contentW, 18, 2, 2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(255, 255, 255);
    doc.text(sellerName, marginX + 4, 18.5);
    doc.setFontSize(10);
    doc.text(pdfStatementTitle, pageWidth - marginX - 4, 18.5, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(219, 234, 254);
    const rangeLabel =
      startDate || endDate
        ? `Range: ${startDate ? formatDDMMYYYY(startDate) : 'Start'} to ${endDate ? formatDDMMYYYY(endDate) : 'Today'}`
        : 'All Dates';
    const headerSubLeft =
      viewMode === 'mixed'
        ? selectedMixedParty
          ? `${selectedMixedParty.displayName}  |  ${selectedMixedParty.scopes.map(getScopeDisplayName).join(' + ')}  |  ${rangeLabel}`
          : `${accessibleMixedScopesLabel}  |  Read-Only Mixed View  |  ${mixedFilterMultiOnly ? 'Multi-Company Only' : 'All Parties'}`
        : `${scopeSubtitle}  |  Category: ${categoryFilter.toUpperCase()}  |  ${rangeLabel}`;
    doc.text(headerSubLeft, marginX + 4, 24.5);
    doc.text(
      `Generated: ${formatDDMMYYYY(new Date().toISOString())}`,
      pageWidth - marginX - 4,
      24.5,
      { align: 'right' }
    );

    // 3-Box Summary Row (matches screen top cards)
    const gap = 2.5;
    const boxW = (contentW - gap * 2) / 3;
    const boxY = 31.5;
    const boxH = 16.5;

    const netBalPdf = getBalancePdfColors(activeNetSummary, activeBalanceScope);
    const balRgb = netBalPdf.textRgb;
    const balDirLabel =
      activeNetSummary > 0.005 ? 'YOU WILL GET' : activeNetSummary < -0.005 ? 'YOU WILL GIVE' : 'SETTLED';

    const drawKpi = (
      x: number,
      fillRgb: [number, number, number],
      borderRgb: [number, number, number],
      label: string,
      value: string,
      valRgb: [number, number, number],
      sub?: string,
      subRgb?: [number, number, number]
    ) => {
      doc.setFillColor(...fillRgb);
      doc.setDrawColor(...borderRgb);
      doc.setLineWidth(0.3);
      doc.roundedRect(x, boxY, boxW, boxH, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(...valRgb);
      doc.text(label, x + 2.5, boxY + 5);
      doc.setFontSize(10);
      doc.setTextColor(...valRgb);
      doc.text(value, x + 2.5, boxY + 11.2);
      if (sub) {
        doc.setFontSize(6.2);
        doc.setTextColor(...(subRgb || [100, 116, 139]));
        doc.text(sub, x + 2.5, boxY + 14.7);
      }
    };

    drawKpi(
      marginX,
      REPORT_GAVE_BG_RGB,
      REPORT_GAVE_BORDER_RGB,
      'TOTAL YOU WILL GET',
      fmtRs(activeSummary.totalLena, currency),
      REPORT_GAVE_RGB
    );
    drawKpi(
      marginX + (boxW + gap),
      REPORT_GOT_BG_RGB,
      REPORT_GOT_BORDER_RGB,
      'TOTAL YOU WILL GIVE',
      fmtRs(activeSummary.totalDena, currency),
      REPORT_GOT_RGB
    );
    drawKpi(
      marginX + (boxW + gap) * 2,
      netBalPdf.fillRgb,
      netBalPdf.borderRgb,
      'NET BALANCE',
      fmtRs(activeNetSummary, currency),
      balRgb,
      balDirLabel,
      balRgb
    );

    let y = boxY + boxH + 4;

    if (viewMode === 'mixed' && selectedMixedParty) {
      const breakdownText = selectedMixedParty.records
        .map(rec => {
          const dir = rec.balance > 0.005 ? 'You Will Get' : rec.balance < -0.005 ? 'You Will Give' : 'Settled';
          return `${rec.companyLabel}: ${fmtRs(rec.balance, currency)} (${dir})`;
        })
        .join('   |   ');
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.2);
      const bLines = doc.splitTextToSize(`Party Breakdown (Read-Only): ${breakdownText}`, contentW - 5) as string[];
      const bH = Math.max(7, bLines.length * 3.8 + 3);
      doc.roundedRect(marginX, y, contentW, bH, 1.2, 1.2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(51, 65, 85);
      bLines.forEach((ln, idx) => {
        doc.text(ln, marginX + 2.5, y + 4.5 + idx * 3.8);
      });
      y += bH + 3;
    }

    y = drawColumnStrip(y);

    if (isMixedSummaryPdf) {
      if (filteredMixedGroups.length === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(148, 163, 184);
        doc.text('No parties match the selected filters.', pageWidth / 2, y + 14, { align: 'center' });
        y += 22;
      } else {
        filteredMixedGroups.forEach(g => {
          const compSummary = g.records
            .map(r => `${r.companyLabel}: ${fmtRs(r.balance, currency)}${r.balance > 0.005 ? ' (Get)' : r.balance < -0.005 ? ' (Give)' : ''}`)
            .join('  •  ');
          const compLines = doc.splitTextToSize(compSummary, colLeftW - 5) as string[];
          const nameLines = (doc.splitTextToSize(g.displayName, colLeftW - 5) as string[]).slice(0, 2);
          const rowH = Math.max(14, 5 + nameLines.length * 4 + compLines.length * 3.4 + 2.5);

          if (y + rowH > bottomSafeY) {
            doc.addPage();
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.5);
            doc.setTextColor(30, 64, 175);
            doc.text(`${sellerName} - ${pdfStatementTitle}`, marginX, 11);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(`Page ${doc.getNumberOfPages()}`, pageWidth - marginX, 11, { align: 'right' });
            y = drawColumnStrip(14);
          }

          doc.setFillColor(255, 255, 255);
          doc.rect(marginX, y, contentW, rowH, 'F');
          doc.setFillColor(...REPORT_GAVE_BG_RGB);
          doc.rect(colGaveX, y, colGaveW, rowH, 'F');
          doc.setFillColor(...REPORT_GOT_BG_RGB);
          doc.rect(colGotX, y, colGotW, rowH, 'F');
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.2);
          doc.line(marginX, y + rowH, pageWidth - marginX, y + rowH);

          let cy = y + 4.8;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(15, 23, 42);
          nameLines.forEach(line => {
            doc.text(line, marginX + 2.5, cy);
            cy += 3.9;
          });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.8);
          doc.setTextColor(71, 85, 105);
          compLines.forEach(line => {
            doc.text(line, marginX + 2.5, cy);
            cy += 3.3;
          });

          const amtMidY = y + rowH / 2 + 1.2;
          if (g.combinedBalance > 0.005) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.6);
            doc.setTextColor(...REPORT_GAVE_RGB);
            doc.text(fmtRs(g.combinedBalance, currency), colGaveX + colGaveW - 2.5, amtMidY, { align: 'right' });
          } else if (g.combinedBalance < -0.005) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.6);
            doc.setTextColor(...REPORT_GOT_RGB);
            doc.text(fmtRs(Math.abs(g.combinedBalance), currency), colGotX + colGotW - 2.5, amtMidY, { align: 'right' });
          }
          y += rowH;
        });
      }
    } else {
      const pdfRows = viewMode === 'mixed' && selectedMixedParty ? filteredSelectedMixedRows : filteredRows;
      if (pdfRows.length === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(148, 163, 184);
        doc.text('No transactions match the selected filters.', pageWidth / 2, y + 14, { align: 'center' });
        y += 22;
      } else {
        pdfRows.forEach(r => {
          const disp = formatLedgerEntryDisplay({
            isRealBill: r.isRealBill,
            billNo: r.billNo,
            detail: r.detail,
            fallback: 'Entry'
          });
          const detailLine = disp.billNoLabel
            ? [disp.billNoLabel, disp.detailText].filter(Boolean).join(' - ')
            : disp.detailText;
          const dateTimeLabel = formatAllTxDateTime(r.date, r.createdAt);
          const badge = getScopeBadgeMeta(r.scope);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          const detailLines: string[] = detailLine
            ? (doc.splitTextToSize(detailLine, colLeftW - 5) as string[]).slice(0, 2)
            : [];
          const partyLines: string[] = (doc.splitTextToSize(r.partyName || '-', colLeftW - 5) as string[]).slice(0, 2);

          const rowH = Math.max(
            20,
            6.5 + partyLines.length * 4 + (detailLines.length > 0 ? detailLines.length * 3.3 + 0.8 : 0) + 6.5
          );

          if (y + rowH > bottomSafeY) {
            doc.addPage();
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.5);
            doc.setTextColor(30, 64, 175);
            doc.text(`${sellerName} - ${pdfStatementTitle}`, marginX, 11);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(`Page ${doc.getNumberOfPages()}`, pageWidth - marginX, 11, { align: 'right' });
            y = drawColumnStrip(14);
          }

          // Row background & subtle divider
          doc.setFillColor(255, 255, 255);
          doc.rect(marginX, y, contentW, rowH, 'F');
          // Light red middle box for YOU GAVE column, light green box for YOU GOT column
          doc.setFillColor(...REPORT_GAVE_BG_RGB);
          doc.rect(colGaveX, y, colGaveW, rowH, 'F');
          doc.setFillColor(...REPORT_GOT_BG_RGB);
          doc.rect(colGotX, y, colGotW, rowH, 'F');
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.2);
          doc.line(marginX, y + rowH, pageWidth - marginX, y + rowH);

          // Left content
          let cy = y + 4.3;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.6);
          doc.setTextColor(100, 116, 139);
          doc.text(dateTimeLabel, marginX + 2.5, cy);
          const dtW = doc.getTextWidth(dateTimeLabel);
          // Company badge next to date/time
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(5.8);
          const cBadgeW = doc.getTextWidth(badge.label) + 3;
          const cBadgeX = marginX + 2.5 + dtW + 2;
          if (cBadgeX + cBadgeW < colGaveX - 2) {
            doc.setFillColor(...badge.fillRgb);
            doc.setDrawColor(...badge.borderRgb);
            doc.setLineWidth(0.18);
            doc.roundedRect(cBadgeX, cy - 2.9, cBadgeW, 3.6, 0.8, 0.8, 'FD');
            doc.setTextColor(...badge.textRgb);
            doc.text(badge.label, cBadgeX + 1.5, cy - 0.1);
          }
          cy += 4.3;

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.2);
          doc.setTextColor(15, 23, 42);
          partyLines.forEach(line => {
            doc.text(line, marginX + 2.5, cy);
            cy += 3.9;
          });

          if (detailLines.length > 0) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.2);
            doc.setTextColor(71, 85, 105);
            detailLines.forEach(line => {
              doc.text(line, marginX + 2.5, cy);
              cy += 3.2;
            });
            cy += 0.6;
          }

          // Running balance: > 0 => You Will Get (RED), < 0 => You Will Give (GREEN), 0 => Settled (GREY)
          const rowBalClean = Math.abs(r.combinedBalanceAfter) < 0.005 ? 0 : r.combinedBalanceAfter;
          const rowBalPdf = getBalancePdfColors(rowBalClean, activeBalanceScope);
          const rowBalStatus = rowBalClean > 0.005 ? 'You Will Get' : rowBalClean < -0.005 ? 'You Will Give' : 'Settled';
          const pBg = rowBalPdf.fillRgb;
          const pBorder = rowBalPdf.borderRgb;
          const pText = rowBalPdf.textRgb;
          const balText = `Bal. ${fmtRs(rowBalClean, currency)} (${rowBalStatus})`;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.6);
          const pillW = doc.getTextWidth(balText) + 4;
          const pillH = 4.4;
          const pillY = Math.min(cy - 1.2, y + rowH - pillH - 1.6);
          doc.setFillColor(...pBg);
          doc.setDrawColor(...pBorder);
          doc.setLineWidth(0.2);
          doc.roundedRect(marginX + 2.5, pillY, pillW, pillH, 1, 1, 'FD');
          doc.setTextColor(...pText);
          doc.text(balText, marginX + 4.5, pillY + 3.1);

          // Middle: YOU GAVE (Red) — blank when 0
          const amtMidY = y + rowH / 2 + 1.2;
          if (r.youGave > 0) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.6);
            doc.setTextColor(...REPORT_GAVE_RGB);
            doc.text(fmtRs(r.youGave, currency), colGaveX + colGaveW - 2.5, amtMidY, { align: 'right' });
          }

          // Right: YOU GOT (Green) — blank when 0
          if (r.youGot > 0) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.6);
            doc.setTextColor(...REPORT_GOT_RGB);
            doc.text(fmtRs(r.youGot, currency), colGotX + colGotW - 2.5, amtMidY, { align: 'right' });
          }

          y += rowH;
        });
      }
    }

    return {
      doc,
      fileName: `${pdfFilePrefix}_${new Date().toISOString().slice(0, 10)}.pdf`,
      docTitle: `${sellerName} — ${scopeHeading}`
    };
  };

  const handleOpenPdf = () => {
    const { doc, fileName, docTitle } = buildPdfDoc();
    openPdfInViewer(doc, fileName, { title: docTitle });
  };

  const handleSharePdf = async () => {
    const { doc, fileName, docTitle } = buildPdfDoc();
    await sharePdfDocument(doc, fileName, docTitle);
  };

  return (
    <div className="fixed inset-0 z-[92] bg-white flex flex-col overflow-hidden">
      {/* 1. Blue App Header */}
      <div className="bg-blue-700 text-white px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 shrink-0 print:hidden">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (selectedMixedPartyKey) setSelectedMixedPartyKey(null);
              else if (isReportView) setIsReportView(false);
              else onClose();
            }}
            title="Back"
            aria-label="Back"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-blue-200 shrink-0 hidden sm:block" />
              <h2 className="text-[15px] sm:text-[17px] font-black tracking-tight uppercase truncate">
                {isReportView ? `${scopeHeading} Report` : scopeHeading}
              </h2>
            </div>
            <p className="text-[11px] font-semibold text-blue-100 truncate">
              {sellerName} • {scopeSubtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsReportView(v => !v)}
            className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border text-[11.5px] font-black cursor-pointer transition whitespace-nowrap ${
              isReportView
                ? 'bg-white text-blue-800 border-white'
                : 'bg-white/15 hover:bg-white/25 border-white/25 text-white'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isReportView ? 'Back to List' : 'View Report'}</span>
            <span className="sm:hidden">{isReportView ? 'List' : 'Report'}</span>
          </button>
          <button
            type="button"
            onClick={handleOpenPdf}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-[11.5px] font-black cursor-pointer shadow-2xs whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={handleSharePdf}
            title="Share PDF"
            className="hidden sm:inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-black cursor-pointer shadow-2xs whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Share</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            title="Print"
            aria-label="Print"
            className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer"
          >
            <Printer className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Print-Only Header */}
      <div className="hidden print:block px-6 py-4 border-b-2 border-slate-800">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-black uppercase text-slate-900">{sellerName}</h1>
            <p className="text-xs font-bold text-slate-600">{scopeHeading} Report</p>
          </div>
          <div className="text-right text-xs font-mono text-slate-600">
            <div>Category: {categoryFilter.toUpperCase()}</div>
            <div>Generated: {formatDDMMYYYY(new Date().toISOString())}</div>
          </div>
        </div>
      </div>

      {/* 2. 3 Summary Boxes: YOU WILL GET (RED) | YOU WILL GIVE (GREEN) | NET BALANCE */}
      <div className="bg-slate-50 border-b border-slate-200 px-3 sm:px-5 py-3 shrink-0">
        <div className="max-w-6xl mx-auto grid grid-cols-3 gap-2 sm:gap-3">
          <div className="rounded-xl bg-red-50 border border-red-200 px-2.5 sm:px-3.5 py-2.5">
            <div className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-[#DC2626] truncate">
              {viewMode === 'mixed' ? 'Total You Will Get' : 'You Will Get'}
            </div>
            <div className="text-[13px] sm:text-[17px] font-black font-mono tabular-nums mt-0.5 whitespace-nowrap text-[#DC2626]">
              {formatCurrency(activeSummary.totalLena, currency)}
            </div>
          </div>

          <div className="rounded-xl bg-green-50 border border-green-200 px-2.5 sm:px-3.5 py-2.5">
            <div className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-[#16A34A] truncate">
              {viewMode === 'mixed' ? 'Total You Will Give' : 'You Will Give'}
            </div>
            <div className="text-[13px] sm:text-[17px] font-black font-mono tabular-nums mt-0.5 whitespace-nowrap text-[#16A34A]">
              {formatCurrency(activeSummary.totalDena, currency)}
            </div>
          </div>

          <div className={`rounded-xl border px-2.5 sm:px-3.5 py-2.5 ${netBalColor.boxClass}`}>
            <div className={`text-[10px] sm:text-[11px] font-black uppercase tracking-wider truncate ${netBalColor.textClass}`}>
              Net Balance
            </div>
            <div className={`text-[13px] sm:text-[17px] font-black font-mono tabular-nums mt-0.5 whitespace-nowrap ${netBalColor.textClass}`}>
              {formatCurrency(Math.abs(activeSummary.net), currency)}
            </div>
            <div className={`text-[9.5px] sm:text-[10px] font-black uppercase ${netBalColor.textClass}`}>
              {activeSummary.net > 0.005
                ? 'You Will Get'
                : activeSummary.net < -0.005
                  ? 'You Will Give'
                  : 'Settled'}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Search + Category Chips + Live Date Range Filters (hidden in Print / simplified in View Report) */}
      {!isReportView && (
        <div className="bg-white border-b border-slate-200 px-3 sm:px-5 py-2.5 shrink-0 print:hidden">
          <div className="max-w-6xl mx-auto space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search party name, bill no, detail, date..."
                  className="w-full pl-9 pr-7 py-2 text-[13px] rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-blue-600 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  { key: 'today', label: 'Today' },
                  { key: 'month', label: 'This Month' },
                  { key: 'all', label: 'All' }
                ] as const).map(preset => {
                  const active = quickDateFilter === preset.key;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => applyQuickDateFilter(preset.key)}
                      className={`px-3 py-1.5 rounded-lg text-[12px] font-black border cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-blue-50 hover:text-blue-700'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
                <div className="inline-flex items-center gap-1 bg-slate-50 border border-slate-300 rounded-xl px-2 py-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <DateInputDMY
                    value={startDate}
                    onChange={val => {
                      setStartDate(val);
                      setQuickDateFilter('all');
                    }}
                    placeholder="Start Date"
                    className="w-28 text-xs font-bold bg-transparent focus:outline-none"
                  />
                </div>
                <span className="text-xs font-bold text-slate-400">to</span>
                <div className="inline-flex items-center gap-1 bg-slate-50 border border-slate-300 rounded-xl px-2 py-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <DateInputDMY
                    value={endDate}
                    onChange={val => {
                      setEndDate(val);
                      setQuickDateFilter('all');
                    }}
                    placeholder="End Date"
                    className="w-28 text-xs font-bold bg-transparent focus:outline-none"
                  />
                </div>
                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={() => applyQuickDateFilter('all')}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 text-[11px] font-black cursor-pointer"
                  >
                    Clear Dates
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-xl bg-slate-100 p-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('single');
                    setSelectedMixedPartyKey(null);
                  }}
                  className={`px-3 py-1 rounded-lg text-[11.5px] font-black cursor-pointer transition whitespace-nowrap ${
                    viewMode === 'single'
                      ? 'bg-white text-blue-700 shadow-2xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Single View
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('mixed');
                    setSelectedMixedPartyKey(null);
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-[11.5px] font-black cursor-pointer transition whitespace-nowrap ${
                    viewMode === 'mixed'
                      ? 'bg-blue-700 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Mixed Companies</span>
                </button>
              </div>

              {viewMode === 'mixed' && !selectedMixedParty && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMixedFilterMultiOnly(false)}
                    className={`px-2.5 py-1 rounded-lg text-[11.5px] font-black border cursor-pointer whitespace-nowrap ${
                      !mixedFilterMultiOnly
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50'
                    }`}
                  >
                    All ({mixedGroupsAll.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMixedFilterMultiOnly(true)}
                    className={`px-2.5 py-1 rounded-lg text-[11.5px] font-black border cursor-pointer whitespace-nowrap ${
                      mixedFilterMultiOnly
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-indigo-50'
                    }`}
                  >
                    Multi-Company ({mixedMultiCount})
                  </button>
                </div>
              )}

              {viewMode === 'mixed' && selectedMixedParty && (
                <button
                  type="button"
                  onClick={() => setSelectedMixedPartyKey(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11.5px] font-black cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>All Mixed Parties</span>
                </button>
              )}
            </div>

            {viewMode === 'single' && ledgerScopeFilter !== 'advance' && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { key: 'all', label: 'All' },
                    { key: 'customers', label: 'Customers' },
                    { key: 'suppliers', label: 'Suppliers' },
                    { key: 'banks', label: 'Banks' },
                    ...(ledgerScopeFilter === 'all' ? ([{ key: 'advance', label: 'Advance' }] as const) : [])
                  ] as const
                ).map(chip => {
                  const active = categoryFilter === chip.key;
                  return (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => setCategoryFilter(chip.key)}
                      className={`px-3 py-1.5 rounded-lg text-[12px] font-black border transition cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-blue-700 text-white border-blue-700 shadow-2xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50 hover:text-blue-700'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            )}

            {viewMode === 'mixed' && (
              <div className="text-[11px] font-semibold text-slate-500">
                Read-only display across {accessibleMixedScopesLabel}. Data stays completely separate in each company.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. Mobile-First Stacked Entry List (NO horizontal scroll) */}
      <div
        onScroll={
          viewMode === 'mixed'
            ? selectedMixedParty
              ? lazyMixedRows.onScroll
              : lazyMixedGroups.onScroll
            : lazyTxRows.onScroll
        }
        className="erp-scroll-list flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-white"
      >
        <div className="max-w-4xl mx-auto w-full min-h-full sm:border-x sm:border-slate-100">
          {viewMode === 'mixed' && !selectedMixedParty ? (
            <>
              <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_102px_102px] sm:grid-cols-[minmax(0,1fr)_136px_136px] items-stretch bg-slate-50 border-b border-slate-200 text-[10px] sm:text-[11px] font-black uppercase tracking-wide">
                <div className="px-3 sm:px-4 py-2 text-slate-500 flex items-center">
                  PARTIES ({filteredMixedGroups.length})
                </div>
                <div className="px-1.5 sm:px-3 py-2 text-right bg-red-50/90 text-[#DC2626] flex items-center justify-end whitespace-nowrap">
                  YOU WILL GET
                </div>
                <div className="px-1.5 sm:px-3.5 py-2 text-right bg-green-50/90 text-[#16A34A] flex items-center justify-end whitespace-nowrap">
                  YOU WILL GIVE
                </div>
              </div>

              {filteredMixedGroups.length === 0 ? (
                <div className="px-4 py-16 text-center text-slate-400 text-sm">
                  No parties match the selected filters.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredMixedGroups.slice(0, lazyMixedGroups.visibleCount).map(group => {
                    const isMulti = group.scopes.length > 1 || group.records.length > 1;
                    return (
                      <div
                        key={group.key}
                        onClick={() => setSelectedMixedPartyKey(group.key)}
                        className="erp-list-row grid grid-cols-[minmax(0,1fr)_102px_102px] sm:grid-cols-[minmax(0,1fr)_136px_136px] items-stretch bg-white hover:bg-blue-50/40 active:bg-blue-50/70 cursor-pointer"
                      >
                        <div className="px-3 sm:px-4 py-2.5 min-w-0 flex flex-col justify-center gap-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[13px] sm:text-[15px] font-black text-slate-900 leading-snug break-words">
                              {group.displayName}
                            </span>
                            {isMulti && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-indigo-600 text-white text-[9.5px] font-black uppercase whitespace-nowrap">
                                {group.records.length} Companies
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 flex-wrap">
                            {group.records.map((rec, idx) => {
                              const badge = getScopeBadgeMeta(rec.scope);
                              const dirColor = getBalanceColor(rec.balance, rec.scope);
                              return (
                                <span
                                  key={`${rec.scope}_${rec.partyId}_${idx}`}
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] sm:text-[10px] font-bold ${badge.className}`}
                                >
                                  <span>{badge.label}:</span>
                                  <span className={`font-black tabular-nums ${dirColor.textClass}`}>
                                    {formatCurrency(Math.abs(rec.balance), currency)}
                                  </span>
                                </span>
                              );
                            })}
                          </div>
                        </div>

                        <div className="px-1.5 sm:px-3 py-2.5 bg-red-50/85 flex flex-col items-end justify-center text-right min-w-0">
                          {group.combinedBalance > 0.005 ? (
                            <>
                              <span className={`text-[9px] font-black uppercase ${REPORT_GAVE_TEXT}`}>You Will Get</span>
                              <span className={`font-extrabold tabular-nums text-[10.5px] sm:text-[13.5px] leading-tight whitespace-nowrap ${REPORT_GAVE_TEXT}`}>
                                {formatCurrency(group.combinedBalance, currency)}
                              </span>
                            </>
                          ) : null}
                        </div>

                        <div className="px-1.5 sm:px-3.5 py-2.5 bg-green-50/85 flex items-center justify-end gap-1 text-right min-w-0">
                          {group.combinedBalance < -0.005 ? (
                            <div className="flex flex-col items-end">
                              <span className={`text-[9px] font-black uppercase ${REPORT_GOT_TEXT}`}>You Will Give</span>
                              <span className={`font-extrabold tabular-nums text-[10.5px] sm:text-[13.5px] leading-tight whitespace-nowrap ${REPORT_GOT_TEXT}`}>
                                {formatCurrency(Math.abs(group.combinedBalance), currency)}
                              </span>
                            </div>
                          ) : group.combinedBalance === 0 ? (
                            <span className="text-[10px] font-bold text-slate-400">Settled</span>
                          ) : null}
                          <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0 hidden sm:block" />
                        </div>
                      </div>
                    );
                  })}
                  <LazyLoadFooter
                    visibleCount={lazyMixedGroups.visibleCount}
                    totalCount={filteredMixedGroups.length}
                    hasMore={lazyMixedGroups.hasMore}
                    onLoadMore={lazyMixedGroups.loadMore}
                    label="parties"
                  />
                </div>
              )}
            </>
          ) : (
            (() => {
              const displayRows = viewMode === 'mixed' && selectedMixedParty ? filteredSelectedMixedRows : filteredRows;
              const activeLazy = viewMode === 'mixed' && selectedMixedParty ? lazyMixedRows : lazyTxRows;

              return (
                <>
                  {viewMode === 'mixed' && selectedMixedParty && (
                    <div className="px-3 sm:px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-1.5">
                      <span className="text-[10.5px] font-black uppercase text-slate-500 mr-1">
                        Company Breakdown:
                      </span>
                      {selectedMixedParty.records.map((rec, idx) => {
                        const badge = getScopeBadgeMeta(rec.scope);
                        const recCol = getBalanceColor(rec.balance, rec.scope);
                        return (
                          <span
                            key={`${rec.scope}_${rec.partyId}_${idx}`}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold ${badge.className}`}
                          >
                            <span>{rec.companyLabel}:</span>
                            <span className={`font-black tabular-nums ${recCol.textClass}`}>
                              {formatCurrency(Math.abs(rec.balance), currency)} ({recCol.shortHint})
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Sticky Column Label Strip */}
                  <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_94px_94px] sm:grid-cols-[minmax(0,1fr)_132px_132px] items-stretch bg-slate-50 border-b border-slate-200 text-[10px] sm:text-[11px] font-black uppercase tracking-wide">
                    <div className="px-3 sm:px-4 py-2 text-slate-500 flex items-center">
                      ENTRIES ({displayRows.length})
                    </div>
                    <div className="px-1.5 sm:px-3 py-2 text-right bg-red-50/90 text-[#DC2626] flex items-center justify-end whitespace-nowrap">
                      YOU GAVE
                    </div>
                    <div className="px-1.5 sm:px-3.5 py-2 text-right bg-green-50/90 text-[#16A34A] flex items-center justify-end whitespace-nowrap">
                      YOU GOT
                    </div>
                  </div>

                  {displayRows.length === 0 ? (
                    <div className="px-4 py-16 text-center text-slate-400 text-sm">
                      No transactions match the selected filters.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {displayRows.slice(0, activeLazy.visibleCount).map(row => {
                        const disp = formatLedgerEntryDisplay({
                          isRealBill: row.isRealBill,
                          billNo: row.billNo,
                          detail: row.detail,
                          fallback: 'Entry'
                        });
                        const detailLine = disp.billNoLabel
                          ? [disp.billNoLabel, disp.detailText].filter(Boolean).join(' - ')
                          : disp.detailText;
                        const dateTimeLabel = formatAllTxDateTime(row.date, row.createdAt);
                        const scopeBadge = getScopeBadgeMeta(row.scope);

                        return (
                          <div
                            key={row.id}
                            onClick={() => {
                              if (onSelectEntry && !isReportView) {
                                onSelectEntry(row.navTarget);
                              }
                            }}
                            className={`erp-list-row grid grid-cols-[minmax(0,1fr)_94px_94px] sm:grid-cols-[minmax(0,1fr)_132px_132px] items-stretch bg-white ${
                              onSelectEntry && !isReportView ? 'hover:bg-blue-50/40 active:bg-blue-50/70 cursor-pointer' : ''
                            }`}
                          >
                            {/* Left: Date/Time + Company Badge, Party Name, Detail, Balance Pill */}
                            <div className="px-3 sm:px-4 py-2.5 min-w-0 flex flex-col justify-center gap-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 leading-tight truncate">
                                  {dateTimeLabel}
                                </span>
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-black uppercase leading-none whitespace-nowrap ${scopeBadge.className}`}
                                >
                                  {scopeBadge.label}
                                </span>
                              </div>
                              <div className="text-[13px] sm:text-[15px] font-black text-slate-900 leading-snug break-words">
                                {row.partyName}
                              </div>
                              <div className="pt-0.5">
                                {(() => {
                                  const runBal = row.combinedBalanceAfter;
                                  const runColor = getBalanceColor(runBal, activeBalanceScope);
                                  const runLabel = runBal > 0.005 ? 'You Will Get' : runBal < -0.005 ? 'You Will Give' : 'Settled';
                                  return (
                                    <span className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md font-bold text-[10px] sm:text-[11px] tabular-nums whitespace-nowrap ${runColor.badgeClass}`}>
                                      <span>Bal. {formatCurrency(Math.abs(runBal), currency)}</span>
                                      <span className="opacity-85">({runLabel})</span>
                                    </span>
                                  );
                                })()}
                              </div>
                              <div className="text-[10.5px] sm:text-[11.5px] text-slate-600 leading-snug break-words flex items-center gap-1 flex-wrap pt-0.5">
                                {disp.billNoLabel ? (
                                  <>
                                    <span className="font-bold text-slate-700">{disp.billNoLabel}</span>
                                    {disp.detailText && <span>- {disp.detailText}</span>}
                                  </>
                                ) : (
                                  <span>{detailLine}</span>
                                )}
                                {row.hasAttachments && <Paperclip className="w-3 h-3 text-blue-600 shrink-0" />}
                              </div>
                            </div>

                            {/* Middle: YOU GAVE (Red with light red box) — blank when empty */}
                            <div className="px-1.5 sm:px-3 py-2.5 bg-red-50/85 flex flex-col items-end justify-center text-right min-w-0">
                              {row.youGave > 0 ? (
                                <>
                                  <span className={`text-[9px] font-black uppercase ${REPORT_GAVE_TEXT}`}>You Gave</span>
                                  <span className={`font-extrabold tabular-nums text-[10.5px] sm:text-[13.5px] leading-tight whitespace-nowrap ${REPORT_GAVE_TEXT}`}>
                                    {formatCurrency(row.youGave, currency)}
                                  </span>
                                </>
                              ) : null}
                            </div>

                            {/* Right: YOU GOT (Green with light green box) — blank when empty */}
                            <div className="px-1.5 sm:px-3.5 py-2.5 bg-green-50/85 flex flex-col items-end justify-center text-right min-w-0">
                              {row.youGot > 0 ? (
                                <>
                                  <span className={`text-[9px] font-black uppercase ${REPORT_GOT_TEXT}`}>You Got</span>
                                  <span className={`font-extrabold tabular-nums text-[10.5px] sm:text-[13.5px] leading-tight whitespace-nowrap ${REPORT_GOT_TEXT}`}>
                                    {formatCurrency(row.youGot, currency)}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                      <LazyLoadFooter
                        visibleCount={activeLazy.visibleCount}
                        totalCount={displayRows.length}
                        hasMore={activeLazy.hasMore}
                        onLoadMore={activeLazy.loadMore}
                        label="entries"
                      />
                    </div>
                  )}
                </>
              );
            })()
          )}
        </div>
      </div>

      {/* 5. Pinned Bottom PDF & Share Buttons */}
      <div className="shrink-0 bg-white border-t border-slate-200 shadow-[0_-4px_12px_rgba(15,23,42,0.06)] print:hidden">
        <div className="max-w-4xl mx-auto px-3 sm:px-4 py-2.5">
          {/* Large Sticky PDF Button */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenPdf}
              className="flex-1 h-11 sm:h-12 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.99] text-white font-black text-[14px] sm:text-[15px] tracking-wide shadow-sm flex items-center justify-center gap-2 cursor-pointer transition"
            >
              <FileText className="w-5 h-5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={handleSharePdf}
              title="Share PDF"
              aria-label="Share PDF"
              className="h-11 sm:h-12 w-12 sm:w-auto sm:px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-black text-[13.5px] shadow-sm flex items-center justify-center gap-1.5 cursor-pointer transition shrink-0"
            >
              <Share2 className="w-4 h-4" />
              <span className="hidden sm:inline">Share</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
