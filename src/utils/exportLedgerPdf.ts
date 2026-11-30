import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ExportBill, Party } from '../types/factory';
import { FactorySettings } from '../data/initialFactoryData';

export const formatDDMMYYYY = (dateStr?: string): string => {
  if (!dateStr || dateStr === '-') return '-';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
};

export const formatKhataDateTime = (dateStr?: string, timestampStr?: string): string => {
  const baseDate = dateStr && dateStr !== '-' ? dateStr.slice(0, 10) : (timestampStr ? timestampStr.slice(0, 10) : '');
  if (!baseDate) return '-';

  const parsedDate = new Date(`${baseDate}T12:00:00`);
  if (Number.isNaN(parsedDate.getTime())) return baseDate;

  const weekday = parsedDate.toLocaleDateString('en-US', { weekday: 'short' });
  const day = String(parsedDate.getDate()).padStart(2, '0');
  const month = parsedDate.toLocaleDateString('en-US', { month: 'short' });
  const yr = String(parsedDate.getFullYear()).slice(-2);

  let timePart = '';
  if (timestampStr) {
    const ts = new Date(timestampStr);
    if (!Number.isNaN(ts.getTime())) {
      const hh = ts.getHours();
      const mm = String(ts.getMinutes()).padStart(2, '0');
      const ampm = hh >= 12 ? 'PM' : 'AM';
      const h12 = hh % 12 === 0 ? 12 : hh % 12;
      timePart = ` - ${String(h12).padStart(2, '0')}:${mm} ${ampm}`;
    }
  }

  return `${weekday}, ${day} ${month} ${yr}${timePart}`;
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
  return `${currency} ${Math.abs(num).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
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
  settings: FactorySettings;
}) => {
  const { tabLabel, rows, netTotal, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';

  doc.setFillColor(37, 99, 235);
  doc.rect(14, 12, pageWidth - 28, 16, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text(sellerName, 18, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Export Ledger — PARTY (${tabLabel})`, pageWidth - 18, 20, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Net Summary (${tabLabel}): ${formatRs(netTotal, currency)} (${netTotal >= 0 ? 'You will get' : 'You will give'})`,
    14,
    36
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Generated: ${new Date().toLocaleString()} • Total Parties: ${rows.length}`, 14, 42);

  autoTable(doc, {
    startY: 47,
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    head: [['#', 'Party Name', 'Category', 'Last Activity', 'You Gave', 'You Got', 'Balance', 'Status']],
    body: rows.map((r, idx) => [
      idx + 1,
      r.party.name,
      r.categoryLabel,
      formatKhataDateTime(r.lastActivity.slice(0, 10), r.lastActivity),
      formatRs(r.totalBill, currency),
      formatRs(r.totalReceived, currency),
      formatRs(r.balanceDue, currency),
      r.balanceDue > 0 ? "You'll Get" : r.balanceDue < 0 ? "You'll Give" : 'Settled'
    ]),
    styles: { fontSize: 8, cellPadding: 2.5, textColor: [30, 41, 59], lineColor: [226, 232, 240] },
    headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' }
    }
  });

  const slug = tabLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`export-ledger-parties-${slug}.pdf`);
};

