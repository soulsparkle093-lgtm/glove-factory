import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ExportBill, Party, PartyTransaction, ReceiveBill } from '../types/factory';
import { FactorySettings } from '../data/initialFactoryData';
import { formatGloveItemName } from './formHelpers';
import { splitBillItemsAndAdjustments } from './billAdjustments';

import { toPlainDateYMD } from './factoryFormatters';
import { openPdfInViewer, sharePdfDocument } from './pdfViewerBus';
import {
  formatLedgerEntryDisplay,
  getBalancePdfColors,
  getExportBillHighAimsSpec,
  getLedgerRowBalanceRgb,
  LedgerBalanceScope,
  sanitizeLedgerText,
  SETTLED_RGB,
  stripHashes,
  YOU_GAVE_RGB,
  YOU_GOT_RGB
} from './ledgerBalanceColor';

export const formatDDMMYYYY = (dateStr?: string): string => {
  if (!dateStr || dateStr === '-') return '-';
  const clean = toPlainDateYMD(dateStr);
  if (!clean) return dateStr;
  const parts = clean.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
};

export const formatKhataDateTime = (dateStr?: unknown, timestampStr?: unknown): string => {
  const baseDate =
    dateStr && dateStr !== '-'
      ? toPlainDateYMD(dateStr)
      : timestampStr
        ? toPlainDateYMD(timestampStr)
        : '';
  if (!baseDate) return '-';

  const dmy = formatDDMMYYYY(baseDate);

  let timePart = '';
  let parsedTs: Date | null = null;
  if (typeof timestampStr === 'string' && timestampStr.includes('T')) {
    const d = new Date(timestampStr);
    if (!Number.isNaN(d.getTime())) parsedTs = d;
  } else if (timestampStr instanceof Date && !Number.isNaN(timestampStr.getTime())) {
    parsedTs = timestampStr;
  } else if (timestampStr && typeof timestampStr === 'object') {
    const obj = timestampStr as { toDate?: () => Date; toMillis?: () => number; seconds?: number };
    if (typeof obj.toDate === 'function') {
      try {
        const d = obj.toDate();
        if (!Number.isNaN(d.getTime())) parsedTs = d;
      } catch {
        // ignore
      }
    } else if (typeof obj.toMillis === 'function') {
      try {
        const d = new Date(obj.toMillis());
        if (!Number.isNaN(d.getTime())) parsedTs = d;
      } catch {
        // ignore
      }
    } else if (typeof obj.seconds === 'number') {
      const d = new Date(obj.seconds * 1000);
      if (!Number.isNaN(d.getTime())) parsedTs = d;
    }
  }

  if (parsedTs) {
    const karachiTime = parsedTs.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Karachi',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
    timePart = ` | ${karachiTime}`;
  }

  return `${dmy}${timePart}`;
};

export const getExportSellerName = (factoryName?: string): string => {
  const trimmed = (factoryName || '').trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === 'gloves factory erp - auto system' ||
    trimmed.toLowerCase() === 'gloves factory erp'
  ) {
    return 'HIGH AIMS ENTERPRISES';
  }
  return trimmed;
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

