import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { AdvanceEntry, AdvanceParty, CustomPartyCategory } from '../types/factory';
import { FactorySettings } from '../data/initialFactoryData';
import { formatDDMMYYYY, getExportSellerName } from './exportLedgerPdf';
import { openPdfInViewer, sharePdfDocument } from './pdfViewerBus';
import {
  formatLedgerEntryDisplay,
  getHighAimsDirectionSpec,
  getLedgerRowBalanceRgb,
  sanitizeLedgerText,
  SETTLED_RGB,
  stripHashes,
  YOU_GAVE_RGB,
  YOU_GOT_RGB
} from './ledgerBalanceColor';
import { toComparableString, toPlainDateYMD } from './factoryFormatters';

export const DEFAULT_ADVANCE_CATEGORIES: Array<{ key: string; name: string; colorDotClass: string }> = [
  { key: 'cutter', name: 'Cutter', colorDotClass: 'bg-blue-500' },
  { key: 'maker', name: 'Maker', colorDotClass: 'bg-purple-500' },
  { key: 'job_holder', name: 'Job Holder Advance', colorDotClass: 'bg-teal-500' },
  { key: 'leather_supplier', name: 'Leather Suppliers', colorDotClass: 'bg-amber-600' },
  { key: 'packing', name: 'Packing', colorDotClass: 'bg-indigo-500' },
  { key: 'other', name: 'Other', colorDotClass: 'bg-slate-500' }
];

export const normalizeAdvanceCategoryKey = (raw?: string): string => {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean) return 'other';
  if (clean === 'cutter' || clean === 'cutters' || clean === 'cutting_man' || clean === 'cutter_maker' || clean === 'cutter advance') {
    return 'cutter';
  }
  if (clean === 'maker' || clean === 'makers' || clean === 'stitcher' || clean === 'maker advance') {
    return 'maker';
  }
  if (
    clean === 'job_holder' ||
    clean === 'job_holder_adv' ||
    clean === 'job holder' ||
    clean === 'job holder adv' ||
    clean === 'job holder advance' ||
    clean === 'jobholder' ||
    clean === 'staff' ||
    clean === 'factory_staff'
  ) {
    return 'job_holder';
  }
  if (clean === 'leather_supplier' || clean === 'leather_suppliers' || clean === 'leather supplier' || clean === 'leather suppliers' || clean === 'supplier') {
    return 'leather_supplier';
  }
  if (clean === 'packing' || clean === 'packers') {
    return 'packing';
  }
  if (clean === 'other') return 'other';
  if (clean === '__all_only__') return '__all_only__';
  return clean;
};

export const getAdvanceCategoryLabel = (
  category?: string,
  customCategories: CustomPartyCategory[] = [],
  ledgerCategoryMeta?: Record<string, { name?: string; color?: string; deleted?: boolean }>
): string => {
  const key = normalizeAdvanceCategoryKey(category);
  if (key === '__all_only__') return 'Other';
  const builtin = DEFAULT_ADVANCE_CATEGORIES.find(c => c.key === key);
  if (builtin) {
    const meta = ledgerCategoryMeta?.[`advance_${builtin.key}`];
    if (meta?.deleted) return 'Other';
    return meta?.name?.trim() || builtin.name;
  }
  const custom = customCategories.find(
    c => c.id === category || c.id.toLowerCase() === key || c.name.trim().toLowerCase() === key
  );
  if (custom) return custom.name;
  return (category || 'Other').trim() || 'Other';
};

const parseAdvNum = (val: unknown): number => {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '').replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
};

export const hasExplicitOpeningEntry = (entries: AdvanceEntry[]): boolean =>
  entries.some(
    e =>
      (e.refNo || '').trim().toUpperCase() === 'OPENING' ||
      (e.detail || '').trim().toLowerCase().startsWith('opening advance')
  );

/**
 * SINGLE SOURCE OF TRUTH FOR ADVANCE BALANCE:
 * Computes SUM(amount) from 'advance_entries' ONLY (plus legacy party.openingBalance when no OPENING entry exists).
 * Zero deduplication (NO Set / DISTINCT). Every valid entry counts, including confirmed duplicates.
 * Positive amount = Advance Given (or positive correction) -> You will get from party.
 * Negative amount = Advance Recovered / Cut (or negative correction) -> Reduces remaining advance.
 */
export const getAdvanceBalance = (
  partyId: string,
  advanceEntries: AdvanceEntry[],
  fallbackOpeningBalance = 0
): number => {
  if (!partyId) return 0;
  let sum = 0;
  const partyEntries: AdvanceEntry[] = [];
  for (let i = 0; i < advanceEntries.length; i++) {
    const entry = advanceEntries[i];
    if (entry.partyId === partyId) {
      partyEntries.push(entry);
      sum += parseAdvNum(entry.amount);
    }
  }
  const openingFallback = Math.max(0, parseAdvNum(fallbackOpeningBalance));
  if (openingFallback > 0 && !hasExplicitOpeningEntry(partyEntries)) {
    sum += openingFallback;
  }
  return Number(sum.toFixed(2));
};

export interface AdvancePartyStats {
  totalGiven: number;
  totalRecovered: number;
  balance: number;
  entryCount: number;
  lastActivityDate: string;
  lastActivityTs: string;
}

export const getAdvanceStatsForParty = (
  partyId: string,
  advanceEntries: AdvanceEntry[],
  fallbackCreatedAt = '',
  fallbackOpeningBalance = 0
): AdvancePartyStats => {
  let totalGiven = 0;
  let totalRecovered = 0;
  let balance = 0;
  let entryCount = 0;
  let lastActivityDate = fallbackCreatedAt ? fallbackCreatedAt.slice(0, 10) : '';
  let lastActivityTs = fallbackCreatedAt || '';
  const partyEntries: AdvanceEntry[] = [];

  for (let i = 0; i < advanceEntries.length; i++) {
    const entry = advanceEntries[i];
    if (entry.partyId !== partyId) continue;
    partyEntries.push(entry);
    const amt = parseAdvNum(entry.amount);
    entryCount += 1;
    balance += amt;
    if (amt > 0) {
      totalGiven += amt;
    } else if (amt < 0) {
      totalRecovered += Math.abs(amt);
    }
    const ts = entry.createdAt || entry.date || '';
    if (!lastActivityTs || ts > lastActivityTs) {
      lastActivityTs = ts;
      lastActivityDate = entry.date || ts.slice(0, 10);
    }
  }

  const openingFallback = Math.max(0, parseAdvNum(fallbackOpeningBalance));
  if (openingFallback > 0 && !hasExplicitOpeningEntry(partyEntries)) {
    totalGiven += openingFallback;
    balance += openingFallback;
  }

  return {
    totalGiven: Number(totalGiven.toFixed(2)),
    totalRecovered: Number(totalRecovered.toFixed(2)),
    balance: Number(balance.toFixed(2)),
    entryCount,
    lastActivityDate,
    lastActivityTs
  };
};