export const downloadExportPartyKhataPdf = (params: {
  party: Party;
  rows: Array<{
    date: string;
    createdAt?: string;
    billNo: string;
    description: string;
    billAmount: number;
    paymentReceived: number;
    balance: number;
  }>;
  settings: FactorySettings;
}) => {
  const { party, rows, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';

  doc.setFillColor(37, 99, 235);
  doc.rect(14, 12, pageWidth - 28, 16, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text(sellerName, 18, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Party Khata Statement', pageWidth - 18, 20, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`Party: ${party.name}`, 14, 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Phone: ${party.phone || '-'}  |  Address: ${party.address || '-'}`, 14, 42);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(party.currentBalance >= 0 ? 5 : 220, party.currentBalance >= 0 ? 150 : 38, party.currentBalance >= 0 ? 105 : 38);
  doc.text(
    `${formatRs(party.currentBalance, currency)} (${party.currentBalance >= 0 ? 'You will get' : 'You will give'})`,
    pageWidth - 14,
    36,
    { align: 'right' }
  );

  // Chronological oldest->newest for clean statement printing
  const chronological = [...rows].reverse();

  autoTable(doc, {
    startY: 48,
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    head: [['Date & Time', 'Entries', 'You Gave', 'You Got', 'Balance']],
    body: chronological.map(r => [
      r.date !== '-' ? formatKhataDateTime(r.date, r.createdAt) : '-',
      r.billNo !== '-' ? `${r.billNo} — ${r.description}` : r.description,
      r.billAmount > 0 ? formatRs(r.billAmount, currency) : '-',
      r.paymentReceived > 0 ? formatRs(r.paymentReceived, currency) : '-',
      `${formatRs(r.balance, currency)} ${r.balance > 0 ? 'Dr' : r.balance < 0 ? 'Cr' : ''}`
    ]),
    styles: { fontSize: 8, cellPadding: 2.5, textColor: [30, 41, 59], lineColor: [226, 232, 240] },
    headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: 'bold' },
    columnStyles: {
      2: { halign: 'right', textColor: [220, 38, 38] },
      3: { halign: 'right', textColor: [5, 150, 105] },
      4: { halign: 'right', fontStyle: 'bold' }
    }
  });

  const slug = party.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`${slug}-khata-report.pdf`);
};

export const downloadExportBillPdf = (params: {
  bill: ExportBill;
  party?: Party | null;
  settings: FactorySettings;
}) => {
  const { bill, party, settings } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';

  // Clean White PDF Invoice matching Page 4 layout
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text(sellerName, 14, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const sellerAddress = [settings.address, settings.city].filter(Boolean).join(', ');
  if (settings.phone) doc.text(`Phone: ${settings.phone}`, 14, 26);
  if (sellerAddress) doc.text(sellerAddress, 14, 31);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(37, 99, 235);
  doc.text('Bill', pageWidth - 14, 22, { align: 'right' });

  doc.setDrawColor(203, 213, 225);
  doc.line(14, 36, pageWidth - 14, 36);

  // Bill To & Bill No / Date
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('BILL TO', 14, 44);
  doc.text('BILL NO.', pageWidth - 60, 44);
  doc.text('DATE', pageWidth - 60, 56);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(bill.companyName, 14, 50);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  if (party?.phone) doc.text(party.phone, 14, 56);
  if (party?.address) doc.text(party.address, 14, 61);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(bill.billNo, pageWidth - 14, 44, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(formatDDMMYYYY(bill.date), pageWidth - 14, 56, { align: 'right' });

  const items = bill.items && bill.items.length > 0
    ? bill.items.map((it, idx) => [
        idx + 1,
        it.size && it.size.toLowerCase() !== 'standard' ? `${it.article} (${it.size})` : it.article,
        (Number(it.qty) || 0).toLocaleString(),
        formatRs(Number(it.rate) || 0, currency),
        formatRs(Number(it.amount) || 0, currency)
      ])
    : [[
        1,
        bill.description || 'Export Gloves',
        (Number(bill.totalPairs) || 0).toLocaleString(),
        '-',
        formatRs(bill.billAmount, currency)
      ]];

  autoTable(doc, {
    startY: 70,
    margin: { left: 14, right: 14, bottom: 25 },
    theme: 'grid',
    head: [['#', 'Name', 'Qty', 'Price', 'Amount']],
    body: items,
    styles: { fontSize: 9, cellPadding: 3, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' }
    }
  });

  const last = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
  let y = (typeof last?.finalY === 'number' ? last.finalY : 120) + 10;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Total', pageWidth - 65, y);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(formatRs(bill.billAmount, currency), pageWidth - 14, y, { align: 'right' });

  y += 7;
  doc.setDrawColor(203, 213, 225);
  doc.line(pageWidth - 70, y - 4, pageWidth - 14, y - 4);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Grand Total', pageWidth - 65, y + 2);
  doc.setTextColor(37, 99, 235);
  doc.text(formatRs(bill.billAmount, currency), pageWidth - 14, y + 2, { align: 'right' });

  if (bill.description || bill.orderNo) {
    y += 14;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text('Details:', 14, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    const detailsText = [
      bill.orderNo ? `Order: ${bill.orderNo}` : '',
      bill.description || ''
    ].filter(Boolean).join(' • ');
    doc.text(detailsText, 14, y + 5, { maxWidth: pageWidth - 28 });
  }

  const slug = (bill.billNo || 'bill').replace(/[^a-z0-9_-]+/gi, '-');
  doc.save(`bill-${slug}.pdf`);
};