const drawWhiteHeader = (doc: jsPDF, sellerName: string, subtitle: string) => {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.rect(10, 10, pageWidth - 20, 17, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(0, 0, 0);
  doc.text(sellerName, 14, 20.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 64, 175);
  doc.text(subtitle, pageWidth - 14, 20.5, { align: 'right' });
};

export const downloadExportPartyListPdf = (params: {
  tabLabel: string;
  rows: Array<{
    party: Party;
    categoryLabel: string;
    totalBill: number;
    totalReceived: number;
    balanceDue: number;
    lastActivity: string;
  }>;
  netTotal: number;
  ledgerLabel?: string;
  includeZeroBalance?: boolean;
  filterMode?: 'without_zero' | 'with_zero' | 'only_get' | 'only_give';
  settings: FactorySettings;
}) => {
  const { tabLabel, rows, ledgerLabel = 'Export Ledger', includeZeroBalance = false, filterMode, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';

  const effectiveFilter = filterMode || (includeZeroBalance ? 'with_zero' : 'without_zero');
  const filteredRows =
    effectiveFilter === 'with_zero'
      ? rows
      : effectiveFilter === 'only_get'
        ? rows.filter(r => (Number(r.balanceDue) || 0) > 0.005)
        : effectiveFilter === 'only_give'
          ? rows.filter(r => (Number(r.balanceDue) || 0) < -0.005)
          : rows.filter(r => Math.abs(Number(r.balanceDue) || 0) >= 0.005);

  const totalWillGive = filteredRows.reduce(
    (s, r) => s + ((Number(r.balanceDue) || 0) < 0 ? Math.abs(Number(r.balanceDue) || 0) : 0),
    0
  );
  const totalWillGet = filteredRows.reduce(
    (s, r) => s + ((Number(r.balanceDue) || 0) > 0 ? Number(r.balanceDue) || 0 : 0),
    0
  );
  const cleanNetTotal = totalWillGet - totalWillGive;
  const netDir = Math.abs(cleanNetTotal) < 0.005 ? 'Settled' : cleanNetTotal > 0 ? 'You Will Get' : 'You Will Give';

  const listScope: LedgerBalanceScope = ledgerLabel.toLowerCase().includes('local') ? 'local' : ledgerLabel.toLowerCase().includes('advance') ? 'advance' : 'export';
  const netPdf = getBalancePdfColors(cleanNetTotal, listScope);
  const headerSuffix =
    effectiveFilter === 'only_get'
      ? ' (YOU WILL GET)'
      : effectiveFilter === 'only_give'
        ? ' (YOU WILL GIVE)'
        : '';
  drawWhiteHeader(doc, sellerName, `${ledgerLabel.toUpperCase()} — ${tabLabel}${headerSuffix}`);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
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
    doc.setTextColor(...netPdf.textRgb);
    doc.text(`Net: ${formatRs(cleanNetTotal, currency)} (${netDir})`, sx, 34);
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `Date: ${formatDDMMYYYY(new Date().toISOString())}  |  Parties: ${filteredRows.length} (${effectiveFilter === 'with_zero' ? 'Includes Zero Balance' : 'Zero Balance Excluded'})`,
      10,
      39.5
    );
  }

  autoTable(doc, {
    startY: 43.5,
    margin: { left: 10, right: 10, bottom: 14 },
    theme: 'grid',
    head: [['Party Name', 'Category', 'You Will Get', 'You Will Give', 'Total Balance']],
    body:
      filteredRows.length > 0
        ? filteredRows.map(r => {
            const rawBal = Number(r.balanceDue) || 0;
            const bal = Math.abs(rawBal) < 0.005 ? 0 : rawBal;
            const remGet = bal > 0 ? bal : 0;
            const remGive = bal < 0 ? Math.abs(bal) : 0;
            const status = bal > 0 ? 'You Will Get' : bal < 0 ? 'You Will Give' : 'Settled';
            return [
              r.party.name,
              r.categoryLabel,
              formatRs(remGet, currency),
              formatRs(remGive, currency),
              bal === 0 ? `${currency} 0 (Settled)` : `${formatRs(bal, currency)} (${status})`
            ];
          })
        : [['No parties found', '-', `${currency} 0`, `${currency} 0`, `${currency} 0 (Settled)`]],
    foot: [
      [
        'GRAND TOTAL',
        `${filteredRows.length} Parties`,
        formatRs(totalWillGet, currency),
        formatRs(totalWillGive, currency),
        `${formatRs(cleanNetTotal, currency)} (${netDir})`
      ]
    ],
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
      4: { halign: 'right', cellWidth: 46, fontStyle: 'bold' }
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
            const pdfColors = getBalancePdfColors(Number(r.balanceDue) || 0, listScope);
            data.cell.styles.textColor = pdfColors.textRgb;
            data.cell.styles.fillColor = pdfColors.fillRgb;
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
          data.cell.styles.textColor = netPdf.textRgb;
          data.cell.styles.fillColor = netPdf.fillRgb;
        }
      }
    }
  });

  const slug = tabLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const modeSlug =
    effectiveFilter === 'only_get'
      ? '-you-will-get'
      : effectiveFilter === 'only_give'
        ? '-you-will-give'
        : '';
  openPdfInViewer(doc, `${ledgerLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-parties-${slug}${modeSlug}.pdf`, {
    title: `${ledgerLabel} — Party List (${tabLabel}${headerSuffix})`
  });
};

