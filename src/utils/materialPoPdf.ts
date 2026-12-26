import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { MaterialPurchaseOrder, Party } from '../types/factory';
import { FactorySettings } from '../data/initialFactoryData';
import { formatDDMMYYYY, getExportSellerName } from './exportLedgerPdf';
import { openPdfInViewer } from './pdfViewerBus';
import { getMaterialPOStatusLabel, PendingMaterialSupplierGroup, roundMoney } from './materialPoCalculations';

const fmtRs = (amount: number, currency = 'Rs.'): string => {
  const num = Number(amount) || 0;
  return `${currency} ${Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

export const openMaterialPOPdf = (
  po: MaterialPurchaseOrder,
  supplierParty: Party | undefined,
  settings: FactorySettings
) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';

  // Top Header Box
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.rect(10, 10, pageWidth - 20, 24, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(sellerName, 14, 18.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const addressLine = [settings.address, settings.city].filter(Boolean).join(', ');
  if (addressLine) doc.text(addressLine, 14, 24);
  const contactLine = [settings.phone ? `Phone: ${settings.phone}` : '', settings.email || ''].filter(Boolean).join('  |  ');
  if (contactLine) doc.text(contactLine, 14, 29);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(30, 64, 175);
  doc.text('PURCHASE ORDER', pageWidth - 14, 20, { align: 'right' });

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`PO No: ${po.poNo}`, pageWidth - 14, 26.5, { align: 'right' });
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Status: ${getMaterialPOStatusLabel(po.status)}`, pageWidth - 14, 31.2, { align: 'right' });

  // Supplier & Dates Block
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.setFillColor(248, 250, 252);
  doc.rect(10, 38, (pageWidth - 24) / 2, 22, 'FD');
  doc.rect(14 + (pageWidth - 24) / 2, 38, (pageWidth - 24) / 2, 22, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('SUPPLIER / VENDOR', 14, 43.5);
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(po.supplierName || '-', 14, 49.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  if (supplierParty?.phone) doc.text(`Phone: ${supplierParty.phone}`, 14, 54);
  if (supplierParty?.address) doc.text(supplierParty.address, 14, 58, { maxWidth: (pageWidth - 36) / 2 });

  const rightX = 18 + (pageWidth - 24) / 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('ORDER DETAILS', rightX, 43.5);
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`PO Date: ${formatDDMMYYYY(po.poDate)}`, rightX, 49.5);
  doc.text(`Expected Delivery: ${po.expectedDeliveryDate ? formatDDMMYYYY(po.expectedDeliveryDate) : '-'}`, rightX, 55);

  // Items Table
  autoTable(doc, {
    startY: 65,
    margin: { left: 10, right: 10, bottom: 20 },
    theme: 'grid',
    head: [['#', 'Category', 'Item & Specification', 'Qty', 'Unit', 'Rate (Rs.)', 'Amount (Rs.)']],
    body: (po.items || []).map((item, idx) => [
      String(idx + 1),
      item.category,
      item.name,
      Number(item.qtyOrdered || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }),
      item.unit,
      fmtRs(item.rate, currency),
      fmtRs(item.amount, currency)
    ]),
    styles: {
      fontSize: 9,
      cellPadding: 2.6,
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184]
    },
    headStyles: {
      fillColor: [30, 64, 175],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.8
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { cellWidth: 26 },
      3: { halign: 'right', cellWidth: 18 },
      4: { halign: 'center', cellWidth: 22 },
      5: { halign: 'right', cellWidth: 28 },
      6: { halign: 'right', cellWidth: 30, fontStyle: 'bold' }
    }
  });

  const lastTable = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
  let y = (typeof lastTable?.finalY === 'number' ? lastTable.finalY : 120) + 6;

  // Guard against page overflow for totals + notes + signature
  if (y > 225) {
    doc.addPage();
    y = 18;
  }

  // Notes (left) and Totals Box (right)
  const totalsWidth = 82;
  const totalsX = pageWidth - 10 - totalsWidth;
  const balance = roundMoney((Number(po.grandTotal) || 0) - (Number(po.advancePaid) || 0));

  if (po.notes?.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('NOTES / INSTRUCTIONS:', 10, y + 4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(po.notes.trim(), 10, y + 9.5, { maxWidth: totalsX - 18 });
  }

  const drawTotalRow = (label: string, value: string, bold = false, color: [number, number, number] = [15, 23, 42]) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 10 : 9);
    doc.setTextColor(...color);
    doc.text(label, totalsX + 3, y + 4.5);
    doc.text(value, pageWidth - 13, y + 4.5, { align: 'right' });
    y += 6.5;
  };

  const boxStartY = y;
  drawTotalRow('Subtotal:', fmtRs(po.subtotal, currency));
  drawTotalRow('Discount:', `- ${fmtRs(po.discount, currency)}`, false, po.discount > 0 ? [220, 38, 38] : [71, 85, 105]);
  drawTotalRow('Delivery Charges:', fmtRs(po.deliveryCharges, currency));
  doc.setDrawColor(148, 163, 184);
  doc.line(totalsX + 2, y - 0.5, pageWidth - 12, y - 0.5);
  y += 1.5;
  drawTotalRow('Grand Total:', fmtRs(po.grandTotal, currency), true, [30, 64, 175]);
  drawTotalRow('Advance Paid:', fmtRs(po.advancePaid, currency), false, po.advancePaid > 0 ? [22, 163, 74] : [71, 85, 105]);
  doc.setDrawColor(15, 23, 42);
  doc.line(totalsX + 2, y - 0.5, pageWidth - 12, y - 0.5);
  y += 1.5;
  drawTotalRow(
    'Balance:',
    balance < 0 ? `- ${fmtRs(Math.abs(balance), currency)}` : fmtRs(balance, currency),
    true,
    balance > 0 ? [22, 163, 74] : balance < 0 ? [220, 38, 38] : [100, 116, 139]
  );

  doc.setDrawColor(203, 213, 225);
  doc.rect(totalsX, boxStartY, totalsWidth, y - boxStartY + 1.5, 'S');

  // Signatures
  const sigY = Math.max(y + 24, 260);
  if (sigY < 282) {
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.3);
    doc.line(14, sigY, 74, sigY);
    doc.line(pageWidth - 74, sigY, pageWidth - 14, sigY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Prepared By / Authorized Sign', 14, sigY + 5);
    doc.text('Supplier Confirmation / Sign', pageWidth - 14, sigY + 5, { align: 'right' });
  }

  const slug = (po.poNo || 'po').replace(/[^a-z0-9_-]+/gi, '-');
  openPdfInViewer(doc, `purchase-order-${slug}.pdf`, {
    title: `PURCHASE ORDER — ${po.poNo} (${po.supplierName})`
  });
};

