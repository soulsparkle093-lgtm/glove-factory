import React, { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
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
  formatKhataDateTime,
  getExportSellerName
} from '../../utils/exportLedgerPdf';
import {
  formatLedgerEntryDisplay,
  getBalanceColor,
  getLedgerRowBalanceClass,
  getLedgerRowBalanceRgb,
  sanitizeLedgerText,
  SETTLED_RGB,
  YOU_GAVE_RGB,
  YOU_GAVE_TEXT_CLASS,
  YOU_GOT_RGB,
  YOU_GOT_TEXT_CLASS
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

const fmtRs = (val: number, currency = 'Rs.') =>
  `${currency} ${Math.abs(Number(val) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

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
    const chronological = [...filteredRows].reverse();

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.45);
    doc.rect(10, 10, pageWidth - 20, 17, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(0, 0, 0);
    doc.text(sellerName, 14, 20.5);
    doc.setFontSize(10.5);
    doc.setTextColor(30, 64, 175);
    doc.text(pdfStatementTitle, pageWidth - 14, 20.5, { align: 'right' });

    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.text(`Ledger: ${scopeSubtitle} | Category: ${categoryFilter.toUpperCase()}`, 12, 33);
    if (startDate || endDate) {
      doc.text(
        `Range: ${startDate ? formatDDMMYYYY(startDate) : 'Start'} to ${endDate ? formatDDMMYYYY(endDate) : 'Today'}`,
        pageWidth / 2,
        33,
        { align: 'center' }
      );
    }
    doc.text(`Generated: ${formatDDMMYYYY(new Date().toISOString())}`, pageWidth - 12, 33, { align: 'right' });

    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(10, 36.5, pageWidth - 20, 17, 2, 2, 'FD');

    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text('ENTRIES', 15, 42.5);
    doc.text('YOU GAVE', 52, 42.5);
    doc.text('YOU GOT', 100, 42.5);
    doc.text('TOTAL BALANCE', pageWidth - 14, 42.5, { align: 'right' });

    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(String(filteredRows.length), 15, 49.5);
    doc.setTextColor(...YOU_GAVE_RGB);
    doc.text(fmtRs(totals.youGave, currency), 52, 49.5);
    doc.setTextColor(...YOU_GOT_RGB);
    doc.text(fmtRs(totals.youGot, currency), 100, 49.5);
    const balRgb = totalBalanceSummary > 0 ? YOU_GOT_RGB : totalBalanceSummary < 0 ? YOU_GAVE_RGB : SETTLED_RGB;
    doc.setTextColor(...balRgb);
    doc.text(
      `${fmtRs(totalBalanceSummary, currency)} (${totalBalanceSummary > 0 ? 'You Will Get' : totalBalanceSummary < 0 ? 'You Will Give' : 'Settled'})`,
      pageWidth - 14,
      49.5,
      { align: 'right' }
    );

    const bodyRows = chronological.map(r => {
      const disp = formatLedgerEntryDisplay({
        isRealBill: r.isRealBill,
        billNo: r.billNo,
        detail: r.detail,
        fallback: 'Entry'
      });
      const detailCell = disp.billNoLabel
        ? [disp.billNoLabel, disp.detailText].filter(Boolean).join(' - ')
        : disp.detailText;
      return [
        formatDDMMYYYY(r.date),
        `${r.partyName}\n(${r.categoryLabel})`,
        detailCell,
        r.youGave > 0 ? fmtRs(r.youGave, currency) : '-',
        r.youGot > 0 ? fmtRs(r.youGot, currency) : '-',
        fmtRs(r.partyBalanceAfter, currency)
      ];
    });

    autoTable(doc, {
      startY: 57,
      head: [['DATE', 'PARTY NAME', 'DETAIL', 'YOU GAVE', 'YOU GOT', 'BALANCE']],
      body: bodyRows,
      foot: [[
        'TOTAL',
        `${filteredRows.length} Entries`,
        '',
        fmtRs(totals.youGave, currency),
        fmtRs(totals.youGot, currency),
        fmtRs(totalBalanceSummary, currency)
      ]],
      theme: 'grid',
      margin: { left: 10, right: 10 },
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [15, 23, 42] },
      headStyles: { fillColor: [29, 78, 216], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
      footStyles: { fillColor: [239, 246, 255], textColor: [15, 23, 42], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 22 },
        1: { cellWidth: 42 },
        2: { cellWidth: 'auto' },
        3: { cellWidth: 28, halign: 'right', textColor: YOU_GAVE_RGB, fontStyle: 'bold' },
        4: { cellWidth: 28, halign: 'right', textColor: YOU_GOT_RGB, fontStyle: 'bold' },
        5: { cellWidth: 30, halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: data => {
        if (data.section === 'body' && data.column.index === 5) {
          const item = chronological[data.row.index];
          if (item) {
            data.cell.styles.textColor = getLedgerRowBalanceRgb({
              gave: item.youGave,
              got: item.youGot,
              balance: item.partyBalanceAfter
            });
          }
        }
      }
    });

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
          <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 shadow-2xs">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
              TOTAL BALANCE
            </div>
            <div className={`text-[14px] sm:text-[16px] font-black font-mono tabular-nums mt-0.5 ${netBalColor.textClass}`}>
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
              {filteredRows.length.toLocaleString()}
            </div>
            <div className="text-[10px] font-bold text-slate-400">
              {startDate || endDate ? 'Filtered Range' : 'All Dates'}
            </div>
          </div>

          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-3 py-2">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-600">
              YOU GAVE
            </div>
            <div className={`text-[14px] sm:text-[16px] font-black font-mono tabular-nums mt-0.5 ${YOU_GAVE_TEXT_CLASS}`}>
              {formatCurrency(totals.youGave, currency)}
            </div>
          </div>

          <div className="rounded-xl bg-rose-50/70 border border-rose-200 px-3 py-2">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-600">
              YOU GOT
            </div>
            <div className={`text-[14px] sm:text-[16px] font-black font-mono tabular-nums mt-0.5 ${YOU_GOT_TEXT_CLASS}`}>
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

      {/* 4. 6-Column Statement Table: DATE | PARTY NAME | DETAIL | YOU GAVE | YOU GOT | BALANCE */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-white">
        <div className="max-w-6xl mx-auto w-full min-h-full border-x border-slate-100">
          <table className="w-full min-w-[680px] text-left border-collapse text-[11.5px] sm:text-[12.5px]">
            <thead className="sticky top-0 z-10 bg-blue-50 border-b border-blue-200 text-blue-900 font-black uppercase tracking-wide text-[10.5px]">
              <tr>
                <th className="px-2.5 sm:px-3.5 py-2.5 whitespace-nowrap">DATE</th>
                <th className="px-2.5 sm:px-3.5 py-2.5 whitespace-nowrap">PARTY NAME</th>
                <th className="px-2.5 sm:px-3.5 py-2.5">DETAIL</th>
                <th className="px-2 sm:px-3.5 py-2.5 text-right text-[#16A34A] whitespace-nowrap">YOU GAVE</th>
                <th className="px-2 sm:px-3.5 py-2.5 text-right text-[#DC2626] whitespace-nowrap">YOU GOT</th>
                <th className="px-2.5 sm:px-3.5 py-2.5 text-right whitespace-nowrap">BALANCE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center text-slate-400 text-sm">
                    No transactions match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredRows.map(row => {
                  const disp = formatLedgerEntryDisplay({
                    isRealBill: row.isRealBill,
                    billNo: row.billNo,
                    detail: row.detail,
                    fallback: 'Entry'
                  });
                  const rowBalClass = getLedgerRowBalanceClass({
                    gave: row.youGave,
                    got: row.youGot,
                    balance: row.partyBalanceAfter
                  });
                  const dateTimeStr = row.createdAt ? formatKhataDateTime(row.date, row.createdAt) : '';
                  const timeOnly = dateTimeStr.includes('•') ? dateTimeStr.split('•')[1]?.trim() : '';

                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        if (onSelectEntry && !isReportView) {
                          onSelectEntry(row.navTarget);
                        }
                      }}
                      className={`bg-white transition ${
                        onSelectEntry && !isReportView ? 'hover:bg-blue-50/60 cursor-pointer' : ''
                      }`}
                    >
                      <td className="px-2.5 sm:px-3.5 py-2.5 font-mono text-[11px] text-slate-600 align-top whitespace-nowrap">
                        <div className="font-bold text-slate-800">{formatDDMMYYYY(row.date)}</div>
                        {timeOnly && <div className="text-[10px] text-slate-400">{timeOnly}</div>}
                      </td>
                      <td className="px-2.5 sm:px-3.5 py-2.5 align-top">
                        <div className="font-black text-slate-900 leading-snug">{row.partyName}</div>
                        <div className="text-[10.5px] font-bold text-slate-500 mt-0.5">{row.categoryLabel}</div>
                      </td>
                      <td className="px-2.5 sm:px-3.5 py-2.5 align-top text-slate-700 break-words max-w-[260px]">
                        {disp.billNoLabel ? (
                          <div className="inline-flex flex-wrap items-center gap-1">
                            <span className="font-black text-blue-700">{disp.billNoLabel}</span>
                            {row.hasAttachments && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                            {disp.detailText && <span className="text-slate-700">- {disp.detailText}</span>}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <span className="font-semibold text-slate-800">{disp.detailText}</span>
                            {row.hasAttachments && <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                          </span>
                        )}
                      </td>
                      <td className={`px-2 sm:px-3.5 py-2.5 text-right font-mono font-extrabold tabular-nums align-top whitespace-nowrap ${row.youGave > 0 ? YOU_GAVE_TEXT_CLASS : 'text-slate-300'}`}>
                        {row.youGave > 0 ? formatCurrency(row.youGave, currency) : '-'}
                      </td>
                      <td className={`px-2 sm:px-3.5 py-2.5 text-right font-mono font-extrabold tabular-nums align-top whitespace-nowrap ${row.youGot > 0 ? YOU_GOT_TEXT_CLASS : 'text-slate-300'}`}>
                        {row.youGot > 0 ? formatCurrency(row.youGot, currency) : '-'}
                      </td>
                      <td className={`px-2.5 sm:px-3.5 py-2.5 text-right font-mono font-black tabular-nums align-top whitespace-nowrap ${rowBalClass}`}>
                        {formatCurrency(Math.abs(row.partyBalanceAfter), currency)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-10 bg-blue-50 border-t-2 border-blue-200 font-black text-[11.5px] sm:text-[12.5px] text-slate-900">
              <tr>
                <td className="px-2.5 sm:px-3.5 py-2.5">TOTAL</td>
                <td className="px-2.5 sm:px-3.5 py-2.5 text-blue-800" colSpan={2}>
                  {filteredRows.length} Entries
                </td>
                <td className={`px-2 sm:px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${YOU_GAVE_TEXT_CLASS}`}>
                  {formatCurrency(totals.youGave, currency)}
                </td>
                <td className={`px-2 sm:px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${YOU_GOT_TEXT_CLASS}`}>
                  {formatCurrency(totals.youGot, currency)}
                </td>
                <td className={`px-2.5 sm:px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${netBalColor.textClass}`}>
                  {formatCurrency(Math.abs(totalBalanceSummary), currency)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};