export const downloadCuttingPaymentListPdf = (params: {
  rows: Array<{
    cutterName: string;
    totalCutting: number;
    totalPaid: number;
    pendingBalance: number;
  }>;
  filterMode: 'without_zero' | 'with_zero' | 'only_get' | 'only_give';
  categoryLabel?: string;
  settings: FactorySettings;
}) => {
  const { rows, filterMode, categoryLabel, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';

  const filteredRows =
    filterMode === 'with_zero'
      ? rows
      : filterMode === 'only_give'
        ? rows.filter(r => (Number(r.pendingBalance) || 0) > 0.005)
        : filterMode === 'only_get'
          ? rows.filter(r => (Number(r.pendingBalance) || 0) < -0.005)
          : rows.filter(r => Math.abs(Number(r.pendingBalance) || 0) >= 0.005);

  const sumTotalCutting = filteredRows.reduce((s, r) => s + (Number(r.totalCutting) || 0), 0);
  const sumTotalPaid = filteredRows.reduce((s, r) => s + (Number(r.totalPaid) || 0), 0);
  // In cutting ledger, pendingBalance > 0 means payable to cutter ("You Will Give", green)
  // and pendingBalance < 0 means receivable from cutter ("You Will Get", red).
  const totalWillGive = filteredRows.reduce(
    (s, r) => s + ((Number(r.pendingBalance) || 0) > 0.005 ? Number(r.pendingBalance) || 0 : 0),
    0
  );
  const totalWillGet = filteredRows.reduce(
    (s, r) => s + ((Number(r.pendingBalance) || 0) < -0.005 ? Math.abs(Number(r.pendingBalance) || 0) : 0),
    0
  );
  const cleanNetSigned = totalWillGive - totalWillGet;
  const netDir =
    Math.abs(cleanNetSigned) < 0.005
      ? 'Settled'
      : cleanNetSigned > 0
        ? 'You Will Give'
        : 'You Will Get';
  const netPdf = getBalancePdfColors(-cleanNetSigned, 'local');

  const headerSuffix =
    filterMode === 'only_give'
      ? ' (YOU WILL GIVE)'
      : filterMode === 'only_get'
        ? ' (YOU WILL GET)'
        : '';
  drawWhiteHeader(doc, sellerName, `CUTTING PAYMENT LIST${headerSuffix}`);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const filterDesc =
    filterMode === 'with_zero'
      ? 'All Cutters'
      : filterMode === 'only_give'
        ? 'Only You Will Give'
        : filterMode === 'only_get'
          ? 'Only You Will Get'
          : 'Zero Balance Excluded';
  const categoryPart = categoryLabel ? `  |  Category: ${categoryLabel}` : '';

  if (filterMode === 'only_give') {
    doc.setFontSize(10.5);
    doc.setTextColor(...YOU_GOT_RGB);
    doc.text(`TOTAL YOU WILL GIVE: ${formatRs(totalWillGive, currency)}`, 10, 34);
    doc.setFontSize(8.5);
    doc.setTextColor(...YOU_GOT_RGB);
    doc.text(
      `Date: ${formatDDMMYYYY(new Date().toISOString())}  |  Cutters: ${filteredRows.length} (${filterDesc})${categoryPart}`,
      10,
      39.5
    );
  } else if (filterMode === 'only_get') {
    doc.setFontSize(10.5);
    doc.setTextColor(...YOU_GAVE_RGB);
    doc.text(`TOTAL YOU WILL GET: ${formatRs(totalWillGet, currency)}`, 10, 34);
    doc.setFontSize(8.5);
    doc.setTextColor(...YOU_GAVE_RGB);
    doc.text(
      `Date: ${formatDDMMYYYY(new Date().toISOString())}  |  Cutters: ${filteredRows.length} (${filterDesc})${categoryPart}`,
      10,
      39.5
    );
  } else {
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
    doc.setTextColor(...netPdf.textRgb);
    doc.text(`Net: ${formatRs(cleanNetSigned, currency)} (${netDir})`, sx, 34);
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `Date: ${formatDDMMYYYY(new Date().toISOString())}  |  Cutters: ${filteredRows.length} (${filterDesc})${categoryPart}`,
      10,
      39.5
    );
  }

  autoTable(doc, {
    startY: 43.5,
    margin: { left: 10, right: 10, bottom: 14 },
    theme: 'grid',
    head: [['No.', 'Cutter Name', 'Total Cutting (Rs.)', 'Total Paid (Rs.)', 'Pending Balance (Rs.)', 'Status']],
    body:
      filteredRows.length > 0
        ? filteredRows.map((r, idx) => {
            const rawPending = Number(r.pendingBalance) || 0;
            const cleanPending = Math.abs(rawPending) < 0.005 ? 0 : rawPending;
            const status =
              cleanPending > 0 ? 'You Will Give' : cleanPending < 0 ? 'You Will Get' : 'Settled';
            return [
              String(idx + 1),
              r.cutterName,
              formatRs(Number(r.totalCutting) || 0, currency),
              formatRs(Number(r.totalPaid) || 0, currency),
              formatRs(cleanPending, currency),
              status
            ];
          })
        : [['-', 'No cutters found', `${currency} 0`, `${currency} 0`, `${currency} 0`, 'Settled']],
    foot: [
      [
        '',
        `TOTAL (${filteredRows.length} Cutters)`,
        formatRs(sumTotalCutting, currency),
        formatRs(sumTotalPaid, currency),
        formatRs(cleanNetSigned, currency),
        netDir
      ]
    ],
    styles: {
      fontSize: 9,
      cellPadding: 2.5,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [71, 85, 105],
      fontStyle: 'bold'
    },
    headStyles: {
      fillColor:
        filterMode === 'only_give'
          ? [240, 253, 244]
          : filterMode === 'only_get'
            ? [254, 242, 242]
            : [241, 245, 249],
      textColor:
        filterMode === 'only_give'
          ? YOU_GOT_RGB
          : filterMode === 'only_get'
            ? YOU_GAVE_RGB
            : [15, 23, 42],
      lineColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 9
    },
    footStyles: {
      fillColor:
        filterMode === 'only_give'
          ? [240, 253, 244]
          : filterMode === 'only_get'
            ? [254, 242, 242]
            : [239, 246, 255],
      textColor:
        filterMode === 'only_give'
          ? YOU_GOT_RGB
          : filterMode === 'only_get'
            ? YOU_GAVE_RGB
            : [15, 23, 42],
      lineColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 9
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      2: { halign: 'right', cellWidth: 32 },
      3: { halign: 'right', cellWidth: 30 },
      4: { halign: 'right', cellWidth: 34, fontStyle: 'bold' },
      5: { halign: 'center', cellWidth: 28, fontStyle: 'bold' }
    },
    didParseCell: data => {
      if (data.section === 'body' && (data.column.index === 4 || data.column.index === 5)) {
        const r = filteredRows[data.row.index];
        if (r) {
          const pdfColors = getBalancePdfColors(-(Number(r.pendingBalance) || 0), 'local');
          data.cell.styles.textColor = pdfColors.textRgb;
          data.cell.styles.fillColor = pdfColors.fillRgb;
        } else {
          data.cell.styles.textColor = SETTLED_RGB;
          data.cell.styles.fillColor = [248, 250, 252];
        }
      }
      if (data.section === 'foot' && (data.column.index === 4 || data.column.index === 5)) {
        data.cell.styles.textColor = netPdf.textRgb;
        data.cell.styles.fillColor = netPdf.fillRgb;
      }
    }
  });

  const modeSlug =
    filterMode === 'only_give'
      ? '-you-will-give'
      : filterMode === 'only_get'
        ? '-you-will-get'
        : filterMode === 'with_zero'
          ? '-all'
          : '-remaining';
  openPdfInViewer(doc, `cutting-payment-list${modeSlug}.pdf`, {
    title: `CUTTING PAYMENT LIST${headerSuffix}`
  });
};