export interface CutterAdvanceSummary {
  party: AdvanceParty | null;
  totalAdvance: number;
  used: number;
  balance: number;
}

const normEntityName = (raw?: string) => (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
const stripEntitySuffix = (raw: string) =>
  raw
    .replace(/\b(ledger|khata|cutting master|cutter|maker|stitcher|staff|worker)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

const sumAdvancePartiesSummary = (
  matchedParties: AdvanceParty[],
  advanceEntries: AdvanceEntry[]
): CutterAdvanceSummary => {
  if (matchedParties.length === 0) {
    return { party: null, totalAdvance: 0, used: 0, balance: 0 };
  }
  let totalAdvance = 0;
  let used = 0;
  let balance = 0;
  for (const p of matchedParties) {
    const stats = getAdvanceStatsForParty(p.id, advanceEntries, p.createdAt, p.openingBalance);
    totalAdvance += stats.totalGiven;
    used += stats.totalRecovered;
    balance += stats.balance;
  }
  return {
    party: matchedParties[0],
    totalAdvance: Number(totalAdvance.toFixed(2)),
    used: Number(used.toFixed(2)),
    balance: Number(balance.toFixed(2))
  };
};

/**
 * Finds Advance Ledger parties linked to or matching a Cutter.
 * Priority 1: Explicit permanent link (`linkedTargetType === 'cutter' && linkedTargetId === cutter.id`).
 * Priority 2: Unlinked Cutter-category party with matching name.
 */
export const findAdvancePartiesForCutter = (
  cutter: { id?: string; name?: string; khataName?: string } | null | undefined,
  advanceParties: AdvanceParty[]
): AdvanceParty[] => {
  if (!cutter || !Array.isArray(advanceParties) || advanceParties.length === 0) return [];

  if (cutter.id) {
    const explicitlyLinked = advanceParties.filter(
      p => p.linkedTargetType === 'cutter' && p.linkedTargetId === cutter.id
    );
    if (explicitlyLinked.length > 0) return explicitlyLinked;
  }

  const cutterOnly = advanceParties.filter(
    p =>
      normalizeAdvanceCategoryKey(p.category) === 'cutter' &&
      (!p.linkedTargetId || (cutter.id && p.linkedTargetId === cutter.id))
  );
  if (cutterOnly.length === 0) return [];

  const cName = normEntityName(cutter.name);
  const cKhata = normEntityName(cutter.khataName);
  const cNameBase = stripEntitySuffix(cName);
  const cKhataBase = stripEntitySuffix(cKhata);

  const exact = cutterOnly.filter(p => {
    const pName = normEntityName(p.name);
    return (cName && pName === cName) || (cKhata && pName === cKhata);
  });
  if (exact.length > 0) return exact;

  return cutterOnly.filter(p => {
    const pBase = stripEntitySuffix(normEntityName(p.name));
    if (!pBase) return false;
    return (cNameBase && pBase === cNameBase) || (cKhataBase && pBase === cKhataBase);
  });
};

export const getCutterAdvanceSummary = (
  cutter: { id?: string; name?: string; khataName?: string } | null | undefined,
  advanceParties: AdvanceParty[],
  advanceEntries: AdvanceEntry[]
): CutterAdvanceSummary => {
  return sumAdvancePartiesSummary(findAdvancePartiesForCutter(cutter, advanceParties), advanceEntries);
};

/**
 * Finds Advance Ledger parties linked to or matching a Maker / Stitcher.
 * Priority 1: Explicit permanent link (`linkedTargetType === 'maker' && linkedTargetId === stitcher.id`).
 * Priority 2: Unlinked Maker-category party with matching name.
 */
export const findAdvancePartiesForMaker = (
  stitcher: { id?: string; name?: string } | null | undefined,
  advanceParties: AdvanceParty[]
): AdvanceParty[] => {
  if (!stitcher || !Array.isArray(advanceParties) || advanceParties.length === 0) return [];

  if (stitcher.id) {
    const explicitlyLinked = advanceParties.filter(
      p => p.linkedTargetType === 'maker' && p.linkedTargetId === stitcher.id
    );
    if (explicitlyLinked.length > 0) return explicitlyLinked;
  }

  const makerOnly = advanceParties.filter(
    p =>
      normalizeAdvanceCategoryKey(p.category) === 'maker' &&
      (!p.linkedTargetId || (stitcher.id && p.linkedTargetId === stitcher.id))
  );
  if (makerOnly.length === 0) return [];

  const sName = normEntityName(stitcher.name);
  const sBase = stripEntitySuffix(sName);
  const exact = makerOnly.filter(p => normEntityName(p.name) === sName);
  if (exact.length > 0) return exact;

  return makerOnly.filter(p => {
    const pBase = stripEntitySuffix(normEntityName(p.name));
    return Boolean(pBase && sBase && pBase === sBase);
  });
};

export const getMakerAdvanceSummary = (
  stitcher: { id?: string; name?: string } | null | undefined,
  advanceParties: AdvanceParty[],
  advanceEntries: AdvanceEntry[]
): CutterAdvanceSummary => {
  return sumAdvancePartiesSummary(findAdvancePartiesForMaker(stitcher, advanceParties), advanceEntries);
};

/**
 * Finds Advance Ledger parties linked to or matching a Factory Staff member (Job Holder Advance).
 * Priority 1: Explicit permanent link (`linkedTargetType === 'staff' && linkedTargetId === staffMember.id`).
 * Priority 2: Unlinked Job Holder Advance party with matching name.
 */
export const findAdvancePartiesForStaff = (
  staffMember: { id?: string; name?: string } | null | undefined,
  advanceParties: AdvanceParty[]
): AdvanceParty[] => {
  if (!staffMember || !Array.isArray(advanceParties) || advanceParties.length === 0) return [];

  if (staffMember.id) {
    const explicitlyLinked = advanceParties.filter(
      p => p.linkedTargetType === 'staff' && p.linkedTargetId === staffMember.id
    );
    if (explicitlyLinked.length > 0) return explicitlyLinked;
  }

  const jobHolderOnly = advanceParties.filter(
    p =>
      normalizeAdvanceCategoryKey(p.category) === 'job_holder' &&
      (!p.linkedTargetId || (staffMember.id && p.linkedTargetId === staffMember.id))
  );
  if (jobHolderOnly.length === 0) return [];

  const stName = normEntityName(staffMember.name);
  const stBase = stripEntitySuffix(stName);
  const exact = jobHolderOnly.filter(p => normEntityName(p.name) === stName);
  if (exact.length > 0) return exact;

  return jobHolderOnly.filter(p => {
    const pBase = stripEntitySuffix(normEntityName(p.name));
    return Boolean(pBase && stBase && pBase === stBase);
  });
};

export const getStaffAdvanceSummary = (
  staffMember: { id?: string; name?: string } | null | undefined,
  advanceParties: AdvanceParty[],
  advanceEntries: AdvanceEntry[]
): CutterAdvanceSummary => {
  return sumAdvancePartiesSummary(findAdvancePartiesForStaff(staffMember, advanceParties), advanceEntries);
};

export const findAutoMatchTargetForAdvanceParty = (
  party: AdvanceParty,
  cutters: Array<{ id: string; name: string; khataName?: string }>,
  stitchers: Array<{ id: string; name: string; stitcherType?: string }>,
  staffList: Array<{ id: string; name: string }>
): {
  targetType: 'cutter' | 'maker' | 'staff';
  targetId: string;
  targetName: string;
  moduleLabel: string;
} | null => {
  if (party.linkedTargetId && party.linkedTargetType) return null;
  const cat = normalizeAdvanceCategoryKey(party.category);
  const pNorm = normEntityName(party.name);
  const pBase = stripEntitySuffix(pNorm);
  if (!pNorm) return null;

  if (cat === 'cutter') {
    const match =
      cutters.find(c => normEntityName(c.name) === pNorm || normEntityName(c.khataName) === pNorm) ||
      cutters.find(c => stripEntitySuffix(normEntityName(c.name)) === pBase && pBase.length > 0);
    if (match) {
      return {
        targetType: 'cutter',
        targetId: match.id,
        targetName: match.name,
        moduleLabel: 'Cutting Management'
      };
    }
  } else if (cat === 'maker') {
    const match =
      stitchers.find(s => normEntityName(s.name) === pNorm) ||
      stitchers.find(s => stripEntitySuffix(normEntityName(s.name)) === pBase && pBase.length > 0);
    if (match) {
      return {
        targetType: 'maker',
        targetId: match.id,
        targetName: match.name,
        moduleLabel: 'Stitching Management'
      };
    }
  } else if (cat === 'job_holder') {
    const match =
      staffList.find(st => normEntityName(st.name) === pNorm) ||
      staffList.find(st => stripEntitySuffix(normEntityName(st.name)) === pBase && pBase.length > 0);
    if (match) {
      return {
        targetType: 'staff',
        targetId: match.id,
        targetName: match.name,
        moduleLabel: 'Factory Staff'
      };
    }
  }
  return null;
};

/**
 * Checks if an entry with the same partyId, same absolute amount, and same date
 * (or created within the last 24 hours) already exists in advance_entries.
 */
export const findPossibleDuplicateAdvance = (
  partyId: string,
  absAmount: number,
  dateStr: string,
  advanceEntries: AdvanceEntry[],
  typeFilter?: 'advance_given' | 'advance_recovered'
): AdvanceEntry | undefined => {
  if (!partyId || absAmount <= 0) return undefined;
  const nowMs = Date.now();
  const twentyFourHoursMs = 24 * 60 * 60 * 1000;
  const targetDate = (dateStr || '').slice(0, 10);

  return advanceEntries.find(entry => {
    if (entry.partyId !== partyId) return false;
    if (typeFilter && entry.type !== typeFilter) return false;
    const entryAbs = Math.abs(Number(entry.amount) || 0);
    if (Math.abs(entryAbs - absAmount) >= 0.01) return false;
    const entryDate = (entry.date || '').slice(0, 10);
    if (targetDate && entryDate === targetDate) return true;
    const createdMs = entry.createdAt ? new Date(entry.createdAt).getTime() : 0;
    if (createdMs && nowMs - createdMs >= 0 && nowMs - createdMs <= twentyFourHoursMs) {
      return true;
    }
    return false;
  });
};

export const formatComputerLabel = (): string => {
  if (typeof window === 'undefined') return 'Server';
  const host = window.location?.hostname || 'localhost';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let os = 'Desktop';
  if (/Windows/i.test(ua)) os = 'Windows PC';
  else if (/Mac OS/i.test(ua)) os = 'Mac';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad/i.test(ua)) os = 'iOS';
  else if (/Linux/i.test(ua)) os = 'Linux PC';

  let browser = 'Browser';
  if (/Edg/i.test(ua)) browser = 'Edge';
  else if (/Chrome/i.test(ua)) browser = 'Chrome';
  else if (/Firefox/i.test(ua)) browser = 'Firefox';
  else if (/Safari/i.test(ua)) browser = 'Safari';

  return `${os} (${browser} · ${host})`;
};

export const buildAdvancePartyKhataRows = (
  partyId: string,
  advanceEntries: AdvanceEntry[],
  fallbackOpeningBalance = 0,
  fallbackCreatedAt = '',
  fallbackNote = ''
): Array<{
  entry: AdvanceEntry;
  date: string;
  createdAt: string;
  refNo: string;
  detail: string;
  isRealBill: boolean;
  givenDebit: number;
  recoveredCredit: number;
  balance: number;
}> => {
  const rawPartyEntries = advanceEntries.filter(e => e.partyId === partyId);
  const openingFallback = Math.max(0, parseAdvNum(fallbackOpeningBalance));
  const syntheticOpening: AdvanceEntry[] =
    openingFallback > 0 && !hasExplicitOpeningEntry(rawPartyEntries)
      ? [
          {
            id: `__opening_${partyId}`,
            partyId,
            partyName: '',
            type: 'advance_given',
            amount: openingFallback,
            date: toPlainDateYMD(fallbackCreatedAt) || '',
            refNo: 'OPENING',
            detail: fallbackNote?.trim() || 'Opening Advance Balance',
            createdAt: fallbackCreatedAt || ''
          }
        ]
      : [];

  const partyEntries = [...syntheticOpening, ...rawPartyEntries].sort((a, b) => {
    const aIsSyn = a.id.startsWith('__opening_') ? '0' : '1';
    const bIsSyn = b.id.startsWith('__opening_') ? '0' : '1';
    if (aIsSyn !== bIsSyn) return aIsSyn.localeCompare(bIsSyn);
    const aDate = toPlainDateYMD(a.date) || '';
    const bDate = toPlainDateYMD(b.date) || '';
    const aCreated = toComparableString(a.createdAt);
    const bCreated = toComparableString(b.createdAt);
    const da = `${aDate}__${aCreated}__${a.id}`;
    const db = `${bDate}__${bCreated}__${b.id}`;
    return da.localeCompare(db);
  });

  let running = 0;
  const rows = partyEntries.map(entry => {
    const amt = parseAdvNum(entry.amount);
    running = Number((running + amt).toFixed(2));
    const givenDebit = amt > 0 ? amt : 0;
    const recoveredCredit = amt < 0 ? Math.abs(amt) : 0;
    const isRealBill =
      !entry.id.startsWith('__opening_') &&
      entry.entryKind !== 'random_entry' &&
      Boolean(entry.refNo || entry.billNo || entry.linkedBillNo || (entry.items && entry.items.length > 0));
    return {
      entry,
      date: toPlainDateYMD(entry.date) || toPlainDateYMD(entry.createdAt) || '-',
      createdAt: toComparableString(entry.createdAt),
      refNo: String(entry.refNo || entry.billNo || entry.linkedBillNo || '-'),
      detail: sanitizeLedgerText(
        entry.detail || entry.note || (amt >= 0 ? 'Advance Given' : 'Advance Recovered'),
        amt >= 0 ? 'Advance Given' : 'Advance Recovered'
      ),
      isRealBill,
      givenDebit,
      recoveredCredit,
      balance: running
    };
  });

  // Newest at TOP (matching Local & Export Ledger Party View)
  return rows.reverse();
};

const formatRs = (amount: number, currency = 'Rs.'): string => {
  const num = Number(amount) || 0;
  return `${currency} ${Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

const formatRsSigned = (amount: number, currency = 'Rs.'): string => {
  const num = Number(amount) || 0;
  if (Math.abs(num) < 0.005) return `${currency} 0`;
  return num < 0
    ? `- ${currency} ${Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
    : `${currency} ${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

export const formatJobHolderDateNoTime = (dateStr?: string, ts?: string): string => {
  const clean = toPlainDateYMD(dateStr) || toPlainDateYMD(ts);
  if (!clean) return '-';
  return formatDDMMYYYY(clean);
};

export const resolveJobHolderAdvanceAmounts = (row: {
  party: AdvanceParty;
  totalGiven: number;
  totalRecovered?: number;
  balance: number;
}): { advanceGiven: number; advanceReceived: number; advanceDiya: number; balance: number } => {
  const given = Number(row.totalGiven) || 0;
  const received = Number(row.totalRecovered) || 0;
  const opening = Math.max(0, Number(row.party.openingBalance) || 0);
  const advanceGiven = given > 0 ? given : opening;
  const rawBalance = Number.isFinite(Number(row.balance))
    ? Number(row.balance)
    : advanceGiven - received;
  const cleanBalance = Math.abs(rawBalance) < 0.005 ? 0 : rawBalance;
  return {
    advanceGiven: Number(advanceGiven.toFixed(2)),
    advanceReceived: Number(received.toFixed(2)),
    advanceDiya: Number(advanceGiven.toFixed(2)),
    balance: Number(cleanBalance.toFixed(2))
  };
};

const buildAdvancePartyListPdfDoc = (params: {
  tabLabel: string;
  categoryKey: string;
  rows: Array<{
    party: AdvanceParty;
    categoryLabel: string;
    totalGiven: number;
    totalRecovered: number;
    balance: number;
    lastActivityDate: string;
    lastActivityTs: string;
  }>;
  totalBalance: number;
  includeZeroBalance?: boolean;
  filterMode?: 'without_zero' | 'with_zero' | 'only_get' | 'only_give';
  settings: FactorySettings;
}): { doc: jsPDF; fileName: string; title: string } => {
  const { tabLabel, rows, includeZeroBalance = false, filterMode, settings } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';
  const pageWidth = doc.internal.pageSize.getWidth();

  const effectiveFilter = filterMode || (includeZeroBalance ? 'with_zero' : 'without_zero');
  const filteredRows =
    effectiveFilter === 'with_zero'
      ? rows
      : effectiveFilter === 'only_get'
        ? rows.filter(r => (Number(r.balance) || 0) > 0.005)
        : effectiveFilter === 'only_give'
          ? rows.filter(r => (Number(r.balance) || 0) < -0.005)
          : rows.filter(r => Math.abs(Number(r.balance) || 0) >= 0.005);

  const totalWillGet = filteredRows.reduce((sum, r) => sum + ((Number(r.balance) || 0) > 0 ? Number(r.balance) : 0), 0);
  const totalWillGive = filteredRows.reduce((sum, r) => sum + ((Number(r.balance) || 0) < 0 ? Math.abs(Number(r.balance)) : 0), 0);
  const cleanNet = totalWillGet - totalWillGive;
  const netDir = Math.abs(cleanNet) < 0.005 ? 'Settled' : cleanNet > 0 ? 'You Will Get' : 'You Will Give';
  const headerSuffix =
    effectiveFilter === 'only_get'
      ? ' (YOU WILL GET)'
      : effectiveFilter === 'only_give'
        ? ' (YOU WILL GIVE)'
        : '';

  // Clean Receipt Top Header Box
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.rect(10, 10, pageWidth - 20, 17, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(0, 0, 0);
  doc.text(sellerName, 14, 20.5);
  doc.setFontSize(10.5);
  doc.setTextColor(
    ...(effectiveFilter === 'only_get'
      ? YOU_GAVE_RGB
      : effectiveFilter === 'only_give'
        ? YOU_GOT_RGB
        : ([30, 64, 175] as [number, number, number]))
  );
  doc.text(`ADVANCE LEDGER — ${tabLabel}${headerSuffix}`, pageWidth - 14, 20.5, { align: 'right' });

  if (effectiveFilter === 'only_get') {
    doc.setFontSize(10.5);
    doc.setTextColor(...YOU_GAVE_RGB);
    doc.text(`TOTAL YOU WILL GET: ${formatRs(totalWillGet, currency)}`, 10, 34);
    doc.setFontSize(8.5);
    doc.setTextColor(...YOU_GAVE_RGB);
    doc.text(
      `Date: ${formatDDMMYYYY(new Date().toISOString())}  |  Parties: ${filteredRows.length} (Only You Will Get)`,
      10,
      39.5
    );
  } else if (effectiveFilter === 'only_give') {
    doc.setFontSize(10.5);
    doc.setTextColor(...YOU_GOT_RGB);
    doc.text(`TOTAL YOU WILL GIVE: ${formatRs(totalWillGive, currency)}`, 10, 34);
    doc.setFontSize(8.5);
    doc.setTextColor(...YOU_GOT_RGB);
    doc.text(
      `Date: ${formatDDMMYYYY(new Date().toISOString())}  |  Parties: ${filteredRows.length} (Only You Will Give)`,
      10,
      39.5
    );
  } else {
    doc.setFontSize(9.5);
    let sx = 10;
    const giveText = `Total You Will Give: ${formatRs(totalWillGive, currency)}`;
    doc.setTextColor(...YOU_GOT_RGB);
    doc.text(giveText, sx, 34);
    sx += doc.getTextWidth(giveText);
    doc.setTextColor(71, 85, 105);
    doc.text('   |   ', sx, 34);
    sx += doc.getTextWidth('   |   ');
    const getText = `Total You Will Get: ${formatRs(totalWillGet, currency)}`;
    doc.setTextColor(...YOU_GAVE_RGB);
    doc.text(getText, sx, 34);
    sx += doc.getTextWidth(getText);
    doc.setTextColor(71, 85, 105);
    doc.text('   |   ', sx, 34);
    sx += doc.getTextWidth('   |   ');
    const netRgb =
      Math.abs(cleanNet) < 0.005 ? SETTLED_RGB : cleanNet > 0 ? YOU_GAVE_RGB : YOU_GOT_RGB;
    doc.setTextColor(...netRgb);
    doc.text(`Net: ${formatRs(cleanNet, currency)} (${netDir})`, sx, 34);
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `Date: ${formatDDMMYYYY(new Date().toISOString())}  |  Parties: ${filteredRows.length} (${effectiveFilter === 'with_zero' ? 'Includes Zero Balance' : 'Zero Balance Excluded'})`,
      10,
      39.5
    );
  }

  // Strict 5-Column Receipt Table with Remaining-Only Balances
  const tableBody =
    filteredRows.length > 0
      ? filteredRows.map(r => {
          const rawBal = Number(r.balance) || 0;
          const bal = Math.abs(rawBal) < 0.005 ? 0 : rawBal;
          const remGet = bal > 0 ? bal : 0;
          const remGive = bal < 0 ? Math.abs(bal) : 0;
          const status = bal > 0 ? 'You Will Get' : bal < 0 ? 'You Will Give' : 'Settled';
          return [
            r.party.name || '-',
            r.categoryLabel || 'Advance',
            formatRs(remGet, currency),
            formatRs(remGive, currency),
            bal === 0 ? `${currency} 0 (Settled)` : `${formatRs(bal, currency)} (${status})`
          ];
        })
      : [['No advance parties found', '-', `${currency} 0`, `${currency} 0`, `${currency} 0 (Settled)`]];

  autoTable(doc, {
    startY: 43.5,
    margin: { left: 10, right: 10, bottom: 14 },
    theme: 'grid',
    head: [['Party Name', 'Category', 'You Will Get', 'You Will Give', 'Total Balance']],
    body: tableBody,
    foot: [[
      'GRAND TOTAL',
      `${filteredRows.length} Parties`,
      formatRs(totalWillGet, currency),
      formatRs(totalWillGive, currency),
      `${formatRs(cleanNet, currency)} (${netDir})`
    ]],
    styles: {
      fontSize: 9.5,
      cellPadding: 2.5,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [71, 85, 105],
      fontStyle: 'bold'
    },
    headStyles: {
      fillColor:
        effectiveFilter === 'only_get'
          ? [254, 242, 242]
          : effectiveFilter === 'only_give'
            ? [240, 253, 244]
            : [241, 245, 249],
      textColor:
        effectiveFilter === 'only_get'
          ? YOU_GAVE_RGB
          : effectiveFilter === 'only_give'
            ? YOU_GOT_RGB
            : [15, 23, 42],
      lineColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 9.5
    },
    footStyles: {
      fillColor:
        effectiveFilter === 'only_get'
          ? [254, 242, 242]
          : effectiveFilter === 'only_give'
            ? [240, 253, 244]
            : [239, 246, 255],
      textColor:
        effectiveFilter === 'only_get'
          ? YOU_GAVE_RGB
          : effectiveFilter === 'only_give'
            ? YOU_GOT_RGB
            : [15, 23, 42],
      lineColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 9.5
    },
    columnStyles: {
      1: { cellWidth: 28 },
      2: { halign: 'right', cellWidth: 32, textColor: [220, 38, 38] },
      3: { halign: 'right', cellWidth: 32, textColor: [22, 163, 74] },
      4: { halign: 'right', fontStyle: 'bold', cellWidth: 46 }
    },
    didParseCell: data => {
      if (data.section === 'head') {
        if (data.column.index === 2) {
          data.cell.styles.textColor = YOU_GAVE_RGB;
          data.cell.styles.fillColor = [254, 242, 242];
        }
        if (data.column.index === 3) {
          data.cell.styles.textColor = YOU_GOT_RGB;
          data.cell.styles.fillColor = [240, 253, 244];
        }
      }
      if (data.section === 'body') {
        if (data.column.index === 2) {
          data.cell.styles.fillColor = [254, 242, 242];
          data.cell.styles.textColor = YOU_GAVE_RGB;
        }
        if (data.column.index === 3) {
          data.cell.styles.fillColor = [240, 253, 244];
          data.cell.styles.textColor = YOU_GOT_RGB;
        }
        if (data.column.index === 4) {
          const r = filteredRows[data.row.index];
          if (r) {
            const b = Math.abs(Number(r.balance) || 0) < 0.005 ? 0 : Number(r.balance) || 0;
            data.cell.styles.textColor = b > 0 ? [220, 38, 38] : b < 0 ? [22, 163, 74] : SETTLED_RGB;
            data.cell.styles.fillColor = b > 0 ? [254, 242, 242] : b < 0 ? [240, 253, 244] : [248, 250, 252];
          }
        }
      }
      if (data.section === 'foot') {
        if (data.column.index === 2) {
          data.cell.styles.textColor = YOU_GAVE_RGB;
          data.cell.styles.fillColor = [254, 242, 242];
        }
        if (data.column.index === 3) {
          data.cell.styles.textColor = YOU_GOT_RGB;
          data.cell.styles.fillColor = [240, 253, 244];
        }
        if (data.column.index === 4) {
          data.cell.styles.textColor =
            Math.abs(cleanNet) < 0.005 ? SETTLED_RGB : cleanNet > 0 ? [220, 38, 38] : [22, 163, 74];
          data.cell.styles.fillColor =
            Math.abs(cleanNet) < 0.005 ? [248, 250, 252] : cleanNet > 0 ? [254, 242, 242] : [240, 253, 244];
        }
      }
    }
  });

  const slug = (tabLabel || 'all').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const modeSlug =
    effectiveFilter === 'only_get'
      ? '-you-will-get'
      : effectiveFilter === 'only_give'
        ? '-you-will-give'
        : '';
  return {
    doc,
    fileName: `advance-ledger-parties-${slug}${modeSlug}.pdf`,
    title: `Advance Ledger - ${tabLabel}${headerSuffix}`
  };
};

export const downloadAdvancePartyListPdf = (params: {
  tabLabel: string;
  categoryKey: string;
  rows: Array<{
    party: AdvanceParty;
    categoryLabel: string;
    totalGiven: number;
    totalRecovered: number;
    balance: number;
    lastActivityDate: string;
    lastActivityTs: string;
  }>;
  totalBalance: number;
  includeZeroBalance?: boolean;
  filterMode?: 'without_zero' | 'with_zero' | 'only_get' | 'only_give';
  settings: FactorySettings;
}) => {
  const { doc, fileName, title } = buildAdvancePartyListPdfDoc(params);
  openPdfInViewer(doc, fileName, { title });
};

export const shareAdvancePartyListPdf = async (params: {
  tabLabel: string;
  categoryKey: string;
  rows: Array<{
    party: AdvanceParty;
    categoryLabel: string;
    totalGiven: number;
    totalRecovered: number;
    balance: number;
    lastActivityDate: string;
    lastActivityTs: string;
  }>;
  totalBalance: number;
  includeZeroBalance?: boolean;
  filterMode?: 'without_zero' | 'with_zero' | 'only_get' | 'only_give';
  settings: FactorySettings;
}) => {
  const { doc, fileName, title } = buildAdvancePartyListPdfDoc(params);
  return sharePdfDocument(doc, fileName, title);
};

export const downloadAdvancePartyKhataPdf = (params: {
  party: AdvanceParty;
  categoryLabel: string;
  stats: AdvancePartyStats;
  rows: ReturnType<typeof buildAdvancePartyKhataRows>;
  settings: FactorySettings;
}) => {
  const { party, categoryLabel, stats, rows, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.rect(10, 10, pageWidth - 20, 17, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(0, 0, 0);
  doc.text(sellerName, 14, 20.5);
  doc.setFontSize(10.5);
  doc.setTextColor(30, 64, 175);
  doc.text('ADVANCE LEDGER', pageWidth - 14, 20.5, { align: 'right' });

  doc.setFontSize(11.5);
  doc.setTextColor(0, 0, 0);
  doc.text(`Party: ${party.name} (${categoryLabel})`, 10, 34);

  const cleanBal = Math.abs(stats.balance) < 0.005 ? 0 : stats.balance;
  const statusText = cleanBal > 0 ? 'You Will Get' : cleanBal < 0 ? 'You Will Give' : 'Settled';
  doc.setFontSize(10.5);
  const headerBalRgb = cleanBal === 0 ? SETTLED_RGB : cleanBal > 0 ? YOU_GAVE_RGB : YOU_GOT_RGB;
  doc.setTextColor(...headerBalRgb);
  doc.text(`Total Balance: ${formatRs(cleanBal, currency)} (${statusText})`, pageWidth - 10, 34, { align: 'right' });

  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Date: ${formatDDMMYYYY(new Date().toISOString())}   |   Phone: ${party.phone || '-'}   |   Entries: ${rows.length}`,
    10,
    39.5
  );

  // Chronological oldest->newest for clean statement printing
  const chronological = [...rows].reverse();
  const tableBody =
    chronological.length > 0
      ? chronological.map(r => {
          const disp = formatLedgerEntryDisplay({
            isRealBill: Boolean(r.isRealBill),
            billNo: r.refNo,
            detail: r.detail,
            fallback: 'Entry'
          });
          const detailText = disp.billNoLabel
            ? [disp.billNoLabel, disp.detailText].filter(Boolean).join(' - ')
            : disp.detailText;
          const rBal = Math.abs(r.balance) < 0.005 ? 0 : r.balance;
          return [
            r.date && r.date !== '-' ? formatDDMMYYYY(r.date) : 'Opening',
            detailText,
            r.givenDebit > 0 ? formatRs(r.givenDebit, currency) : '-',
            r.recoveredCredit > 0 ? formatRs(r.recoveredCredit, currency) : '-',
            rBal === 0 ? `${currency} 0` : `${formatRs(rBal, currency)} ${rBal > 0 ? 'Get' : 'Give'}`
          ];
        })
      : [['-', 'No entries recorded yet', '-', '-', `${currency} 0`]];

  autoTable(doc, {
    startY: 43.5,
    margin: { left: 10, right: 10, bottom: 14 },
    theme: 'grid',
    head: [['Date', 'Detail', 'You Gave', 'You Got', 'Balance']],
    body: tableBody,
    foot: [[
      'GRAND TOTAL',
      `${chronological.length} Entries`,
      formatRs(stats.totalGiven, currency),
      formatRs(stats.totalRecovered, currency),
      `${formatRs(cleanBal, currency)} (${statusText})`
    ]],
    styles: {
      fontSize: 9.5,
      cellPadding: 2.5,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [71, 85, 105],
      fontStyle: 'bold'
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      lineColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 9.5
    },
    footStyles: {
      fillColor: [239, 246, 255],
      textColor: [15, 23, 42],
      lineColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 9.5
    },
    columnStyles: {
      0: { cellWidth: 25 },
      2: { halign: 'right', cellWidth: 31, textColor: [220, 38, 38] },
      3: { halign: 'right', cellWidth: 31, textColor: [22, 163, 74] },
      4: { halign: 'right', cellWidth: 38, fontStyle: 'bold' }
    },
    didParseCell: data => {
      if (data.section === 'head') {
        if (data.column.index === 2) {
          data.cell.styles.textColor = YOU_GAVE_RGB;
          data.cell.styles.fillColor = [254, 242, 242];
        }
        if (data.column.index === 3) {
          data.cell.styles.textColor = YOU_GOT_RGB;
          data.cell.styles.fillColor = [240, 253, 244];
        }
      }
      if (data.section === 'body') {
        const rowItem = chronological[data.row.index];
        if (data.column.index === 1 && rowItem?.isRealBill) {
          data.cell.styles.textColor = [6, 95, 70];
        }
        if (data.column.index === 2) {
          data.cell.styles.fillColor = [254, 242, 242];
        }
        if (data.column.index === 3) {
          data.cell.styles.fillColor = [240, 253, 244];
        }
        if (data.column.index === 4 && rowItem) {
          data.cell.styles.textColor = getLedgerRowBalanceRgb({
            gave: rowItem.givenDebit,
            got: rowItem.recoveredCredit,
            balance: rowItem.balance
          });
          const rb = Math.abs(rowItem.balance) < 0.005 ? 0 : rowItem.balance;
          data.cell.styles.fillColor = rb > 0 ? [254, 242, 242] : rb < 0 ? [240, 253, 244] : [248, 250, 252];
        }
      }
      if (data.section === 'foot') {
        if (data.column.index === 2) {
          data.cell.styles.textColor = YOU_GAVE_RGB;
          data.cell.styles.fillColor = [254, 242, 242];
        }
        if (data.column.index === 3) {
          data.cell.styles.textColor = YOU_GOT_RGB;
          data.cell.styles.fillColor = [240, 253, 244];
        }
        if (data.column.index === 4) {
          data.cell.styles.textColor =
            cleanBal === 0 ? SETTLED_RGB : cleanBal > 0 ? [220, 38, 38] : [22, 163, 74];
          data.cell.styles.fillColor =
            cleanBal === 0 ? [248, 250, 252] : cleanBal > 0 ? [254, 242, 242] : [240, 253, 244];
        }
      }
    }
  });

  const slug = (party.name || 'party').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  openPdfInViewer(doc, `advance-ledger-${slug}-${party.id.slice(-4)}.pdf`, {
    title: `ADVANCE LEDGER — ${party.name}`
  });
};

export const downloadAdvanceBillsListPdf = (params: {
  entries: AdvanceEntry[];
  partyBalanceById: Map<string, number>;
  settings: FactorySettings;
  titleLabel?: string;
}) => {
  const { entries, partyBalanceById, settings, titleLabel = 'ADVANCE BILLS LIST' } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.rect(10, 10, pageWidth - 20, 17, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(0, 0, 0);
  doc.text(sellerName, 14, 20.5);
  doc.setFontSize(10.5);
  doc.setTextColor(30, 64, 175);
  doc.text(`ADVANCE LEDGER — ${titleLabel}`, pageWidth - 14, 20.5, { align: 'right' });

  const totalGiven = entries.reduce((s, e) => s + (Number(e.amount) > 0 ? Number(e.amount) : 0), 0);
  const totalRecovered = entries.reduce((s, e) => s + (Number(e.amount) < 0 ? Math.abs(Number(e.amount)) : 0), 0);

  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(
    `Entries: ${entries.length}   |   Total Advance Given: ${formatRs(totalGiven, currency)}   |   Recovered: ${formatRs(totalRecovered, currency)}`,
    10,
    34
  );
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Date: ${formatDDMMYYYY(new Date().toISOString())}`,
    10,
    39.5
  );

  autoTable(doc, {
    startY: 43.5,
    margin: { left: 10, right: 10, bottom: 14 },
    theme: 'grid',
    head: [['Bill / Ref', 'Date', 'Party Name', 'Detail', 'Amount', 'Status']],
    body:
      entries.length > 0
        ? entries.map(e => {
            const amt = Number(e.amount) || 0;
            const pBal = partyBalanceById.get(e.partyId) ?? 0;
            const status =
              amt < 0
                ? 'PAID / RECOVERED'
                : Math.abs(pBal) < 0.005
                  ? 'PAID'
                  : 'UNPAID';
            return [
              stripHashes(e.refNo || e.billNo || e.linkedBillNo) || '-',
              formatJobHolderDateNoTime(e.date, e.createdAt),
              e.partyName || '-',
              sanitizeLedgerText(e.detail || e.note || '-', 'Advance'),
              formatRs(Math.abs(amt), currency),
              status
            ];
          })
        : [['-', '-', 'No bills/entries found', '-', `${currency} 0`, '-']],
    foot: [[
      'GRAND TOTAL',
      `${entries.length} Bills`,
      'Advance Given / Recovered',
      `Given: ${formatRs(totalGiven, currency)}`,
      `Rec: ${formatRs(totalRecovered, currency)}`,
      `Net: ${formatRs(totalGiven - totalRecovered, currency)}`
    ]],
    styles: {
      fontSize: 9,
      cellPadding: 2.3,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [71, 85, 105],
      fontStyle: 'bold'
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      lineColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 9
    },
    footStyles: {
      fillColor: [239, 246, 255],
      textColor: [15, 23, 42],
      lineColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 9
    },
    columnStyles: {
      0: { cellWidth: 22 },
      1: { cellWidth: 26 },
      4: { halign: 'right', cellWidth: 30 },
      5: { halign: 'center', cellWidth: 28 }
    },
    didParseCell: data => {
      if (data.section === 'body' && data.column.index === 4) {
        const rowEntry = entries[data.row.index];
        if (rowEntry) {
          const amt = Number(rowEntry.amount) || 0;
          data.cell.styles.textColor = amt >= 0 ? [220, 38, 38] : [22, 163, 74];
        }
      }
      if (data.section === 'foot') {
        if (data.column.index === 3) data.cell.styles.textColor = [220, 38, 38];
        if (data.column.index === 4) data.cell.styles.textColor = [22, 163, 74];
        if (data.column.index === 5) {
          const net = totalGiven - totalRecovered;
          data.cell.styles.textColor = Math.abs(net) < 0.005 ? [100, 116, 139] : net > 0 ? [220, 38, 38] : [22, 163, 74];
        }
      }
    }
  });

  openPdfInViewer(doc, 'advance-bills-list.pdf', {
    title: 'ADVANCE LEDGER — Bills & Entries List'
  });
};

export const buildAdvanceSingleBillPdfDoc = (params: {
  entry: AdvanceEntry;
  party?: AdvanceParty | null;
  partyBalance?: number;
  settings: FactorySettings;
}): { doc: jsPDF; fileName: string; title: string } => {
  const { entry, party, partyBalance = 0, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';
  const pageWidth = doc.internal.pageSize.getWidth();
  const sellerAddress = [settings.address, settings.city].filter(Boolean).join(', ');

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.rect(10, 10, pageWidth - 20, 22, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(0, 0, 0);
  doc.text(sellerName, 14, 18.5);
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    [settings.phone || '', sellerAddress].filter(Boolean).join('  |  ') || 'ADVANCE LEDGER RECEIPT',
    14,
    24.5
  );
  doc.setFontSize(10.5);
  doc.setTextColor(30, 64, 175);
  doc.text('ADVANCE BILL', pageWidth - 14, 18.5, { align: 'right' });

  const refLabel = stripHashes(entry.refNo || entry.billNo || entry.linkedBillNo || entry.id.slice(-4).toUpperCase());
  const amt = Number(entry.amount) || 0;
  const absAmt = Math.abs(amt);
  const isPaid = amt < 0 || Math.abs(partyBalance) < 0.005;
  const statusText = amt < 0 ? 'PAID / RECOVERED' : isPaid ? 'PAID' : 'UNPAID';
  const partyName = entry.partyName || party?.name || 'Advance Party';
  const advDirection = getHighAimsDirectionSpec(amt >= 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(0, 0, 0);
  doc.text('BILL TO', 10, 39);
  doc.setFontSize(9.5);
  doc.setTextColor(...advDirection.rgb);
  doc.text(advDirection.label, pageWidth / 2, 39, { align: 'center' });
  doc.setFontSize(9.5);
  doc.setTextColor(0, 0, 0);
  doc.text(`BILL NO. ${refLabel}`, pageWidth - 10, 39, { align: 'right' });

  doc.setFontSize(10.5);
  doc.setTextColor(0, 0, 0);
  doc.text(partyName, 10, 44.5);
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Date: ${formatJobHolderDateNoTime(entry.date, entry.createdAt)}   |   Status: ${statusText}`, pageWidth - 10, 44.5, { align: 'right' });

  const extraPartyLine = [party?.phone ? `Phone: ${party.phone}` : '', party?.address ? `Address: ${party.address}` : '']
    .filter(Boolean)
    .join('   |   ');
  if (extraPartyLine) {
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(extraPartyLine, 10, 50);
  }

  const hasItems = Array.isArray(entry.items) && entry.items.length > 0;
  const hasAttachments = Array.isArray(entry.attachments) && entry.attachments.length > 0;
  const detailText = sanitizeLedgerText(entry.detail || entry.note || '', '');
  const itemRows = hasItems
    ? (entry.items || []).map((it, idx) => {
        const isMinus = it.rowType === 'minus';
        const label = it.size && it.size.toLowerCase() !== 'standard' ? `${it.article} (${it.size})` : it.article;
        return [
          String(idx + 1),
          isMinus ? `[- MINUS] ${label}` : label,
          (Number(it.qty) || 0).toLocaleString(),
          formatRs(Number(it.rate) || 0, currency),
          `${isMinus ? '- ' : ''}${formatRs(Number(it.amount) || 0, currency)}`
        ];
      })
    : hasAttachments && Math.abs(amt) < 0.005
      ? []
      : [['1', detailText || 'Advance Entry', '1', formatRs(absAmt, currency), formatRsSigned(amt, currency)]];

  const totalPairsDisplay = hasItems
    ? (entry.items || []).reduce((s, it) => s + (it.rowType === 'minus' ? -(Number(it.qty) || 0) : Number(it.qty) || 0), 0)
    : 1;

  let y = extraPartyLine ? 55 : 50;
  if (itemRows.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: 10, right: 10, bottom: 16 },
      theme: 'grid',
      head: [['#', 'ITEM / DETAIL', 'QTY', 'RATE', 'AMOUNT']],
      body: itemRows,
      foot: [['', 'NET BILL TOTAL', totalPairsDisplay.toLocaleString(), '-', formatRsSigned(amt, currency)]],
      styles: {
        fontSize: 10,
        cellPadding: 3,
        fillColor: [255, 255, 255],
        textColor: [0, 0, 0],
        lineColor: [71, 85, 105],
        fontStyle: 'bold'
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        lineColor: [30, 41, 59],
        fontStyle: 'bold'
      },
      footStyles: {
        fillColor: [239, 246, 255],
        textColor: [15, 23, 42],
        lineColor: [30, 41, 59],
        fontStyle: 'bold'
      },
      columnStyles: {
        0: { cellWidth: 12, halign: 'center' },
        2: { cellWidth: 22, halign: 'right' },
        3: { cellWidth: 34, halign: 'right' },
        4: { cellWidth: 38, halign: 'right' }
      },
      didParseCell: data => {
        if (data.section === 'body' && data.column.index === 4) {
          if (hasItems) {
            const item = (entry.items || [])[data.row.index];
            data.cell.styles.textColor = item?.rowType === 'minus' ? [220, 38, 38] : amt >= 0 ? [220, 38, 38] : [22, 163, 74];
          } else {
            data.cell.styles.textColor = amt >= 0 ? [220, 38, 38] : [22, 163, 74];
          }
        }
        if (data.section === 'foot' && data.column.index === 4) {
          data.cell.styles.textColor = amt >= 0 ? [220, 38, 38] : [22, 163, 74];
        }
      }
    });
    const last = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    y = (typeof last?.finalY === 'number' ? last.finalY : y + 30) + 6;
  } else if (hasAttachments) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Attached Files: ${entry.attachments!.length} document/photo attached.`, 10, y + 2);
    y += 10;
  }

  if (Array.isArray(entry.adjustments) && entry.adjustments.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: 10, right: 10, bottom: 16 },
      theme: 'grid',
      head: [['#', 'Category', 'Description', '+ / -', 'Amount']],
      body: entry.adjustments.map((adj, idx) => [
        String(idx + 1),
        adj.category,
        adj.description || '-',
        adj.sign === 'minus' ? 'MINUS (-)' : 'PLUS (+)',
        `${adj.sign === 'minus' ? '-' : '+'} ${formatRs(Math.abs(Number(adj.amount) || 0), currency)}`
      ]),
      styles: { fontSize: 9, cellPadding: 2.5, fontStyle: 'bold', lineColor: [71, 85, 105] },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42] },
      columnStyles: {
        0: { cellWidth: 12, halign: 'center' },
        4: { halign: 'right', cellWidth: 36 }
      }
    });
    const lastAdj = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    y = (typeof lastAdj?.finalY === 'number' ? lastAdj.finalY : y + 25) + 6;
  }

  // Requirement 10: Compact Bill Summary (hide zero lines, always show Total Amount & FINAL BALANCE)
  const totalPlusVal = Number(entry.totalPlusAmount) || 0;
  const totalMinusVal = Number(entry.totalMinusAmount) || 0;
  const advDeducted = Array.isArray(entry.advanceRows)
    ? entry.advanceRows.reduce((s, r) => s + (Number(r.amount) || 0), 0)
    : 0;
  const preBal = Number(entry.preBalanceSnapshot) || 0;
  const finalBalance = entry.finalTotalAmount !== undefined ? Number(entry.finalTotalAmount) || 0 : amt + preBal - advDeducted;
  const sumX = pageWidth - 88;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);

  if (Math.abs(totalPlusVal) >= 0.005) {
    doc.setTextColor(22, 163, 74);
    doc.text('Total Plus Amount:', sumX, y);
    doc.text(formatRs(totalPlusVal, currency), pageWidth - 10, y, { align: 'right' });
    y += 5.5;
  }
  if (Math.abs(totalMinusVal) >= 0.005) {
    doc.setTextColor(220, 38, 38);
    doc.text('Total Minus Amount:', sumX, y);
    doc.text(`- ${formatRs(totalMinusVal, currency)}`, pageWidth - 10, y, { align: 'right' });
    y += 5.5;
  }
  if (Math.abs(advDeducted) >= 0.005) {
    doc.setTextColor(190, 18, 60);
    doc.text('Advance (Deducted):', sumX, y);
    doc.text(`- ${formatRs(advDeducted, currency)}`, pageWidth - 10, y, { align: 'right' });
    y += 5.5;
  }
  if (Math.abs(preBal) >= 0.005) {
    doc.setTextColor(0, 0, 0);
    doc.text('Previous Balance:', sumX, y);
    doc.text(formatRsSigned(preBal, currency), pageWidth - 10, y, { align: 'right' });
    y += 5.5;
  }

  doc.setDrawColor(148, 163, 184);
  doc.line(sumX, y - 1.5, pageWidth - 10, y - 1.5);
  y += 2.5;
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('Total Amount:', sumX, y);
  doc.text(formatRsSigned(amt, currency), pageWidth - 10, y, { align: 'right' });
  y += 6;

  doc.setDrawColor(0, 0, 0);
  doc.line(sumX, y - 1.5, pageWidth - 10, y - 1.5);
  y += 3;
  doc.setFontSize(11);
  if (Math.abs(finalBalance) < 0.005) {
    doc.setTextColor(100, 116, 139);
  } else if (finalBalance > 0) {
    doc.setTextColor(220, 38, 38);
  } else {
    doc.setTextColor(22, 163, 74);
  }
  doc.text('FINAL BALANCE:', sumX, y);
  doc.text(formatRsSigned(finalBalance, currency), pageWidth - 10, y, { align: 'right' });

  return {
    doc,
    fileName: `advance-bill-${refLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`,
    title: `Advance Bill No. ${refLabel} — ${partyName}`
  };
};

export const downloadAdvanceSingleBillPdf = (params: {
  entry: AdvanceEntry;
  party?: AdvanceParty | null;
  partyBalance?: number;
  settings: FactorySettings;
}) => {
  const { doc, fileName, title } = buildAdvanceSingleBillPdfDoc(params);
  openPdfInViewer(doc, fileName, { title });
};

export const shareAdvanceSingleBillPdf = async (params: {
  entry: AdvanceEntry;
  party?: AdvanceParty | null;
  partyBalance?: number;
  settings: FactorySettings;
}) => {
  const { doc, fileName, title } = buildAdvanceSingleBillPdfDoc(params);
  return sharePdfDocument(doc, fileName, title);
};

