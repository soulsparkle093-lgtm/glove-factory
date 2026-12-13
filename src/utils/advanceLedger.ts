import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { AdvanceEntry, AdvanceParty, CustomPartyCategory } from '../types/factory';
import { FactorySettings } from '../data/initialFactoryData';
import { formatDDMMYYYY, formatKhataDateTime, getExportSellerName } from './exportLedgerPdf';
import { openPdfInViewer } from './pdfViewerBus';
import { sanitizeLedgerText } from './ledgerBalanceColor';
import { toComparableString, toPlainDateYMD } from './factoryFormatters';

export const DEFAULT_ADVANCE_CATEGORIES: Array<{ key: string; name: string; colorDotClass: string }> = [
  { key: 'cutter', name: 'Cutter', colorDotClass: 'bg-orange-500' },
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

const hasExplicitOpeningEntry = (entries: AdvanceEntry[]): boolean =>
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
    return {
      entry,
      date: toPlainDateYMD(entry.date) || toPlainDateYMD(entry.createdAt) || '-',
      createdAt: toComparableString(entry.createdAt),
      refNo: String(entry.refNo || entry.billNo || entry.linkedBillNo || '-'),
      detail: sanitizeLedgerText(
        entry.detail || entry.note || (amt >= 0 ? 'Advance Given' : 'Advance Recovered'),
        amt >= 0 ? 'Advance Given' : 'Advance Recovered'
      ),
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
  return `${currency} ${Math.abs(num).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
};

export const formatJobHolderDateNoTime = (dateStr?: string, ts?: string): string => {
  const raw = (dateStr || '').trim() || (ts || '').slice(0, 10);
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let dt: Date | null = null;
  if (m) {
    dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  } else if (ts) {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) dt = parsed;
  }
  if (!dt || Number.isNaN(dt.getTime())) return '-';
  const weekday = dt.toLocaleDateString('en-US', { weekday: 'short' });
  const day = dt.getDate();
  const month = dt.toLocaleDateString('en-US', { month: 'short' });
  const year = String(dt.getFullYear()).slice(-2);
  return `${weekday}, ${day} ${month} ${year}`;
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

export const downloadAdvancePartyListPdf = (params: {
  tabLabel: string;
  categoryKey?: string;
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
  settings: FactorySettings;
}) => {
  const { tabLabel, categoryKey, rows, totalBalance, settings } = params;
  const isJobHolderReport =
    categoryKey === 'job_holder' ||
    (tabLabel || '').toLowerCase().includes('job holder');

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';
  const pageWidth = doc.internal.pageSize.getWidth();

  if (isJobHolderReport) {
    const jobRows = rows.map((r, idx) => {
      const { advanceGiven, advanceReceived, balance } = resolveJobHolderAdvanceAmounts(r);
      return {
        idx: idx + 1,
        name: r.party.name || '-',
        category: r.categoryLabel || 'JOB HOLDER ADV',
        date: formatJobHolderDateNoTime(r.lastActivityDate, r.lastActivityTs),
        advanceGiven,
        advanceReceived,
        balance
      };
    });
    const totalAdvanceGiven = jobRows.reduce((sum, r) => sum + r.advanceGiven, 0);
    const totalAdvanceReceived = jobRows.reduce((sum, r) => sum + r.advanceReceived, 0);
    const totalJobBalance = jobRows.reduce((sum, r) => sum + r.balance, 0);

    // Blue Header Banner
    doc.setFillColor(29, 78, 216);
    doc.rect(0, 0, pageWidth, 24, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text(sellerName, 14, 11);
    doc.setFontSize(10);
    doc.text(`${tabLabel || 'JOB HOLDER ADV'} — Advance Report`, 14, 18.5);
    doc.setFontSize(8.5);
    doc.text(
      new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      pageWidth - 14,
      18.5,
      { align: 'right' }
    );

    // 4 Summary Boxes
    const boxY = 29;
    const gap = 3;
    const boxW = (pageWidth - 28 - gap * 3) / 4;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(14, boxY, boxW, 17, 2, 2, 'FD');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text('TOTAL PARTIES', 16.5, boxY + 6);
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(String(jobRows.length), 16.5, boxY + 13.5);

    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(220, 38, 38);
    doc.roundedRect(14 + (boxW + gap), boxY, boxW, 17, 2, 2, 'FD');
    doc.setFontSize(7.2);
    doc.setTextColor(185, 28, 28);
    doc.text('ADVANCE GIVEN', 16.5 + (boxW + gap), boxY + 6);
    doc.setFontSize(10);
    doc.text(formatRs(totalAdvanceGiven, currency), 16.5 + (boxW + gap), boxY + 13.5);

    doc.setFillColor(240, 253, 244);
    doc.setDrawColor(22, 163, 74);
    doc.roundedRect(14 + (boxW + gap) * 2, boxY, boxW, 17, 2, 2, 'FD');
    doc.setFontSize(7.2);
    doc.setTextColor(21, 128, 61);
    doc.text('ADVANCE RECEIVED', 16.5 + (boxW + gap) * 2, boxY + 6);
    doc.setFontSize(10);
    doc.text(formatRs(totalAdvanceReceived, currency), 16.5 + (boxW + gap) * 2, boxY + 13.5);

    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(37, 99, 235);
    doc.roundedRect(14 + (boxW + gap) * 3, boxY, boxW, 17, 2, 2, 'FD');
    doc.setFontSize(7.2);
    doc.setTextColor(29, 78, 216);
    doc.text('TOTAL BALANCE', 16.5 + (boxW + gap) * 3, boxY + 6);
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(formatRs(totalJobBalance, currency), 16.5 + (boxW + gap) * 3, boxY + 13.5);

    const body =
      jobRows.length > 0
        ? jobRows.map(r => [
            r.idx,
            r.name,
            r.category,
            r.date,
            formatRs(r.advanceGiven, currency),
            formatRs(r.advanceReceived, currency),
            r.balance === 0
              ? `${currency} 0 (Settled)`
              : `${formatRs(r.balance, currency)} (${r.balance > 0 ? 'You Will Get' : 'You Will Give'})`
          ])
        : [['-', 'No job holder parties found', 'JOB HOLDER ADV', '-', formatRs(0, currency), formatRs(0, currency), `${currency} 0`]];

    autoTable(doc, {
      startY: 51,
      margin: { left: 14, right: 14, bottom: 18 },
      theme: 'grid',
      head: [['#', 'Party Name', 'Category', 'Date', 'Advance Given', 'Advance Received', 'Balance']],
      body,
      foot: [[
        '',
        'GRAND TOTAL',
        `${jobRows.length} Parties`,
        '',
        formatRs(totalAdvanceGiven, currency),
        formatRs(totalAdvanceReceived, currency),
        formatRs(totalJobBalance, currency)
      ]],
      styles: {
        fontSize: 8.2,
        cellPadding: 2.3,
        fillColor: [255, 255, 255],
        textColor: [15, 23, 42]
      },
      headStyles: {
        fillColor: [29, 78, 216],
        textColor: [255, 255, 255],
        fontStyle: 'bold'
      },
      footStyles: {
        fillColor: [239, 246, 255],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        fontSize: 8.5
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        2: { cellWidth: 26 },
        3: { cellWidth: 24 },
        4: { halign: 'right', cellWidth: 26, textColor: [220, 38, 38], fontStyle: 'bold' },
        5: { halign: 'right', cellWidth: 26, textColor: [22, 163, 74], fontStyle: 'bold' },
        6: { halign: 'right', fontStyle: 'bold', cellWidth: 32 }
      }
    });

    openPdfInViewer(doc, 'job-holder-adv-report.pdf', {
      title: `${tabLabel || 'JOB HOLDER ADV'} — Advance Report`
    });
    return;
  }

  const totalGivenSum = rows.reduce((sum, r) => sum + (Number(r.totalGiven) || 0), 0);
  const totalRecoveredSum = rows.reduce((sum, r) => sum + (Number(r.totalRecovered) || 0), 0);
  const totalWillGet = rows.reduce((sum, r) => sum + ((Number(r.balance) || 0) > 0 ? Number(r.balance) : 0), 0);
  const totalWillGive = rows.reduce((sum, r) => sum + ((Number(r.balance) || 0) < 0 ? Math.abs(Number(r.balance)) : 0), 0);

  // Top Header Box
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(0, 0, 0);
  doc.rect(14, 12, pageWidth - 28, 16, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(0, 0, 0);
  doc.text(sellerName, 18, 22);
  doc.setFontSize(10);
  doc.text(`ADVANCE LEDGER - ${tabLabel}`, pageWidth - 18, 22, { align: 'right' });

  // Prominent Top Totals Summary Box (Large Bold Total Receivable Right at Top)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(0, 0, 0);
  doc.rect(14, 31, pageWidth - 28, 24, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  doc.text(
    `Total Advance Balance Remaining (${tabLabel}): ${formatRs(totalBalance, currency)}`,
    18,
    39
  );

  doc.setFontSize(10.5);
  doc.text(
    `Total Advance Receivable: ${formatRs(totalWillGet, currency)}${totalWillGive > 0 ? `   |   Advance Payable: ${formatRs(totalWillGive, currency)}` : ''}`,
    18,
    46
  );

  doc.setFontSize(9);
  doc.text(
    `Total Advance Parties: ${rows.length}   |   Total Given: ${formatRs(totalGivenSum, currency)}   |   Total Recovered: ${formatRs(totalRecoveredSum, currency)}`,
    18,
    52
  );

  const tableBody =
    rows.length > 0
      ? rows.map((r, idx) => [
          idx + 1,
          r.party.name || '-',
          r.categoryLabel || 'Other',
          formatKhataDateTime(r.lastActivityDate, r.lastActivityTs),
          formatRs(r.totalGiven, currency),
          formatRs(r.totalRecovered, currency),
          formatRs(r.balance, currency)
        ])
      : [['-', 'No advance parties found', '-', '-', '-', '-', formatRs(0, currency)]];

  autoTable(doc, {
    startY: 59,
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    head: [['#', 'Party Name', 'Category', 'Last Activity', 'Advance Given', 'Recovered / Cut', 'Balance']],
    body: tableBody,
    foot: [[
      '',
      'GRAND TOTAL',
      '',
      `${rows.length} Parties`,
      formatRs(totalGivenSum, currency),
      formatRs(totalRecoveredSum, currency),
      formatRs(totalBalance, currency)
    ]],
    styles: {
      fontSize: 8,
      cellPadding: 2.5,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      fontStyle: 'bold'
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      fontStyle: 'bold'
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      fontStyle: 'bold',
      fontSize: 8.5
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      2: { cellWidth: 28 },
      3: { cellWidth: 34 },
      4: { halign: 'right', cellWidth: 26 },
      5: { halign: 'right', cellWidth: 26 },
      6: { halign: 'right', fontStyle: 'bold', cellWidth: 26 }
    }
  });

  const slug = (tabLabel || 'all').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  openPdfInViewer(doc, `advance-ledger-parties-${slug}.pdf`, {
    title: `Advance Ledger - ${tabLabel}`
  });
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
  doc.setDrawColor(0, 0, 0);
  doc.rect(14, 12, pageWidth - 28, 16, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(0, 0, 0);
  doc.text(sellerName, 18, 22);
  doc.setFontSize(9.5);
  doc.text('ADVANCE PARTY LEDGER STATEMENT', pageWidth - 18, 22, { align: 'right' });

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(0, 0, 0);
  doc.rect(14, 31, pageWidth - 28, 20, 'FD');

  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text(`${party.name} (${categoryLabel})`, 18, 38);

  const statusText = stats.balance > 0 ? 'You will get' : stats.balance < 0 ? 'You will give' : 'Settled';
  doc.setFontSize(11);
  doc.text(`Balance: ${formatRs(stats.balance, currency)} (${statusText})`, pageWidth - 18, 38, { align: 'right' });

  doc.setFontSize(8.5);
  doc.text(
    `Phone: ${party.phone || '-'}   |   Total Advance Given: ${formatRs(stats.totalGiven, currency)}   |   Recovered / Cut: ${formatRs(stats.totalRecovered, currency)}`,
    18,
    46
  );

  // Chronological oldest->newest for clean statement printing
  const chronological = [...rows].reverse();
  const tableBody =
    chronological.length > 0
      ? chronological.map(r => [
          formatKhataDateTime(r.date, r.createdAt) !== '-'
            ? formatKhataDateTime(r.date, r.createdAt)
            : formatDDMMYYYY(r.date),
          r.refNo || '-',
          sanitizeLedgerText(r.detail, 'Entry'),
          r.givenDebit > 0 ? formatRs(r.givenDebit, currency) : '-',
          r.recoveredCredit > 0 ? formatRs(r.recoveredCredit, currency) : '-',
          formatRs(r.balance, currency)
        ])
      : [['-', '-', 'No entries recorded yet', '-', '-', formatRs(stats.balance, currency)]];

  autoTable(doc, {
    startY: 55,
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    head: [['Date & Time', 'Bill No.', 'Detail', 'You Gave', 'You Got', 'Balance']],
    body: tableBody,
    foot: [[
      '',
      '',
      'GRAND TOTAL',
      formatRs(stats.totalGiven, currency),
      formatRs(stats.totalRecovered, currency),
      formatRs(stats.balance, currency)
    ]],
    styles: {
      fontSize: 8,
      cellPadding: 2.5,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      fontStyle: 'bold'
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      fontStyle: 'bold'
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      fontStyle: 'bold',
      fontSize: 8.5
    },
    columnStyles: {
      0: { cellWidth: 34 },
      1: { cellWidth: 22 },
      3: { halign: 'right', cellWidth: 25 },
      4: { halign: 'right', cellWidth: 25 },
      5: { halign: 'right', fontStyle: 'bold', cellWidth: 28 }
    }
  });

  const slug = (party.name || 'party').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  openPdfInViewer(doc, `advance-ledger-${slug}-${party.id.slice(-4)}.pdf`, {
    title: `Advance Ledger - ${party.name}`
  });
};
