import React, { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  ArrowLeft,
  Calendar,
  Eye,
  FileText,
  History,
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
import { formatCurrency, toPlainDateYMD } from '../../utils/factoryFormatters';
import {
  formatDDMMYYYY,
  getExportSellerName
} from '../../utils/exportLedgerPdf';
import {
  formatLedgerEntryDisplay,
  getBalanceColor,
  sanitizeLedgerText,
  SETTLED_RGB
} from '../../utils/ledgerBalanceColor';
import { formatGloveItemName } from '../../utils/formHelpers';
import { openPdfInViewer, sharePdfDocument } from '../../utils/pdfViewerBus';
import { DateInputDMY } from '../common/DateInputDMY';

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
  categoryBucket: Exclude<AllTxCategoryFilter, 'all'>;
  categoryLabel: string;
  partyId: string;
  partyName: string;
  date: string;
  ymd: string;
  createdAt?: string;
  sortKey: string;
  isRealBill: boolean;
  billNo: string;
  detail: string;
  hasAttachments: boolean;
  youGave: number;
  youGot: number;
  partyBalanceAfter: number;
  navTarget: AllTxNavigationTarget;
}

const toSortKey = (dateStr?: string, timestampStr?: string): string => {
  const raw = dateStr && dateStr !== '-' ? dateStr : timestampStr || '1970-01-01';
  const ymd = toPlainDateYMD(raw) || String(raw).slice(0, 10) || '1970-01-01';
  const timePart = timestampStr && timestampStr.length >= 19 ? timestampStr.slice(11, 23) : '00:00:00.000';
  return `${ymd}T${timePart}`;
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
  const [isReportView, setIsReportView] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery('');
    setCategoryFilter(initialCategory);
    setStartDate('');
    setEndDate('');
    setIsReportView(false);
  }, [isOpen, initialCategory]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isReportView) setIsReportView(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isReportView, onClose]);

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

  // Build chronologically accurate unified transactions list (strictly hides Export when !isExportUnlocked)
  const allRowsNewestFirst = useMemo<UnifiedTxRow[]>(() => {
    if (!isOpen) return [];
    const results: UnifiedTxRow[] = [];

    const dedupedTxs = Array.from(new Map(partyTransactions.map(t => [t.id, t])).values());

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

      const pTxs = dedupedTxs
        .filter(t => t.partyId === party.id)
        .map(tx => ({ tx, sk: toSortKey(tx.date, tx.createdAt) }))
        .sort((a, b) => a.sk.localeCompare(b.sk));

      let running = Number(party.openingBalance) || 0;

      pTxs.forEach(({ tx, sk }, idx) => {
        const amt = Math.abs(Number(tx.amount) || 0);
        const isDebit = tx.type === 'debit';
        running += isDebit ? amt : -amt;

        // Global Red/Green rule:
        // Export: debit => You Gave, credit => You Got
        // Local: credit => You Gave, debit => You Got
        const isYouGave = scope === 'local' ? !isDebit : isDebit;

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

        const isCancelledBill = Boolean(linkedBill?.isCancelled);
        if (isCancelledBill) return;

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
        const ymd = toPlainDateYMD(tx.date || tx.createdAt) || '';

        results.push({
          id: `${scope}_${tx.id}`,
          scope,
          categoryBucket,
          categoryLabel: `${scope === 'local' ? 'Local' : 'Export'} • ${categoryLabel}`,
          partyId: party.id,
          partyName: party.name,
          date: tx.date || tx.createdAt?.slice(0, 10) || '-',
          ymd,
          createdAt: tx.createdAt,
          sortKey: `${sk}__${String(idx).padStart(5, '0')}`,
          isRealBill,
          billNo,
          detail: detailText,
          hasAttachments: hasAtt,
          youGave: isYouGave ? amt : 0,
          youGot: isYouGave ? 0 : amt,
          partyBalanceAfter: running,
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
      advanceParties.forEach(advParty => {
        const pEntries = dedupedAdvEntries
        .filter(e => e.partyId === advParty.id)
        .map(entry => ({ entry, sk: toSortKey(entry.date, entry.createdAt) }))
        .sort((a, b) => a.sk.localeCompare(b.sk));

      let running = Number(advParty.openingBalance) || 0;

      pEntries.forEach(({ entry, sk }, idx) => {
        const signedAmt = Number(entry.amount) || 0;
        const absAmt = Math.abs(signedAmt);
        running += signedAmt;
        const isYouGave = signedAmt >= 0;
        const billNo = entry.billNo || entry.refNo || entry.linkedBillNo || '-';
        const detailText = sanitizeLedgerText(
          entry.detail || entry.note || '',
          isYouGave ? 'Advance Given' : 'Advance Recovered'
        );
        const ymd = toPlainDateYMD(entry.date || entry.createdAt) || '';

        results.push({
          id: `advance_${entry.id}`,
          scope: 'advance',
          categoryBucket: 'advance',
          categoryLabel: 'Advance',
          partyId: advParty.id,
          partyName: advParty.name,
          date: entry.date || entry.createdAt?.slice(0, 10) || '-',
          ymd,
          createdAt: entry.createdAt,
          sortKey: `${sk}__${String(idx).padStart(5, '0')}`,
          isRealBill: entry.entryKind === 'bill',
          billNo,
          detail: detailText,
          hasAttachments: Boolean(entry.attachments && entry.attachments.length > 0),
          youGave: isYouGave ? absAmt : 0,
          youGot: isYouGave ? 0 : absAmt,
          partyBalanceAfter: running,
          navTarget: {
            scope: 'advance',
            partyId: advParty.id,
            advanceEntry: entry
          }
        });
      });
      });
    }

    return results.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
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

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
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
  }, [allRowsNewestFirst, categoryFilter, startDate, endDate, searchQuery]);

  const totals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => {
        acc.youGave += r.youGave;
        acc.youGot += r.youGot;
        return acc;
      },
      { youGave: 0, youGot: 0 }
    );
  }, [filteredRows]);

  // Net balance computed over active parties matching current category/search or over visible totals:
  // If no date/search filter is active, use live party balances in the selected category bucket;
  // otherwise show net balance across filtered entries (You Got - You Gave vs party side).
  const totalBalanceSummary = useMemo(() => {
    const hasFilter = Boolean(searchQuery.trim() || startDate || endDate);
    if (!hasFilter) {
      let net = 0;
      const dedupedTxs = Array.from(new Map(partyTransactions.map(t => [t.id, t])).values());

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

          const opening = Number(p.openingBalance) || 0;
          const bal = dedupedTxs
            .filter(t => t.partyId === p.id)
            .reduce((s, tx) => s + (tx.type === 'debit' ? Number(tx.amount) || 0 : -(Number(tx.amount) || 0)), opening);
          net += bal;
        });
      }

      if (
        (ledgerScopeFilter === 'all' || ledgerScopeFilter === 'advance') &&
        (categoryFilter === 'all' || categoryFilter === 'advance')
      ) {
        const dedupedAdv = Array.from(new Map(advanceEntries.map(e => [e.id, e])).values());
        advanceParties.forEach(ap => {
          const opening = Number(ap.openingBalance) || 0;
          const bal = dedupedAdv
            .filter(e => e.partyId === ap.id)
            .reduce((s, e) => s + (Number(e.amount) || 0), opening);
          net += bal;
        });
      }

      return net;
    }

    // With date/search filter: compute signed impact using each entry's actual direction
    return filteredRows.reduce((s, r) => {
      if (r.scope === 'local') {
        // Local: You Got = +bal, You Gave = -bal
        return s + r.youGot - r.youGave;
      }
      // Export & Advance: You Gave = +bal, You Got = -bal
      return s + r.youGave - r.youGot;
    }, 0);
  }, [
    searchQuery,
    startDate,
    endDate,
    categoryFilter,
    ledgerScopeFilter,
    isExportUnlocked,
    parties,
    partyTransactions,
    advanceParties,
    advanceEntries,
    customCatMap,
    filteredRows
  ]);

  if (!isOpen) return null;

  const netBalColor = getBalanceColor(totalBalanceSummary);
  const sellerName = getExportSellerName(settings.factoryName || 'HIGH AIMS ENTERPRISES');
  const currency = settings.currency || 'Rs.';

  const scopeHeading =
    ledgerScopeFilter === 'local'
      ? 'Local - All Transactions'
      : ledgerScopeFilter === 'export'
        ? 'Export - All Transactions'
        : ledgerScopeFilter === 'advance'
          ? 'Advance - All Transactions'
          : 'ALL TRANSACTIONS';
  const scopeSubtitle =
    ledgerScopeFilter === 'local'
      ? 'Local Ledger Only'
      : ledgerScopeFilter === 'export'
        ? 'Export Ledger Only'
        : ledgerScopeFilter === 'advance'
          ? 'Advance Ledger Only'
          : isExportUnlocked
            ? 'Local + Export + Advance'
            : 'Local + Advance';
  const pdfStatementTitle =
    ledgerScopeFilter === 'local'
      ? 'LOCAL - ALL TRANSACTIONS'
      : ledgerScopeFilter === 'export'
        ? 'EXPORT - ALL TRANSACTIONS'
        : ledgerScopeFilter === 'advance'
          ? 'ADVANCE - ALL TRANSACTIONS'
          : 'ALL TRANSACTIONS STATEMENT';
  const pdfFilePrefix =
    ledgerScopeFilter === 'local'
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
      doc.text('ENTRY / DETAIL', marginX + 2.5, stripY + 5);
      doc.setTextColor(...REPORT_GAVE_RGB);
      doc.text('YOU GAVE', colGaveX + colGaveW - 2.5, stripY + 5, { align: 'right' });
      doc.setTextColor(...REPORT_GOT_RGB);
      doc.text('YOU GOT', colGotX + colGotW - 2.5, stripY + 5, { align: 'right' });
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
    doc.text(
      `${scopeSubtitle}  |  Category: ${categoryFilter.toUpperCase()}  |  ${rangeLabel}`,
      marginX + 4,
      24.5
    );
    doc.text(
      `Generated: ${formatDDMMYYYY(new Date().toISOString())}`,
      pageWidth - marginX - 4,
      24.5,
      { align: 'right' }
    );

    // 4-Box Summary Row (matches screen KPI boxes)
    const gap = 2.5;
    const boxW = (contentW - gap * 3) / 4;
    const boxY = 31.5;
    const boxH = 16.5;

    const balRgb = totalBalanceSummary > 0 ? REPORT_GAVE_RGB : totalBalanceSummary < 0 ? REPORT_GOT_RGB : SETTLED_RGB;
    const balDirLabel =
      totalBalanceSummary > 0 ? 'YOU WILL GET' : totalBalanceSummary < 0 ? 'YOU WILL GIVE' : 'SETTLED';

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
      doc.setTextColor(100, 116, 139);
      doc.text(label, x + 2.5, boxY + 4.8);
      doc.setFontSize(9.5);
      doc.setTextColor(...valRgb);
      doc.text(value, x + 2.5, boxY + 10.6);
      if (sub) {
        doc.setFontSize(6.2);
        doc.setTextColor(...(subRgb || [100, 116, 139]));
        doc.text(sub, x + 2.5, boxY + 14.3);
      }
    };

    const balBgRgb: [number, number, number] =
      totalBalanceSummary > 0.005
        ? REPORT_GAVE_BG_RGB
        : totalBalanceSummary < -0.005
          ? REPORT_GOT_BG_RGB
          : REPORT_SETTLED_BG_RGB;
    const balBorderRgb: [number, number, number] =
      totalBalanceSummary > 0.005
        ? REPORT_GAVE_BORDER_RGB
        : totalBalanceSummary < -0.005
          ? REPORT_GOT_BORDER_RGB
          : REPORT_SETTLED_BORDER_RGB;

    drawKpi(
      marginX,
      balBgRgb,
      balBorderRgb,
      'TOTAL BALANCE',
      fmtRs(totalBalanceSummary, currency),
      balRgb,
      balDirLabel,
      balRgb
    );
    drawKpi(
      marginX + (boxW + gap),
      [255, 255, 255],
      [203, 213, 225],
      'ENTRIES',
      String(filteredRows.length.toLocaleString('en-IN')),
      [15, 23, 42],
      rangeLabel
    );
    drawKpi(
      marginX + (boxW + gap) * 2,
      REPORT_GAVE_BG_RGB,
      REPORT_GAVE_BORDER_RGB,
      'YOU GAVE',
      fmtRs(totals.youGave, currency),
      REPORT_GAVE_RGB
    );
    drawKpi(
      marginX + (boxW + gap) * 3,
      REPORT_GOT_BG_RGB,
      REPORT_GOT_BORDER_RGB,
      'YOU GOT',
      fmtRs(totals.youGot, currency),
      REPORT_GOT_RGB
    );

    let y = drawColumnStrip(boxY + boxH + 4);

    if (filteredRows.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(148, 163, 184);
      doc.text('No transactions match the selected filters.', pageWidth / 2, y + 14, { align: 'center' });
      y += 22;
    } else {
      filteredRows.forEach(r => {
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

        // Balance pill: > 0 (You Will Get) => Red, < 0 (You Will Give) => Green, 0 => Grey
        const rowBalClean = Math.abs(r.partyBalanceAfter) < 0.005 ? 0 : r.partyBalanceAfter;
        const pBg =
          rowBalClean > 0
            ? REPORT_GAVE_BG_RGB
            : rowBalClean < 0
              ? REPORT_GOT_BG_RGB
              : REPORT_SETTLED_BG_RGB;
        const pBorder =
          rowBalClean > 0
            ? REPORT_GAVE_BORDER_RGB
            : rowBalClean < 0
              ? REPORT_GOT_BORDER_RGB
              : REPORT_SETTLED_BORDER_RGB;
        const pText =
          rowBalClean > 0
            ? REPORT_GAVE_RGB
            : rowBalClean < 0
              ? REPORT_GOT_RGB
              : REPORT_SETTLED_TEXT_RGB;
        const balText = `Bal. ${fmtRs(rowBalClean, currency)}`;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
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

    // Final Totals Footer
    const totalBoxH = 16;
    if (y + totalBoxH > bottomSafeY) {
      doc.addPage();
      y = 14;
    }
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(147, 197, 253);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, y + 3, contentW, totalBoxH, 1.5, 1.5, 'FD');

    const ty = y + 3;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(30, 58, 138);
    doc.text(`TOTAL (${filteredRows.length} ENTRIES)`, marginX + 3.5, ty + 5.6);
    doc.setFontSize(8.8);
    doc.setTextColor(...balRgb);
    doc.text(`Balance: ${fmtRs(totalBalanceSummary, currency)} (${balDirLabel})`, marginX + 3.5, ty + 11.8);

    doc.setFontSize(6.8);
    doc.setTextColor(...REPORT_GAVE_RGB);
    doc.text('YOU GAVE TOTAL', colGaveX + colGaveW - 2.5, ty + 5.6, { align: 'right' });
    doc.setFontSize(9.2);
    doc.text(fmtRs(totals.youGave, currency), colGaveX + colGaveW - 2.5, ty + 11.8, { align: 'right' });

    doc.setFontSize(6.8);
    doc.setTextColor(...REPORT_GOT_RGB);
    doc.text('YOU GOT TOTAL', colGotX + colGotW - 2.5, ty + 5.6, { align: 'right' });
    doc.setFontSize(9.2);
    doc.text(fmtRs(totals.youGot, currency), colGotX + colGotW - 2.5, ty + 11.8, { align: 'right' });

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
            onClick={() => (isReportView ? setIsReportView(false) : onClose())}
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

      {/* 2. Summary Card */}
      <div className="bg-slate-50 border-b border-slate-200 px-3 sm:px-5 py-3 shrink-0">
        <div className="max-w-6xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          <div className={`rounded-xl border px-3 py-2 shadow-2xs ${netBalColor.boxClass}`}>
            <div className={`text-[10px] font-black uppercase tracking-wider ${netBalColor.textClass}`}>
              TOTAL BALANCE
            </div>
            <div className={`text-[14px] sm:text-[16px] font-black font-mono tabular-nums mt-0.5 whitespace-nowrap ${netBalColor.textClass}`}>
              {formatCurrency(Math.abs(totalBalanceSummary), currency)}
            </div>
            <div className={`text-[10px] font-black uppercase ${netBalColor.textClass}`}>
              {totalBalanceSummary > 0 ? 'YOU WILL GET' : totalBalanceSummary < 0 ? 'YOU WILL GIVE' : 'SETTLED'}
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 shadow-2xs">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
              ENTRIES
            </div>
            <div className="text-[15px] sm:text-[17px] font-black font-mono tabular-nums text-slate-900 mt-0.5">
              {filteredRows.length.toLocaleString('en-IN')}
            </div>
            <div className="text-[10px] font-bold text-slate-400">
              {startDate || endDate ? 'Filtered Range' : 'All Dates'}
            </div>
          </div>

          <div className="rounded-xl bg-red-50/80 border border-red-200 px-3 py-2">
            <div className={`text-[10px] font-black uppercase tracking-wider ${REPORT_GAVE_TEXT}`}>
              YOU GAVE
            </div>
            <div className={`text-[14px] sm:text-[16px] font-black font-mono tabular-nums mt-0.5 whitespace-nowrap ${REPORT_GAVE_TEXT}`}>
              {formatCurrency(totals.youGave, currency)}
            </div>
          </div>

          <div className="rounded-xl bg-green-50/80 border border-green-200 px-3 py-2">
            <div className={`text-[10px] font-black uppercase tracking-wider ${REPORT_GOT_TEXT}`}>
              YOU GOT
            </div>
            <div className={`text-[14px] sm:text-[16px] font-black font-mono tabular-nums mt-0.5 whitespace-nowrap ${REPORT_GOT_TEXT}`}>
              {formatCurrency(totals.youGot, currency)}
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
                <div className="inline-flex items-center gap-1 bg-slate-50 border border-slate-300 rounded-xl px-2 py-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <DateInputDMY
                    value={startDate}
                    onChange={setStartDate}
                    placeholder="Start Date"
                    className="w-28 text-xs font-bold bg-transparent focus:outline-none"
                  />
                </div>
                <span className="text-xs font-bold text-slate-400">to</span>
                <div className="inline-flex items-center gap-1 bg-slate-50 border border-slate-300 rounded-xl px-2 py-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <DateInputDMY
                    value={endDate}
                    onChange={setEndDate}
                    placeholder="End Date"
                    className="w-28 text-xs font-bold bg-transparent focus:outline-none"
                  />
                </div>
                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate('');
                      setEndDate('');
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 text-[11px] font-black cursor-pointer"
                  >
                    Clear Dates
                  </button>
                )}
              </div>
            </div>

            {ledgerScopeFilter !== 'advance' && (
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
          </div>
        </div>
      )}

      {/* 4. Mobile-First Stacked Entry List (NO horizontal scroll) */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-white">
        <div className="max-w-4xl mx-auto w-full min-h-full sm:border-x sm:border-slate-100">
          {/* Sticky Column Label Strip */}
          <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_94px_94px] sm:grid-cols-[minmax(0,1fr)_132px_132px] items-stretch bg-slate-50 border-b border-slate-200 text-[10px] sm:text-[11px] font-black uppercase tracking-wide">
            <div className="px-3 sm:px-4 py-2 text-slate-500 flex items-center">
              ENTRIES ({filteredRows.length})
            </div>
            <div className="px-1.5 sm:px-3 py-2 text-right bg-red-50/90 text-[#DC2626] flex items-center justify-end whitespace-nowrap">
              YOU GAVE
            </div>
            <div className="px-1.5 sm:px-3.5 py-2 text-right bg-green-50/90 text-[#16A34A] flex items-center justify-end whitespace-nowrap">
              YOU GOT
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="px-4 py-16 text-center text-slate-400 text-sm">
              No transactions match the selected filters.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredRows.map(row => {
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

                return (
                  <div
                    key={row.id}
                    onClick={() => {
                      if (onSelectEntry && !isReportView) {
                        onSelectEntry(row.navTarget);
                      }
                    }}
                    className={`grid grid-cols-[minmax(0,1fr)_94px_94px] sm:grid-cols-[minmax(0,1fr)_132px_132px] items-stretch bg-white transition ${
                      onSelectEntry && !isReportView ? 'hover:bg-blue-50/40 active:bg-blue-50/70 cursor-pointer' : ''
                    }`}
                  >
                    {/* Left: Date/Time, Party Name, Detail, Green Balance Pill */}
                    <div className="px-3 sm:px-4 py-2.5 min-w-0 flex flex-col justify-center gap-0.5">
                      <div className="text-[10px] sm:text-[11px] font-medium text-slate-500 leading-tight truncate">
                        {dateTimeLabel}
                      </div>
                      <div className="text-[13px] sm:text-[15px] font-black text-slate-900 leading-snug break-words">
                        {row.partyName}
                      </div>
                      <div className="text-[10.5px] sm:text-[11.5px] text-slate-600 leading-snug break-words flex items-center gap-1 flex-wrap">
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
                      <div className="pt-0.5">
                        <span className={`inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded-md font-bold text-[10px] sm:text-[11px] tabular-nums whitespace-nowrap ${getBalanceColor(row.partyBalanceAfter).badgeClass}`}>
                          Bal. {formatCurrency(Math.abs(row.partyBalanceAfter), currency)}
                        </span>
                      </div>
                    </div>

                    {/* Middle: YOU GAVE (Red with light red box) — blank when empty */}
                    <div className="px-1.5 sm:px-3 py-2.5 bg-red-50/85 flex items-center justify-end text-right min-w-0">
                      {row.youGave > 0 ? (
                        <span className={`font-extrabold tabular-nums text-[10.5px] sm:text-[13.5px] leading-tight whitespace-nowrap ${REPORT_GAVE_TEXT}`}>
                          {formatCurrency(row.youGave, currency)}
                        </span>
                      ) : null}
                    </div>

                    {/* Right: YOU GOT (Green with light green box) — blank when empty */}
                    <div className="px-1.5 sm:px-3.5 py-2.5 bg-green-50/85 flex items-center justify-end text-right min-w-0">
                      {row.youGot > 0 ? (
                        <span className={`font-extrabold tabular-nums text-[10.5px] sm:text-[13.5px] leading-tight whitespace-nowrap ${REPORT_GOT_TEXT}`}>
                          {formatCurrency(row.youGot, currency)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 5. Pinned Bottom Totals & Full-Width PDF Button */}
      <div className="shrink-0 bg-white border-t border-slate-200 shadow-[0_-4px_12px_rgba(15,23,42,0.06)] print:hidden">
        <div className="max-w-4xl mx-auto px-3 sm:px-4 pt-2.5 pb-3 space-y-2.5">
          {/* Totals Summary Row */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
            <div className="rounded-lg bg-red-50 border border-red-200/80 px-2 py-1.5 min-w-0">
              <div className={`text-[9.5px] sm:text-[10px] font-black uppercase tracking-wide truncate ${REPORT_GAVE_TEXT}`}>
                You Gave
              </div>
              <div className={`font-mono font-black tabular-nums text-[11px] sm:text-[13.5px] whitespace-nowrap truncate ${REPORT_GAVE_TEXT}`}>
                {formatCurrency(totals.youGave, currency)}
              </div>
            </div>
            <div className="rounded-lg bg-green-50 border border-green-200/80 px-2 py-1.5 min-w-0">
              <div className={`text-[9.5px] sm:text-[10px] font-black uppercase tracking-wide truncate ${REPORT_GOT_TEXT}`}>
                You Got
              </div>
              <div className={`font-mono font-black tabular-nums text-[11px] sm:text-[13.5px] whitespace-nowrap truncate ${REPORT_GOT_TEXT}`}>
                {formatCurrency(totals.youGot, currency)}
              </div>
            </div>
            <div className={`rounded-lg border px-2 py-1.5 min-w-0 ${netBalColor.boxClass}`}>
              <div className={`text-[9.5px] sm:text-[10px] font-black uppercase tracking-wide truncate ${netBalColor.textClass}`}>
                Balance
              </div>
              <div className={`font-mono font-black tabular-nums text-[11px] sm:text-[13.5px] whitespace-nowrap truncate ${netBalColor.textClass}`}>
                {formatCurrency(Math.abs(totalBalanceSummary), currency)}
              </div>
            </div>
          </div>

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