export const downloadExportPartyKhataPdf = (params: {
  party: Party;
  rows: Array<{
    date: string;
    createdAt?: string;
    billNo: string;
    description: string;
    entryLabel?: string;
    itemsCount?: number;
    isRealBill?: boolean;
    billAmount?: number;
    paymentReceived?: number;
    youGave?: number;
    youGot?: number;
    balance: number;
  }>;
  liveBalance?: number;
  ledgerLabel?: string;
  settings: FactorySettings;
}) => {
  const { party, rows, liveBalance, ledgerLabel = 'EXPORT LEDGER', settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';

  // Chronological oldest->newest for running statement printing
  const chronological = [...rows].reverse();
  const finalBalance =
    typeof liveBalance === 'number'
      ? liveBalance
      : chronological.length > 0
        ? chronological[chronological.length - 1].balance
        : Number(party.currentBalance) || 0;
  const cleanFinalBal = Math.abs(finalBalance) < 0.005 ? 0 : finalBalance;
  const balLabel = cleanFinalBal > 0 ? 'You Will Get' : cleanFinalBal < 0 ? 'You Will Give' : 'Settled';

  const totalGaveSum = chronological.reduce((s, r) => s + Number(r.youGave ?? r.billAmount ?? 0), 0);
  const totalGotSum = chronological.reduce((s, r) => s + Number(r.youGot ?? r.paymentReceived ?? 0), 0);

  drawWhiteHeader(doc, sellerName, ledgerLabel.toUpperCase());

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(0, 0, 0);
  doc.text(`Party: ${party.name}`, 10, 34);
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Date: ${formatDDMMYYYY(new Date().toISOString())}  |  Phone: ${party.phone || '-'}  |  Entries: ${chronological.length}`,
    10,
    39.5
  );

  const partyScope: LedgerBalanceScope =
    ledgerLabel.toLowerCase().includes('local') || party.ledgerScope === 'local'
      ? 'local'
      : ledgerLabel.toLowerCase().includes('advance')
        ? 'advance'
        : 'export';
  const finalBalPdf = getBalancePdfColors(cleanFinalBal, partyScope);
  doc.setFontSize(10.5);
  doc.setTextColor(...finalBalPdf.textRgb);
  doc.text(
    `Total Balance: ${formatRs(cleanFinalBal, currency)} (${balLabel})`,
    pageWidth - 10,
    34,
    { align: 'right' }
  );

  autoTable(doc, {
    startY: 43.5,
    margin: { left: 10, right: 10, bottom: 14 },
    theme: 'grid',
    head: [['Date', 'Detail', 'You Gave', 'You Got', 'Balance']],
    body:
      chronological.length > 0
        ? chronological.map(r => {
            const disp = formatLedgerEntryDisplay({
              isRealBill: Boolean(r.isRealBill),
              billNo: r.billNo,
              detail: formatGloveItemName(r.entryLabel || r.description),
              itemsCount: r.itemsCount,
              fallback: 'Entry'
            });
            const detailText = disp.billNoLabel
              ? [disp.billNoLabel, disp.detailText].filter(Boolean).join(' - ')
              : disp.detailText;
            const gaveAmt = Number(r.youGave ?? r.billAmount ?? 0);
            const gotAmt = Number(r.youGot ?? r.paymentReceived ?? 0);
            const rBal = Math.abs(r.balance) < 0.005 ? 0 : r.balance;
            return [
              r.date !== '-' ? formatDDMMYYYY(r.date) : 'Opening',
              detailText,
              gaveAmt > 0 ? formatRs(gaveAmt, currency) : '-',
              gotAmt > 0 ? formatRs(gotAmt, currency) : '-',
              rBal === 0 ? `${currency} 0` : `${formatRs(rBal, currency)} ${rBal > 0 ? 'Get' : 'Give'}`
            ];
          })
        : [['-', 'No entries recorded yet', '-', '-', `${currency} 0`]],
    foot: [
      [
        'GRAND TOTAL',
        `${chronological.length} Entries`,
        formatRs(totalGaveSum, currency),
        formatRs(totalGotSum, currency),
        `${formatRs(cleanFinalBal, currency)} (${balLabel})`
      ]
    ],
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
          const gaveAmt = Number(rowItem.youGave ?? rowItem.billAmount ?? 0);
          const gotAmt = Number(rowItem.youGot ?? rowItem.paymentReceived ?? 0);
          const rowPdf = getBalancePdfColors(rowItem.balance, partyScope);
          data.cell.styles.textColor = getLedgerRowBalanceRgb({
            gave: gaveAmt,
            got: gotAmt,
            balance: rowItem.balance,
            scope: partyScope
          });
          data.cell.styles.fillColor = rowPdf.fillRgb;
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
          data.cell.styles.textColor = finalBalPdf.textRgb;
          data.cell.styles.fillColor = finalBalPdf.fillRgb;
        }
      }
    }
  });

  const slug = party.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  openPdfInViewer(doc, `${slug}-ledger-report.pdf`, {
    title: `${ledgerLabel} — ${party.name}`
  });
};

export const buildExportBillPdfDoc = (params: {
  bill: ExportBill;
  party?: Party | null;
  settings: FactorySettings;
}): { doc: jsPDF; fileName: string; title: string } => {
  const { bill, party, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';

  // Pure White background + Black Bold text
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(0, 0, 0);
  doc.text(sellerName, 14, 20);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(0, 0, 0);
  const sellerAddress = [settings.address, settings.city].filter(Boolean).join(', ');
  if (settings.phone) doc.text(`Phone: ${settings.phone}`, 14, 26);
  if (sellerAddress) doc.text(sellerAddress, 14, 31);

  const isMaterialReceipt = bill.billCategory === 'material_receipt';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(bill.isCancelled ? 190 : 0, 0, 0);
  doc.text(
    bill.isCancelled
      ? 'BILL (DELIVERY CANCELLED)'
      : isMaterialReceipt
        ? 'MATERIAL RECEIPT BILL'
        : 'BILL',
    pageWidth - 14,
    22,
    { align: 'right' }
  );

  doc.setDrawColor(0, 0, 0);
  doc.line(14, 36, pageWidth - 14, 36);

  // Bill To | High Aims Got / Gave | Bill No / Date
  const billDirection = getExportBillHighAimsSpec(bill);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(0, 0, 0);
  doc.text(isMaterialReceipt ? 'RECEIVED FROM' : 'BILL TO', 14, 44);
  doc.setFontSize(9.5);
  doc.setTextColor(...billDirection.rgb);
  doc.text(billDirection.label, pageWidth / 2, 44, { align: 'center' });
  doc.setFontSize(8.5);
  doc.setTextColor(0, 0, 0);
  doc.text('BILL NO.', pageWidth - 60, 44);
  doc.text('DATE', pageWidth - 60, 56);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text(bill.companyName, 14, 50);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  if (party?.phone) doc.text(party.phone, 14, 56);
  if (party?.address) doc.text(party.address, 14, 61);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  const cleanBillNoPdf = stripHashes(bill.billNo);
  doc.text(bill.isCancelled ? `${cleanBillNoPdf} (CANCELLED)` : cleanBillNoPdf, pageWidth - 14, 44, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(formatDDMMYYYY(bill.date), pageWidth - 14, 56, { align: 'right' });

  const split = splitBillItemsAndAdjustments(bill);
  const effBillAmt = bill.isCancelled ? 0 : (Number(bill.billAmount) || 0);
  const hasAttachments = Array.isArray(bill.attachments) && bill.attachments.length > 0;
  const items =
    split.glovesItems.length > 0
      ? split.glovesItems.map((it, idx) => {
          const articleName = isMaterialReceipt ? it.article : formatGloveItemName(it.article);
          return [
            idx + 1,
            it.size && it.size.toLowerCase() !== 'standard' ? `${articleName} (${it.size})` : articleName,
            (Number(it.qty) || 0) > 0 ? (Number(it.qty) || 0).toLocaleString() : '-',
            formatRs(Number(it.rate) || 0, currency),
            it.rowType === 'minus' ? `- ${formatRs(Number(it.amount) || 0, currency)}` : formatRs(Number(it.amount) || 0, currency)
          ];
        })
      : split.adjustments.length > 0 || (hasAttachments && Math.abs(effBillAmt) < 0.005)
        ? []
        : [
            [
              1,
              isMaterialReceipt
                ? (bill.description || 'Material Receipt')
                : formatGloveItemName(bill.description || 'Bill Entry'),
              (Number(bill.totalPairs) || 0) > 0 ? (Number(bill.totalPairs) || 0).toLocaleString() : '-',
              '-',
              formatRsSigned(effBillAmt, currency)
            ]
          ];

  let y = 70;
  if (items.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14, bottom: 25 },
      theme: 'grid',
      head: isMaterialReceipt
        ? [['#', 'Material / Item', 'Qty', 'Price', 'Amount']]
        : [['#', 'Gloves Item / Article', 'Qty (Pairs)', 'Price', 'Amount']],
      body: items,
      styles: {
        fontSize: 9,
        cellPadding: 3,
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
        0: { halign: 'center', cellWidth: 12 },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: data => {
        if (data.section === 'body' && data.column.index === 4) {
          const gloveRow = split.glovesItems[data.row.index];
          if (gloveRow?.rowType === 'minus') {
            data.cell.styles.textColor = [220, 38, 38];
          } else {
            const isGiveEntry = bill.entryType === 'give';
            const baseGave = bill.ledgerScope === 'local' ? isGiveEntry : !isGiveEntry;
            const isGaveSide = effBillAmt < 0 ? !baseGave : baseGave;
            data.cell.styles.textColor = isGaveSide ? [220, 38, 38] : [22, 163, 74];
          }
        }
      }
    });
    const last = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    y = (typeof last?.finalY === 'number' ? last.finalY : 120) + 6;
  } else if (hasAttachments && split.adjustments.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Attached Files: ${bill.attachments!.length} document/photo attached.`, 14, y);
    y += 8;
  }

  if (split.adjustments.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.text('Additional Adjustments (Expense / Freight / Tax / Discount)', 14, y + 2);
    autoTable(doc, {
      startY: y + 5,
      margin: { left: 14, right: 14, bottom: 25 },
      theme: 'grid',
      head: [['#', 'Type', 'Description', 'Qty / Size', '+ / -', 'Amount']],
      body: split.adjustments.map((adj, idx) => [
        idx + 1,
        adj.category,
        adj.description,
        [adj.qty ? String(adj.qty) : '', adj.size || ''].filter(Boolean).join(' / ') || '-',
        adj.sign === 'minus' ? 'MINUS (-)' : 'PLUS (+)',
        `${adj.sign === 'minus' ? '-' : '+'} ${formatRs(Math.abs(Number(adj.amount) || 0), currency)}`
      ]),
      styles: {
        fontSize: 8.5,
        cellPadding: 2.5,
        fillColor: [255, 255, 255],
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        fontStyle: 'bold'
      },
      headStyles: {
        fillColor: [245, 247, 250],
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        fontStyle: 'bold'
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        1: { cellWidth: 24 },
        4: { halign: 'center', cellWidth: 22 },
        5: { halign: 'right', cellWidth: 30 }
      }
    });
    const lastAdj = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    y = (typeof lastAdj?.finalY === 'number' ? lastAdj.finalY : y + 30) + 8;
  } else {
    y += 4;
  }

  // Requirement 10: Compact Bill Summary — zero (0) lines are hidden; Total Amount & FINAL BALANCE always visible
  const totalPlusVal = Number(bill.totalPlusAmount) || 0;
  const totalMinusVal = Number(bill.totalMinusAmount) || 0;
  const othersVal = Number(bill.othersAmount) || 0;
  const specDiscVal = Number(bill.specialDiscount) || 0;
  const advVal = Number(bill.advanceAmount) || 0;
  const expVal = Number(bill.expenseAmount) || 0;
  const cashExpVal = Number(bill.cashExpenseAmount) || 0;
  const paidAmt = bill.isCancelled ? 0 : (Number(bill.paidAmount) || 0);
  const preBalVal = Number(bill.preBalanceSnapshot) || 0;
  const netAfterAdv = effBillAmt - advVal - expVal - cashExpVal;
  const finalBalanceVal = bill.isCancelled
    ? preBalVal
    : bill.finalTotalAmount !== undefined
      ? Number(bill.finalTotalAmount) || 0
      : netAfterAdv + preBalVal - paidAmt;

  const summaryX = pageWidth - 88;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);

  if (Math.abs(totalPlusVal) >= 0.005) {
    doc.setTextColor(22, 163, 74);
    doc.text('Total Plus Amount:', summaryX, y);
    doc.text(formatRs(totalPlusVal, currency), pageWidth - 14, y, { align: 'right' });
    y += 5.5;
  }
  if (Math.abs(totalMinusVal) >= 0.005) {
    doc.setTextColor(220, 38, 38);
    doc.text('Total Minus Amount:', summaryX, y);
    doc.text(`- ${formatRs(totalMinusVal, currency)}`, pageWidth - 14, y, { align: 'right' });
    y += 5.5;
  }

  if (split.hasAnyAdjustments) {
    if (split.glovesTotalPairs > 0) {
      doc.setTextColor(0, 0, 0);
      doc.text('Total Gloves Pairs:', summaryX, y);
      doc.text(`${split.glovesTotalPairs.toLocaleString()} Pairs`, pageWidth - 14, y, { align: 'right' });
      y += 5.5;
    }
    if (Math.abs(split.glovesAmount) >= 0.005) {
      doc.setTextColor(0, 0, 0);
      doc.text('Total Gloves Amount:', summaryX, y);
      doc.text(formatRsSigned(split.glovesAmount, currency), pageWidth - 14, y, { align: 'right' });
      y += 5.5;
    }
    if (split.totalExpensePlus > 0) {
      doc.setTextColor(5, 120, 80);
      doc.text('+ Total Expenses:', summaryX, y);
      doc.text(`+ ${formatRs(split.totalExpensePlus, currency)}`, pageWidth - 14, y, { align: 'right' });
      y += 5.5;
    }
    if (split.totalFreightPlus > 0) {
      doc.setTextColor(5, 120, 80);
      doc.text('+ Total Freight:', summaryX, y);
      doc.text(`+ ${formatRs(split.totalFreightPlus, currency)}`, pageWidth - 14, y, { align: 'right' });
      y += 5.5;
    }
    if (split.totalOtherPlus > 0) {
      doc.setTextColor(5, 120, 80);
      doc.text('+ Total Tax / Other:', summaryX, y);
      doc.text(`+ ${formatRs(split.totalOtherPlus, currency)}`, pageWidth - 14, y, { align: 'right' });
      y += 5.5;
    }
    if (split.totalAdjustmentsMinus > 0) {
      doc.setTextColor(190, 18, 60);
      doc.text('- Total Minus:', summaryX, y);
      doc.text(`- ${formatRs(split.totalAdjustmentsMinus, currency)}`, pageWidth - 14, y, { align: 'right' });
      y += 5.5;
    }
  }

  if (Math.abs(othersVal) >= 0.005) {
    doc.setTextColor(5, 120, 80);
    doc.text('Others (+):', summaryX, y);
    doc.text(`+ ${formatRs(othersVal, currency)}`, pageWidth - 14, y, { align: 'right' });
    y += 5.5;
  }
  if (Math.abs(specDiscVal) >= 0.005) {
    doc.setTextColor(190, 18, 60);
    doc.text('Special Discount:', summaryX, y);
    doc.text(`- ${formatRs(specDiscVal, currency)}`, pageWidth - 14, y, { align: 'right' });
    y += 5.5;
  }

  // Always show Total Amount (even if 0 or negative)
  doc.setDrawColor(148, 163, 184);
  doc.line(summaryX, y - 1.5, pageWidth - 14, y - 1.5);
  y += 2.5;
  doc.setFontSize(10);
  doc.setTextColor(effBillAmt < 0 ? 190 : 0, effBillAmt < 0 ? 18 : 0, effBillAmt < 0 ? 60 : 0);
  doc.text('Total Amount:', summaryX, y);
  doc.text(formatRsSigned(effBillAmt, currency), pageWidth - 14, y, { align: 'right' });
  y += 6;

  doc.setFontSize(9);
  if (Math.abs(advVal) >= 0.005) {
    doc.setTextColor(190, 18, 60);
    doc.text('Advance (Deducted):', summaryX, y);
    doc.text(`- ${formatRs(advVal, currency)}`, pageWidth - 14, y, { align: 'right' });
    y += 5.5;
  }
  if (Math.abs(expVal) >= 0.005) {
    doc.setTextColor(190, 18, 60);
    doc.text('Expense:', summaryX, y);
    doc.text(`- ${formatRs(expVal, currency)}`, pageWidth - 14, y, { align: 'right' });
    y += 5.5;
  }
  if (Math.abs(cashExpVal) >= 0.005) {
    doc.setTextColor(190, 18, 60);
    doc.text('Cash Expense:', summaryX, y);
    doc.text(`- ${formatRs(cashExpVal, currency)}`, pageWidth - 14, y, { align: 'right' });
    y += 5.5;
  }
  if (Math.abs(preBalVal) >= 0.005) {
    doc.setTextColor(0, 0, 0);
    doc.text('Previous Balance:', summaryX, y);
    doc.text(formatRsSigned(preBalVal, currency), pageWidth - 14, y, { align: 'right' });
    y += 5.5;
  }
  if (Math.abs(paidAmt) >= 0.005) {
    doc.setTextColor(22, 163, 74);
    doc.text('Paid Amount:', summaryX, y);
    doc.text(`- ${formatRs(paidAmt, currency)}`, pageWidth - 14, y, { align: 'right' });
    y += 5.5;
  }

  doc.setDrawColor(0, 0, 0);
  doc.line(summaryX, y - 1.5, pageWidth - 14, y - 1.5);
  y += 3;
  doc.setFontSize(11);
  if (Math.abs(finalBalanceVal) < 0.005) {
    doc.setTextColor(100, 116, 139);
  } else if (finalBalanceVal > 0) {
    doc.setTextColor(220, 38, 38);
  } else {
    doc.setTextColor(22, 163, 74);
  }
  doc.text('FINAL BALANCE:', summaryX, y);
  doc.text(formatRsSigned(finalBalanceVal, currency), pageWidth - 14, y, { align: 'right' });

  if (bill.description || bill.orderNo) {
    y += 12;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.text('Details:', 14, y);
    const detailsText = [
      bill.orderNo ? `Order: ${bill.orderNo}` : '',
      formatGloveItemName(bill.description || '')
    ]
      .filter(Boolean)
      .join(' • ');
    doc.text(detailsText, 14, y + 5, { maxWidth: pageWidth - 28 });
  }

  const slug = (bill.billNo || 'bill').replace(/[^a-z0-9_-]+/gi, '-');
  return {
    doc,
    fileName: `bill-${slug}.pdf`,
    title: `Bill No. ${stripHashes(bill.billNo)} — ${bill.companyName}`
  };
};