export const openPendingMaterialReportPdf = (
  groups: PendingMaterialSupplierGroup[],
  settings: FactorySettings
) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const sellerName = getExportSellerName(settings.factoryName);
  const currency = settings.currency || 'Rs.';

  const totalPendingItems = groups.reduce((s, g) => s + g.items.length, 0);
  const grandTotalPendingValue = roundMoney(groups.reduce((s, g) => s + g.totalPendingValue, 0));

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.rect(10, 10, pageWidth - 20, 18, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(sellerName, 14, 21);
  doc.setFontSize(11);
  doc.setTextColor(30, 64, 175);
  doc.text('PENDING MATERIAL REPORT', pageWidth - 14, 21, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Date: ${formatDDMMYYYY(new Date().toISOString())}  |  Suppliers: ${groups.length}  |  Pending Items: ${totalPendingItems}  |  Total Pending Value: ${fmtRs(grandTotalPendingValue, currency)}`,
    10,
    34
  );

  let startY = 39;

  if (groups.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text('All purchase orders are completed. No pending material found.', 10, 50);
  } else {
    for (const group of groups) {
      if (startY > 245) {
        doc.addPage();
        startY = 16;
      }

      doc.setFillColor(239, 246, 255);
      doc.setDrawColor(191, 219, 254);
      doc.rect(10, startY, pageWidth - 20, 8, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 58, 138);
      doc.text(`${group.supplierName} (${group.items.length} item${group.items.length === 1 ? '' : 's'})`, 13, startY + 5.4);
      doc.text(`Pending: ${fmtRs(group.totalPendingValue, currency)}`, pageWidth - 13, startY + 5.4, { align: 'right' });

      autoTable(doc, {
        startY: startY + 8,
        margin: { left: 10, right: 10, bottom: 14 },
        theme: 'grid',
        head: [['PO No.', 'Category', 'Item & Specification', 'Ordered', 'Received', 'Pending Qty', 'Expected', 'Value (Rs.)']],
        body: group.items.map(it => [
          it.poNo,
          it.category,
          it.itemName,
          `${it.qtyOrdered.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${it.unit}`,
          `${it.qtyReceived.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${it.unit}`,
          `${it.qtyPending.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${it.unit}`,
          it.expectedDeliveryDate ? formatDDMMYYYY(it.expectedDeliveryDate) : '-',
          fmtRs(it.pendingValue, currency)
        ]),
        styles: {
          fontSize: 7.8,
          cellPadding: 2,
          textColor: [15, 23, 42],
          lineColor: [148, 163, 184]
        },
        headStyles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold'
        },
        columnStyles: {
          0: { cellWidth: 18, fontStyle: 'bold' },
          1: { cellWidth: 22 },
          3: { halign: 'right', cellWidth: 20 },
          4: { halign: 'right', cellWidth: 20 },
          5: { halign: 'right', cellWidth: 22, fontStyle: 'bold', textColor: [234, 88, 12] },
          6: { halign: 'center', cellWidth: 19 },
          7: { halign: 'right', cellWidth: 24, fontStyle: 'bold' }
        }
      });

      const lastTable = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
      startY = (typeof lastTable?.finalY === 'number' ? lastTable.finalY : startY + 28) + 6;
    }
  }

  openPdfInViewer(doc, 'pending-material-report.pdf', {
    title: 'PENDING MATERIAL REPORT'
  });
};
