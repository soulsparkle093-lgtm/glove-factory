import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CustomerOrder, DeliveryHistoryEntry } from '../types/factory';
import { formatDate } from './factoryFormatters';
import { openPdfInViewer } from './pdfViewerBus';

export interface GatePassSlipItemRow {
  gpOrReturnNo: string;
  date: string;
  article: string;
  size: string;
  qty: number;
  party: string;
  vehicleNo: string;
  driverName: string;
  status: string;
}

export interface GatePassPdfSummaryMetrics {
  ordered: number;
  cuttingReceived: number;
  netDelivered: number;
  balanceRemainingToSend: number;
  extraCutting: number;
  billed: number;
}

export interface GatePassPdfInput {
  passNo: string;
  passDate: string;
  partyName: string;
  billNo?: string;
  vehicleNo?: string;
  driverName?: string;
  biltyNo?: string;
  notes?: string;
  isReturn?: boolean;
  items: Array<{
    article: string;
    size: string;
    quantity: number;
    entry?: DeliveryHistoryEntry;
  }>;
  order: CustomerOrder;
  factoryName?: string;
  factoryAddress?: string;
  factoryPhone?: string;
  summary?: GatePassPdfSummaryMetrics;
}

const sanitizeFilePart = (val: string) =>
  (val || 'NA')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'NA';