export const downloadExportBillPdf = (params: {
  bill: ExportBill;
  party?: Party | null;
  settings: FactorySettings;
}) => {
  const { doc, fileName, title } = buildExportBillPdfDoc(params);
  openPdfInViewer(doc, fileName, { title });
};

export const shareExportBillPdf = async (params: {
  bill: ExportBill;
  party?: Party | null;
  settings: FactorySettings;
}) => {
  const { doc, fileName, title } = buildExportBillPdfDoc(params);
  return sharePdfDocument(doc, fileName, title);
};

export const downloadAllExportBillsPdf = (params: {
  bills: ExportBill[];
  settings: FactorySettings;
}) => {
  const { bills, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';

  drawWhiteHeader(doc, sellerName, 'Total Bills Ki List PDF');

  const activeBills = bills.filter(b => !b.isCancelled);
  const totalAmount = activeBills.reduce((s, b) => s + (Number(b.billAmount) || 0), 0);
  const totalPairs = activeBills.reduce((s, b) => s + (Number(b.totalPairs) || 0), 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(0, 0, 0);
  doc.text(
    `Active Bills: ${activeBills.length} (Total ${bills.length})  |  Total Qty: ${totalPairs.toLocaleString()} Pairs  |  Total Amount: ${formatRs(totalAmount, currency)}`,
    14,
    36
  );
  doc.setFontSize(8.5);
  doc.text(`Generated: ${formatKhataDateTime(new Date().toISOString(), new Date())}`, 14, 42);

  autoTable(doc, {
    startY: 47,
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    head: [['#', 'Date', 'Bill No', 'Party', 'Items / Description', 'Pairs', 'Bill Amount', 'Status']],
    body: bills.map((b, idx) => {
      const desc =
        b.items && b.items.length > 0
          ? b.items.map(it => formatGloveItemName(it.article)).join(', ')
          : formatGloveItemName(b.description || '-');
      return [
        idx + 1,
        formatDDMMYYYY(b.date),
        stripHashes(b.billNo),
        b.companyName,
        b.isCancelled ? `${desc} [DELIVERY CANCELLED]` : desc,
        b.isCancelled ? '0' : ((Number(b.totalPairs) || 0) > 0 ? (Number(b.totalPairs) || 0).toLocaleString() : '-'),
        formatRs(b.isCancelled ? 0 : (Number(b.billAmount) || 0), currency),
        b.isCancelled ? 'DELIVERY CANCELLED' : (b.status || 'Unpaid')
      ];
    }),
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
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: data => {
      if (data.section === 'body' && data.column.index === 6) {
        const b = bills[data.row.index];
        if (b) {
          if (b.isCancelled) {
            data.cell.styles.textColor = [190, 18, 60];
          } else {
            const isGiveEntry = b.entryType === 'give';
            const baseGave = b.ledgerScope === 'local' ? isGiveEntry : !isGiveEntry;
            const isGaveSide = (Number(b.billAmount) || 0) < 0 ? !baseGave : baseGave;
            data.cell.styles.textColor = isGaveSide ? [220, 38, 38] : [22, 163, 74];
          }
        }
      }
    }
  });

  openPdfInViewer(doc, 'total-export-bills-list.pdf', {
    title: 'All Bills List'
  });
};

export const downloadExportStockPdf = (params: {
  items: Array<{
    name: string;
    category?: string;
    size?: string;
    qty: number;
    unit?: string;
  }>;
  settings: FactorySettings;
}) => {
  const { items, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const sellerName = getExportSellerName(settings.factoryName);

  drawWhiteHeader(doc, sellerName, 'Stock Ki PDF');

  const totalQty = items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(0, 0, 0);
  doc.text(`Total Articles: ${items.length}  |  Total Stock Qty: ${totalQty.toLocaleString()} Pairs`, 14, 36);
  doc.setFontSize(8.5);
  doc.text(`Generated: ${formatKhataDateTime(new Date().toISOString(), new Date())}`, 14, 42);

  autoTable(doc, {
    startY: 47,
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    head: [['#', 'Item / Article Name', 'Category', 'Size', 'Available Qty', 'Unit']],
    body: items.map((it, idx) => [
      idx + 1,
      formatGloveItemName(it.name),
      it.category || '-',
      it.size || 'Standard',
      (Number(it.qty) || 0).toLocaleString(),
      it.unit || 'Pairs'
    ]),
    styles: {
      fontSize: 8.5,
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
      0: { halign: 'center', cellWidth: 10 },
      4: { halign: 'right', fontStyle: 'bold' }
    }
  });

  openPdfInViewer(doc, 'export-stock-report.pdf', {
    title: 'Stock Summary Report'
  });
};

export const downloadExportPaymentsPdf = (params: {
  transactions: PartyTransaction[];
  parties: Party[];
  settings: FactorySettings;
}) => {
  const { transactions, parties, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';

  drawWhiteHeader(doc, sellerName, 'Payment Ki PDF');

  const partyNameById = new Map(parties.map(p => [p.id, p.name]));
  const totalGave = transactions.filter(t => t.type === 'debit').reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const totalGot = transactions.filter(t => t.type === 'credit').reduce((s, t) => s + (Number(t.amount) || 0), 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  let px = 14;
  const entrySeg = `Entries: ${transactions.length}  |  `;
  doc.setTextColor(15, 23, 42);
  doc.text(entrySeg, px, 36);
  px += doc.getTextWidth(entrySeg);
  const gaveSeg = `Total You Gave: ${formatRs(totalGave, currency)}`;
  doc.setTextColor(...YOU_GAVE_RGB);
  doc.text(gaveSeg, px, 36);
  px += doc.getTextWidth(gaveSeg);
  doc.setTextColor(71, 85, 105);
  doc.text('  |  ', px, 36);
  px += doc.getTextWidth('  |  ');
  doc.setTextColor(...YOU_GOT_RGB);
  doc.text(`Total You Got: ${formatRs(totalGot, currency)}`, px, 36);
  doc.setFontSize(8.5);
  doc.text(`Generated: ${formatKhataDateTime(new Date().toISOString(), new Date())}`, 14, 42);

  autoTable(doc, {
    startY: 47,
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    head: [['#', 'Date & Time', 'Bill No.', 'Party Name', 'Type', 'Details', 'Amount']],
    body: transactions.map((t, idx) => [
      idx + 1,
      formatKhataDateTime(t.date, t.createdAt),
      stripHashes(t.billNo) || '-',
      t.partyName || partyNameById.get(t.partyId) || '-',
      t.type === 'debit' ? 'You Gave' : 'You Got',
      sanitizeLedgerText(formatGloveItemName(t.description || '-'), '-'),
      formatRs(Number(t.amount) || 0, currency)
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
      6: { halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: data => {
      if (data.section === 'body' && (data.column.index === 4 || data.column.index === 6)) {
        const tx = transactions[data.row.index];
        if (tx) {
          data.cell.styles.textColor = tx.type === 'debit' ? [220, 38, 38] : [22, 163, 74];
        }
      }
    }
  });

  openPdfInViewer(doc, 'export-payments-report.pdf', {
    title: 'Payments Summary Report'
  });
};

export const mapReceiveBillToExportBill = (rb: ReceiveBill): ExportBill => ({
  id: rb.id,
  billNo: rb.billNo,
  date: rb.date,
  partyId: rb.partyId,
  companyName: rb.partyName || 'Supplier',
  orderId: rb.orderId || '',
  orderNo: rb.orderNo || '',
  entryMode: rb.entryMode || 'manual',
  entryType: 'give',
  entryKind: rb.entryKind || 'bill',
  billCategory: 'material_receipt',
  ledgerScope: rb.ledgerScope,
  items: rb.items,
  adjustments: rb.adjustments,
  glovesAmount: rb.subTotal,
  totalPairs: rb.totalPairs || rb.qty || 0,
  subTotal: rb.subTotal,
  advanceAmount: rb.advanceLedgerCutAmount,
  billAmount: rb.amount,
  paidAmount: rb.paidAmount ?? (rb.status === 'paid' ? rb.amount : 0),
  status: rb.status || 'unpaid',
  isDispatched: false,
  dispatchedOn: '',
  attachments: rb.attachments,
  description: rb.description,
  createdAt: rb.createdAt,
  updatedAt: rb.updatedAt
});

export const downloadReceiveBillPdf = (params: {
  bill: ReceiveBill;
  party?: Party | null;
  settings: FactorySettings;
}) => {
  return downloadExportBillPdf({
    bill: mapReceiveBillToExportBill(params.bill),
    party: params.party,
    settings: params.settings
  });
};

export const shareReceiveBillPdf = async (params: {
  bill: ReceiveBill;
  party?: Party | null;
  settings: FactorySettings;
}) => {
  return shareExportBillPdf({
    bill: mapReceiveBillToExportBill(params.bill),
    party: params.party,
    settings: params.settings
  });
};

