import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { AdvanceEntry, AdvanceParty, CustomPartyCategory } from '../types/factory';
import { FactorySettings } from '../data/initialFactoryData';
import { formatDDMMYYYY, formatKhataDateTime, getExportSellerName } from './exportLedgerPdf';
import { openPdfInViewer } from './pdfViewerBus';

export const DEFAULT_ADVANCE_CATEGORIES: Array<{ key: string; name: string; colorDotClass: string }> = [
  { key: 'cutter', name: 'Cutter', colorDotClass: 'bg-orange-500' },
  { key: 'maker', name: 'Maker', colorDotClass: 'bg-purple-500' },
  { key: 'leather_supplier', name: 'Leather Suppliers', colorDotClass: 'bg-amber-600' },
  { key: 'packing', name: 'Packing', colorDotClass: 'bg-indigo-500' },
  { key: 'other', name: 'Other', colorDotClass: 'bg-slate-500' }
];

export const normalizeAdvanceCategoryKey = (raw?: string): string => {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean) return 'other';
  if (clean === 'cutter' || clean === 'cutters' || clean === 'cutting_man' || clean === 'cutter_maker') {
    return 'cutter';
  }
  if (clean === 'maker' || clean === 'makers' || clean === 'stitcher') {
    return 'maker';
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

/**
 * SINGLE SOURCE OF TRUTH FOR ADVANCE BALANCE:
 * Computes SUM(amount) from 'advance_entries' ONLY.
 * Zero deduplication (NO Set / DISTINCT). Every valid entry counts, including confirmed duplicates.
 * Positive amount = Advance Given (or positive correction) -> You will get from party.
 * Negative amount = Advance Recovered / Cut (or negative correction) -> Reduces remaining advance.
 */
export const getAdvanceBalance = (partyId: string, advanceEntries: AdvanceEntry[]): number => {
  if (!partyId) return 0;
  let sum = 0;
  for (let i = 0; i < advanceEntries.length; i++) {
    const entry = advanceEntries[i];
    if (entry.partyId === partyId) {
      sum += Number(entry.amount) || 0;
    }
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
  fallbackCreatedAt = ''
): AdvancePartyStats => {
  let totalGiven = 0;
  let totalRecovered = 0;
  let balance = 0;
  let entryCount = 0;
  let lastActivityDate = fallbackCreatedAt ? fallbackCreatedAt.slice(0, 10) : '';
  let lastActivityTs = fallbackCreatedAt || '';

  for (let i = 0; i < advanceEntries.length; i++) {
    const entry = advanceEntries[i];
    if (entry.partyId !== partyId) continue;
    const amt = Number(entry.amount) || 0;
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

/**
 * Strictly filters Advance Ledger parties to the "Cutter" category ONLY
 * so stitching/maker/material advances are never mixed into Cutter Ledger.
 */
export const findAdvancePartiesForCutter = (
  cutter: { name?: string; khataName?: string } | null | undefined,
  advanceParties: AdvanceParty[]
): AdvanceParty[] => {
  if (!cutter || !Array.isArray(advanceParties) || advanceParties.length === 0) return [];
  const cutterOnly = advanceParties.filter(p => normalizeAdvanceCategoryKey(p.category) === 'cutter');
  if (cutterOnly.length === 0) return [];

  const norm = (raw?: string) => (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const stripSuffix = (raw: string) =>
    raw
      .replace(/\b(ledger|khata|cutting master|cutter)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

  const cName = norm(cutter.name);
  const cKhata = norm(cutter.khataName);
  const cNameBase = stripSuffix(cName);
  const cKhataBase = stripSuffix(cKhata);

  const exact = cutterOnly.filter(p => {
    const pName = norm(p.name);
    return (cName && pName === cName) || (cKhata && pName === cKhata);
  });
  if (exact.length > 0) return exact;

  return cutterOnly.filter(p => {
    const pBase = stripSuffix(norm(p.name));
    if (!pBase) return false;
    return (cNameBase && pBase === cNameBase) || (cKhataBase && pBase === cKhataBase);
  });
};

export const getCutterAdvanceSummary = (
  cutter: { name?: string; khataName?: string } | null | undefined,
  advanceParties: AdvanceParty[],
  advanceEntries: AdvanceEntry[]
): CutterAdvanceSummary => {
  const matchedParties = findAdvancePartiesForCutter(cutter, advanceParties);
  if (matchedParties.length === 0) {
    return { party: null, totalAdvance: 0, used: 0, balance: 0 };
  }
  let totalAdvance = 0;
  let used = 0;
  let balance = 0;
  for (const p of matchedParties) {
    const stats = getAdvanceStatsForParty(p.id, advanceEntries, p.createdAt);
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
  advanceEntries: AdvanceEntry[]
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
  const partyEntries = advanceEntries
    .filter(e => e.partyId === partyId)
    .slice()
    .sort((a, b) => {
      const da = `${a.date || ''}__${a.createdAt || ''}__${a.id}`;
      const db = `${b.date || ''}__${b.createdAt || ''}__${b.id}`;
      return da.localeCompare(db);
    });

  let running = 0;
  const rows = partyEntries.map(entry => {
    const amt = Number(entry.amount) || 0;
    running = Number((running + amt).toFixed(2));
    const givenDebit = amt > 0 ? amt : 0;
    const recoveredCredit = amt < 0 ? Math.abs(amt) : 0;
    return {
      entry,
      date: entry.date,
      createdAt: entry.createdAt,
      refNo: entry.refNo || entry.billNo || entry.linkedBillNo || '-',
      detail: entry.detail || entry.note || (amt >= 0 ? 'Advance Given' : 'Advance Recovered'),
      givenDebit,
      recoveredCredit,
      balance: running
    };
  });

  // Newest at TOP (matching Local Ledger Party Khata)
  return rows.reverse();
};

const formatRs = (amount: number, currency = 'Rs.'): string => {
  const num = Number(amount) || 0;
  return `${currency} ${Math.abs(num).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
};

export const downloadAdvancePartyListPdf = (params: {
  tabLabel: string;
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
  const { tabLabel, rows, totalBalance, settings } = params;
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
  doc.text(sellerName, 18, 21);
  doc.setFontSize(9);
  doc.text(`ADVANCE LEDGER — ${tabLabel}`, pageWidth - 18, 21, { align: 'right' });

  doc.setFontSize(10);
  doc.text(
    `Total Advance Balance Remaining (${tabLabel}): ${formatRs(totalBalance, currency)} (${totalBalance > 0 ? 'Advance Wapas Lena Hai' : 'Cleared'})`,
    14,
    36
  );
  doc.setFontSize(8.5);
  doc.text(`Generated: ${new Date().toLocaleString()}  |  Total Advance Parties: ${rows.length}`, 14, 42);

  autoTable(doc, {
    startY: 47,
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    head: [['#', 'Party Name', 'Category', 'Last Activity', 'Advance Given', 'Recovered / Cut', 'Balance', 'Status']],
    body: rows.map((r, idx) => [
      idx + 1,
      r.party.name,
      r.categoryLabel,
      formatKhataDateTime(r.lastActivityDate, r.lastActivityTs),
      formatRs(r.totalGiven, currency),
      formatRs(r.totalRecovered, currency),
      formatRs(r.balance, currency),
      r.balance > 0 ? 'Pending' : 'Cleared'
    ]),
    styles: {
      fontSize: 8,
      cellPadding: 2.5,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      fontStyle: 'bold'
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      fontStyle: 'bold'
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' }
    }
  });

  openPdfInViewer(doc, `advance-ledger-parties.pdf`, {
    title: `Advance Ledger — Party List (${tabLabel})`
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
  doc.text(sellerName, 18, 21);
  doc.setFontSize(9);
  doc.text('ADVANCE PARTY KHATA STATEMENT', pageWidth - 18, 21, { align: 'right' });

  doc.setFontSize(10);
  doc.text(`Party: ${party.name} (${categoryLabel})`, 14, 36);
  doc.setFontSize(8.5);
  doc.text(
    `Phone: ${party.phone || '-'}  |  Given: ${formatRs(stats.totalGiven, currency)}  |  Recovered: ${formatRs(stats.totalRecovered, currency)}  |  Balance: ${formatRs(stats.balance, currency)} (${stats.balance > 0 ? 'Pending' : 'Cleared'})`,
    14,
    42
  );

  autoTable(doc, {
    startY: 47,
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    head: [['Date', 'Bill / Ref No', 'Detail', 'Advance Given (Debit)', 'Recovered / Cut (Credit)', 'Balance']],
    body: rows.map(r => [
      formatDDMMYYYY(r.date),
      r.refNo,
      r.detail,
      r.givenDebit > 0 ? formatRs(r.givenDebit, currency) : '-',
      r.recoveredCredit > 0 ? formatRs(r.recoveredCredit, currency) : '-',
      formatRs(r.balance, currency)
    ]),
    styles: {
      fontSize: 8,
      cellPadding: 2.5,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      fontStyle: 'bold'
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      fontStyle: 'bold'
    },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' }
    }
  });

  const slug = party.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  openPdfInViewer(doc, `advance-khata-${slug}.pdf`, {
    title: `Advance Khata — ${party.name}`
  });
};