export function downloadGatePassPdfSlip(input: GatePassPdfInput): string {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;

  const gpNoDisplay = input.passNo?.trim() || 'GP-1';
  const orderNoDisplay = input.order.orderNo || 'Order';
  const partyDisplay = input.partyName || input.order.customerName || 'Party';
  const isReturn = Boolean(input.isReturn);
  const factoryHeader = (input.factoryName || 'HIGH AIMS ENTERPRISES').trim().toUpperCase();

  // Outer clean border for formal single-pass Gate Pass Slip
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.rect(margin - 3, margin - 3, pageW - (margin - 3) * 2, pageH - (margin - 3) * 2);

  // Header matching Print Slip 1:1
  let y = margin + 4;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(factoryHeader, pageW / 2, y, { align: 'center' });

  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Manufacturers & Exporters of High Quality Leather Gloves', pageW / 2, y, { align: 'center' });

  if (input.factoryAddress || input.factoryPhone) {
    y += 4;
    const subLine = [input.factoryAddress, input.factoryPhone ? `Ph: ${input.factoryPhone}` : '']
      .filter(Boolean)
      .join('  |  ');
    doc.setFontSize(7.8);
    doc.text(subLine, pageW / 2, y, { align: 'center' });
  }

  // OUTWARD GATE PASS / INWARD RETURN GATE PASS badge
  y += 4.5;
  const badgeLabel = isReturn ? 'INWARD RETURN GATE PASS - GOODS RETURNED' : 'OUTWARD GATE PASS';
  const badgeW = isReturn ? 92 : 56;
  doc.setFillColor(isReturn ? 194 : 15, isReturn ? 65 : 23, isReturn ? 12 : 42);
  doc.roundedRect(pageW / 2 - badgeW / 2, y, badgeW, 7, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text(badgeLabel, pageW / 2, y + 4.8, { align: 'center' });

  y += 10;
  doc.setDrawColor(isReturn ? 194 : 15, isReturn ? 65 : 23, isReturn ? 12 : 42);
  doc.setLineWidth(0.6);
  doc.line(margin, y, pageW - margin, y);

  y += 5;

  // Single Gate Pass Metadata Box
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(isReturn ? 255 : 248, isReturn ? 247 : 250, isReturn ? 237 : 252);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, pageW - margin * 2, 28, 2, 2, 'FD');

  const leftColX = margin + 4;
  const rightColX = pageW - margin - 4;

  // Row 1
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(isReturn ? 'RETURN SLIP NUMBER' : 'GATE PASS NUMBER', leftColX, y + 5.5);
  doc.text(isReturn ? 'DATE RETURNED' : 'DATE OF OUTWARD', rightColX, y + 5.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(isReturn ? 194 : 4, isReturn ? 65 : 120, isReturn ? 12 : 87);
  doc.text(gpNoDisplay, leftColX, y + 10.2);
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(formatDate(input.passDate) || input.passDate || '-', rightColX, y + 10.2, { align: 'right' });

  // Row 2
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('CUSTOMER / PARTY NAME', leftColX, y + 15);
  doc.text(isReturn ? 'RETURN REASON' : 'DELIVERY / BILL NO.', rightColX, y + 15, { align: 'right' });

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(partyDisplay, leftColX, y + 19.2);
  doc.setTextColor(isReturn ? 194 : 29, isReturn ? 65 : 78, isReturn ? 12 : 216);
  doc.text(
    isReturn ? (input.notes?.trim() ? input.notes.trim().slice(0, 32) : 'Goods Returned') : (input.billNo?.trim() || '-'),
    rightColX,
    y + 19.2,
    { align: 'right' }
  );

  // Row 3
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('CUSTOMER ORDER REFERENCE', leftColX, y + 23.5);
  doc.text('TRANSPORT RECEIPT / REF NO.', rightColX, y + 23.5, { align: 'right' });

  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text(`#${orderNoDisplay}`, leftColX + 46, y + 23.5);
  doc.text(input.biltyNo?.trim() || '-', rightColX - 48, y + 23.5, { align: 'right' });

  y += 34;

  // Clean 4-column table matching Print Slip 1:1 (THIS SINGLE GATE PASS ONLY)
  const tableRows = input.items.map((item, index) => {
    const qtyVal = Math.abs(Number(item.quantity) || 0);
    return [
      index + 1,
      item.article || '-',
      item.size || 'Standard',
      `${qtyVal.toLocaleString()} Pairs`
    ];
  });

  if (tableRows.length === 0) {
    tableRows.push([1, '-', '-', '0 Pairs']);
  }

  const totalDispatchQty = input.items.reduce((s, it) => s + Math.abs(Number(it.quantity) || 0), 0);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['#', 'Article Description', 'Size', 'Quantity (Pairs)']],
    body: tableRows,
    foot: [[
      '',
      '',
      isReturn ? 'TOTAL QUANTITY RETURNED:' : 'TOTAL QUANTITY DISPATCHED:',
      `${totalDispatchQty.toLocaleString()} Pairs`
    ]],
    theme: 'grid',
    styles: {
      fontSize: 9,
      cellPadding: 3.2,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.25
    },
    headStyles: {
      fillColor: isReturn ? [194, 65, 12] : [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5
    },
    footStyles: {
      fillColor: isReturn ? [255, 247, 237] : [241, 245, 249],
      textColor: isReturn ? [154, 52, 18] : [6, 95, 70],
      fontStyle: 'bold',
      fontSize: 9.5
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      1: { fontStyle: 'bold' },
      2: { halign: 'center', cellWidth: 32 },
      3: { halign: 'right', fontStyle: 'bold', cellWidth: 46 }
    }
  });

  let nextY = ((doc as any).lastAutoTable?.finalY || y + 32) + 8;

  // Vehicle & Driver box matching Print Slip
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, nextY, pageW - margin * 2, 16, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('VEHICLE / TRUCK NO.', margin + 4, nextY + 5.5);
  doc.text('DRIVER NAME', pageW / 2 + 4, nextY + 5.5);

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(input.vehicleNo?.trim() || '-', margin + 4, nextY + 11.5);
  doc.text(input.driverName?.trim() || '-', pageW / 2 + 4, nextY + 11.5);

  nextY += 20;

  if (input.notes?.trim()) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(`Notes: ${input.notes.trim()}`, margin, nextY, { maxWidth: pageW - margin * 2 });
    nextY += 8;
  }

  // 3 Signature Lines matching Print Slip 1:1
  const sigY = Math.max(nextY + 20, pageH - 42);
  const usableW = pageW - margin * 2;
  const colW = usableW / 3;
  const labels = isReturn
    ? [
        { title: 'Returned By / Customer Rep', sub: 'Return Handover' },
        { title: 'Checked By / QC Inspector', sub: 'Inspection Verification' },
        { title: 'Received By Store Incharge', sub: 'Inward Stock Entry' }
      ]
    : [
        { title: 'Prepared By / Store Incharge', sub: 'Factory Store' },
        { title: 'Driver / Carrier Signature', sub: 'Goods Received in Good Condition' },
        { title: 'Gate Security Incharge', sub: 'Outward Verification' }
      ];

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  labels.forEach((lbl, i) => {
    const centerX = margin + colW * i + colW / 2;
    const lineHalf = colW * 0.4;
    doc.line(centerX - lineHalf, sigY, centerX + lineHalf, sigY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(lbl.title, centerX, sigY + 4.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(lbl.sub, centerX, sigY + 8.5, { align: 'center' });
  });

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Order #${orderNoDisplay}  •  Single Gate Pass Slip`, margin, pageH - 12);
  doc.text('Computer generated Gate Pass Slip', pageW - margin, pageH - 12, { align: 'right' });

  const fileName = `GatePass-${sanitizeFilePart(gpNoDisplay)}-${sanitizeFilePart(partyDisplay)}.pdf`;
  openPdfInViewer(doc, fileName, {
    title: `${isReturn ? 'Return Slip' : 'Gate Pass'} ${gpNoDisplay} — ${partyDisplay}`
  });
  return fileName;
}
