import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CustomerOrder, ExportBill, StitchingHistoryEntry, StitchingOrder } from '../types/factory';
import { formatDate } from './factoryFormatters';

export type OrderPdfSectionKey =
  | 'full_order'
  | 'order_status'
  | 'original_order'
  | 'review_order'
  | 'live_progress'
  | 'summary'
  | 'cutting_detail'
  | 'delivery_detail'
  | 'order_history';

export interface OrderPdfSizeRow {
  article: string;
  size: string;
  ordered: number;
  delivered: number;
  remaining: number;
}

export interface OrderPdfSummaryRow {
  article: string;
  size: string;
  ordered: number;
  cuttingReceived: number;
  cuttingBalance: number;
  extraCutting: number;
  delivered: number;
  remaining: number;
}

export interface OrderPdfCuttingBatchRow {
  date: string;
  cutterName: string;
  article: string;
  size: string;
  qty: number;
  type: 'GIVE' | 'RECEIVE' | 'RETURN' | 'TRANSFER_OUT';
  status: string;
  notes: string;
  isExtraTransferCredit?: boolean;
}

export interface OrderPdfCuttingGroup {
  article: string;
  size: string;
  orderedPairs: number;
  issuedPairs: number;
  receivedPairs: number;
  cuttingBalance: number;
  extraCutting: number;
  status: string;
  rows: OrderPdfCuttingBatchRow[];
}

export interface OrderPdfDeliveryRow {
  date: string;
  billNo: string;
  gatePassNo: string;
  article: string;
  size: string;
  qty: number;
  billedQty?: number;
  billRemainingQty?: number;
  entryType?: 'delivery' | 'return_inward';
  returnReason?: string;
  deliveredTo: string;
  vehicleNo: string;
  driverName: string;
  balanceRemaining: number;
  status: string;
}

export interface OrderPdfOrderCreatedRow {
  index: number;
  orderNo: string;
  customer: string;
  article: string;
  sizeMatrix: string;
  unitRate: number | null;
  originalQty: number;
  totalValue: number | null;
}

export interface OrderPdfCuttingTransferRow {
  date: string;
  fromOrder: string;
  fromArticle: string;
  fromSize: string;
  qty: number;
  toOrder: string;
  toArticle: string;
  toSize: string;
  note: string;
  transferredBy: string;
}

export interface OrderPdfExportInput {
  order: CustomerOrder;
  factoryName?: string;
  selectedSections: OrderPdfSectionKey[];
  originalSizeRows: OrderPdfSizeRow[];
  summaryRows: OrderPdfSummaryRow[];
  cuttingGroups: OrderPdfCuttingGroup[];
  cuttingBatches: OrderPdfCuttingBatchRow[];
  cuttingTransferOutRows?: OrderPdfCuttingTransferRow[];
  cuttingTransferInRows?: OrderPdfCuttingTransferRow[];
  stitchingOrders: StitchingOrder[];
  stitchingHistory: StitchingHistoryEntry[];
  deliveryRows: OrderPdfDeliveryRow[];
  orderCreatedRows: OrderPdfOrderCreatedRow[];
  totals: {
    totalOriginalPairs: number;
    cuttingGivenPairs: number;
    cuttingReceivedPairs: number;
    cuttingBalancePairs: number;
    extraCuttingPairs: number;
    totalDeliveredPairs: number;
    returnInwardPairs?: number;
    billedPairs?: number;
    remainingToDeliverPairs: number;
    isOrderCompleted: boolean;
  };
}

export interface GeneratedOrderPdfResult {
  doc: jsPDF;
  blob: Blob;
  blobUrl: string;
  fileName: string;
}

const SECTION_HEADINGS: Record<OrderPdfSectionKey, string> = {
  full_order: 'FULL ORDER REPORT (LIVE PROGRESS + ORIGINAL ORDER + SUMMARY + CUTTING + STITCHING + DELIVERY)',
  order_status: 'ORDER STATUS REPORT — ORDERED, CUTTING, DELIVERED & REMAINING TO SEND',
  original_order: 'SECTION B — ORIGINAL CUSTOMER ORDER',
  review_order: 'ORIGINAL CUSTOMER ORDER — CLEAN PURCHASE ORDER REVIEW',
  live_progress: 'SECTION A — LIVE ORDER PROGRESS & PIPELINE STATUS',
  summary: 'ORDER SUMMARY REPORT (ARTICLE TOTALS & CUTTING/DELIVERY)',
  cutting_detail: 'SECTION C — 2. CUTTING HISTORY & WORK BATCHES',
  delivery_detail: 'SECTION C — 3. DELIVERY HISTORY & GATE PASSES',
  order_history: 'SECTION C — ORDER HISTORY'
};

const formatPrintDateTime = (date: Date): string => {
  try {
    return date.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
  } catch {
    return date.toISOString();
  }
};

export const generateOrderPdfDocument = (input: OrderPdfExportInput): GeneratedOrderPdfResult => {
  const {
    order,
    factoryName,
    selectedSections,
    originalSizeRows,
    summaryRows,
    cuttingGroups,
    cuttingBatches,
    cuttingTransferOutRows = [],
    cuttingTransferInRows = [],
    stitchingOrders,
    stitchingHistory,
    deliveryRows,
    orderCreatedRows,
    totals
  } = input;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentTopY = 56;
  const marginBottom = 24;

  // Map every PDF page number to its section heading so overflow pages repeat the exact header
  const pageSectionMap = new Map<number, string>();
  const registerPageRange = (startPage: number, endPage: number, heading: string) => {
    for (let p = startPage; p <= endPage; p++) {
      pageSectionMap.set(p, heading);
    }
  };

  const getAutoTableFinalY = (): number => {
    const last = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    return typeof last?.finalY === 'number' ? last.finalY : contentTopY;
  };

  const ensureSpace = (currentY: number, neededMm: number, heading: string): number => {
    if (currentY + neededMm > pageHeight - marginBottom) {
      doc.addPage();
      const p = doc.getNumberOfPages();
      pageSectionMap.set(p, heading);
      return contentTopY;
    }
    return currentY;
  };

  const drawSubHeading = (title: string, y: number, heading: string): number => {
    const safeY = ensureSpace(y, 18, heading);
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(marginX, safeY, pageWidth - marginX * 2, 7.5, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(title, marginX + 3, safeY + 5);
    return safeY + 10;
  };

  // Helper: Render Section A (Original Customer Order)
  const renderOriginalOrderSection = (startY: number, sectionHeading: string): number => {
    let curY = drawSubHeading('Original Customer Order — Article & Size Breakdown', startY, sectionHeading);

    // Group rows by article so Article Totals appear clearly
    const byArticle = new Map<string, OrderPdfSizeRow[]>();
    originalSizeRows.forEach(row => {
      const list = byArticle.get(row.article) || [];
      list.push(row);
      byArticle.set(row.article, list);
    });

    const tableBody: Array<Array<string | number>> = [];
    byArticle.forEach((rows, artName) => {
      let artOrdered = 0;
      let artDelivered = 0;
      let artRemaining = 0;
      rows.forEach((r, idx) => {
        artOrdered += r.ordered;
        artDelivered += r.delivered;
        artRemaining += r.remaining;
        tableBody.push([
          idx === 0 ? artName : '',
          `Size ${r.size}`,
          r.ordered.toLocaleString(),
          r.delivered.toLocaleString(),
          r.remaining.toLocaleString()
        ]);
      });
      tableBody.push([
        `TOTAL - ${artName}`,
        `${rows.length} Size${rows.length > 1 ? 's' : ''}`,
        artOrdered.toLocaleString(),
        artDelivered.toLocaleString(),
        artRemaining.toLocaleString()
      ]);
    });

    if (tableBody.length === 0) {
      tableBody.push(['No order line items recorded', '-', '0', '0', '0']);
    }

    tableBody.push([
      'ORDER GRAND TOTAL',
      'All Articles & Sizes',
      totals.totalOriginalPairs.toLocaleString(),
      totals.totalDeliveredPairs.toLocaleString(),
      totals.remainingToDeliverPairs.toLocaleString()
    ]);

    const startPage = doc.getNumberOfPages();
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['Article / Glove', 'Size', 'Ordered Qty (Pairs)', 'Delivered (Pairs)', 'Remaining Balance (Pairs)']],
      body: tableBody,
      styles: { fontSize: 8, cellPadding: 2.5, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
      columnStyles: {
        0: { fontStyle: 'bold' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal.startsWith('TOTAL - ')) {
          data.cell.styles.fillColor = [239, 246, 255];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [30, 64, 175];
        } else if (firstVal === 'ORDER GRAND TOTAL') {
          data.cell.styles.fillColor = [226, 232, 240];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [15, 23, 42];
        }
      }
    });
    const endPage = doc.getNumberOfPages();
    registerPageRange(startPage, endPage, sectionHeading);
    return getAutoTableFinalY() + 6;
  };

  // Helper: Render Review PO (Clean Original Order only — no cutting/delivery/balance figures)
  const renderReviewOrderSection = (startY: number, sectionHeading: string): number => {
    let curY = drawSubHeading('Original Customer Order — Articles & Size-Wise Ordered Quantities', startY, sectionHeading);

    const byArticle = new Map<string, OrderPdfSizeRow[]>();
    originalSizeRows.forEach(row => {
      const list = byArticle.get(row.article) || [];
      list.push(row);
      byArticle.set(row.article, list);
    });

    const tableBody: Array<Array<string | number>> = [];
    byArticle.forEach((rows, artName) => {
      let artOrdered = 0;
      rows.forEach((r, idx) => {
        artOrdered += r.ordered;
        tableBody.push([
          idx === 0 ? artName : '',
          `Size ${r.size}`,
          r.ordered.toLocaleString()
        ]);
      });
      tableBody.push([
        `TOTAL - ${artName}`,
        `${rows.length} Size${rows.length > 1 ? 's' : ''}`,
        artOrdered.toLocaleString()
      ]);
    });

    if (tableBody.length === 0) {
      tableBody.push(['No order line items recorded', '-', '0']);
    }

    tableBody.push([
      'GRAND TOTAL ORDERED',
      'All Articles & Sizes',
      totals.totalOriginalPairs.toLocaleString()
    ]);

    const startPage = doc.getNumberOfPages();
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['Article / Glove', 'Size', 'Ordered Qty (Pairs)']],
      body: tableBody,
      styles: { fontSize: 8.5, cellPadding: 2.8, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', fontSize: 9 },
      columnStyles: {
        0: { fontStyle: 'bold' },
        2: { halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal.startsWith('TOTAL - ')) {
          data.cell.styles.fillColor = [239, 246, 255];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [30, 64, 175];
        } else if (firstVal === 'GRAND TOTAL ORDERED') {
          data.cell.styles.fillColor = [226, 232, 240];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [15, 23, 42];
        }
      }
    });
    const endPage = doc.getNumberOfPages();
    registerPageRange(startPage, endPage, sectionHeading);
    return getAutoTableFinalY() + 6;
  };

  // Helper: Render Order Summary Section (2-line Cutting Received & Delivered with Remaining in Red / Complete in Green)
  const renderSummarySection = (startY: number, sectionHeading: string): number => {
    let curY = drawSubHeading('Order Summary — Article Totals, Cutting & Delivered', startY, sectionHeading);

    const byArticle = new Map<string, OrderPdfSummaryRow[]>();
    summaryRows.forEach(r => {
      const list = byArticle.get(r.article) || [];
      list.push(r);
      byArticle.set(r.article, list);
    });

    const formatTwoLineCell = (qty: number, ordered: number): string => {
      const rem = ordered - qty;
      const line2 = rem > 0 ? `Rem: ${rem.toLocaleString()}` : 'Complete';
      return `${qty.toLocaleString()}\n${line2}`;
    };

    const body: Array<Array<string | number>> = [];
    byArticle.forEach((rows, artName) => {
      let artOrd = 0;
      let artCut = 0;
      let artDel = 0;
      rows.forEach((r, idx) => {
        artOrd += r.ordered;
        artCut += r.cuttingReceived;
        artDel += r.delivered;
        body.push([
          idx === 0 ? artName : '',
          `Size ${r.size}`,
          r.ordered.toLocaleString(),
          formatTwoLineCell(r.cuttingReceived, r.ordered),
          formatTwoLineCell(r.delivered, r.ordered)
        ]);
      });
      body.push([
        `TOTAL - ${artName}`,
        `${rows.length} Size${rows.length > 1 ? 's' : ''}`,
        artOrd.toLocaleString(),
        formatTwoLineCell(artCut, artOrd),
        formatTwoLineCell(artDel, artOrd)
      ]);
    });

    if (body.length === 0) {
      body.push(['No summary data available', '-', '0', '0\nComplete', '0\nComplete']);
    }

    body.push([
      'GRAND TOTAL',
      'All Articles',
      totals.totalOriginalPairs.toLocaleString(),
      formatTwoLineCell(totals.cuttingReceivedPairs, totals.totalOriginalPairs),
      formatTwoLineCell(totals.totalDeliveredPairs, totals.totalOriginalPairs)
    ]);

    const startPage = doc.getNumberOfPages();
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['ARTICLE', 'SIZE', 'ORDERED QTY', 'CUTTING RECEIVED', 'DELIVERED']],
      body,
      styles: {
        fontSize: 8.5,
        cellPadding: 2.8,
        minCellHeight: 11,
        valign: 'middle',
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225]
      },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
      columnStyles: {
        0: { fontStyle: 'bold' },
        2: { halign: 'right', fontStyle: 'bold' },
        3: { halign: 'right' },
        4: { halign: 'right' }
      },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal.startsWith('TOTAL - ')) {
          data.cell.styles.fillColor = [239, 246, 255];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [30, 64, 175];
        } else if (firstVal === 'GRAND TOTAL') {
          data.cell.styles.fillColor = [226, 232, 240];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [15, 23, 42];
        }
      },
      willDrawCell: data => {
        if (data.section === 'body' && (data.column.index === 3 || data.column.index === 4)) {
          if (String(data.cell.raw ?? '').includes('\n')) {
            data.cell.text = [];
          }
        }
      },
      didDrawCell: data => {
        if (data.section === 'body' && (data.column.index === 3 || data.column.index === 4)) {
          const rawStr = String(data.cell.raw ?? '');
          if (!rawStr.includes('\n')) return;
          const [line1, line2] = rawStr.split('\n');
          const rightX = data.cell.x + data.cell.width - data.cell.padding('right');
          const centerY = data.cell.y + data.cell.height / 2;

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.5);
          doc.setTextColor(15, 23, 42);
          doc.text(line1, rightX, centerY - 0.6, { align: 'right' });

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.5);
          if (line2 === 'Complete') {
            doc.setTextColor(5, 150, 105);
          } else {
            doc.setTextColor(220, 38, 38);
          }
          doc.text(line2, rightX, centerY + 3.4, { align: 'right' });
        }
      }
    });
    const endPage = doc.getNumberOfPages();
    registerPageRange(startPage, endPage, sectionHeading);
    return getAutoTableFinalY() + 6;
  };

  // Helper: Render Cutting Detail & Work Batches Section
  const renderCuttingSection = (startY: number, sectionHeading: string): number => {
    let curY = drawSubHeading('Cutting Status Summary (By Article & Size)', startY, sectionHeading);

    const summaryBody = cuttingGroups.map(g => [
      g.article,
      `Size ${g.size}`,
      g.orderedPairs.toLocaleString(),
      g.issuedPairs.toLocaleString(),
      g.receivedPairs.toLocaleString(),
      g.cuttingBalance.toLocaleString(),
      g.extraCutting > 0 ? g.extraCutting.toLocaleString() : '-',
      g.status
    ]);

    if (summaryBody.length === 0) {
      summaryBody.push(['No cutting groups found', '-', '0', '0', '0', '0', '-', 'Pending']);
    }

    summaryBody.push([
      'TOTAL CUTTING',
      'All Sizes',
      totals.totalOriginalPairs.toLocaleString(),
      totals.cuttingGivenPairs.toLocaleString(),
      totals.cuttingReceivedPairs.toLocaleString(),
      totals.cuttingBalancePairs.toLocaleString(),
      totals.extraCuttingPairs > 0 ? totals.extraCuttingPairs.toLocaleString() : '-',
      totals.isOrderCompleted ? 'Completed' : 'In Progress'
    ]);

    let startPage = doc.getNumberOfPages();
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['Article', 'Size', 'Ordered Qty', 'Issued', 'Received', 'Balance', 'Extra Cut', 'Cutting Status']],
      body: summaryBody,
      styles: { fontSize: 7.5, cellPadding: 2.2, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [180, 83, 9], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      columnStyles: {
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right', fontStyle: 'bold' },
        6: { halign: 'right' }
      },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal === 'TOTAL CUTTING') {
          data.cell.styles.fillColor = [254, 243, 199];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [120, 53, 15];
        }
      }
    });
    let endPage = doc.getNumberOfPages();
    registerPageRange(startPage, endPage, sectionHeading);
    curY = getAutoTableFinalY() + 6;

    curY = drawSubHeading('Cutting Work Batches — Original Issued & Received Log', curY, sectionHeading);
    const originalBatchesOnly = cuttingBatches.filter(
      b => b.type !== 'TRANSFER_OUT' && !b.isExtraTransferCredit
    );
    const batchBody = originalBatchesOnly.map((b, idx) => [
      idx + 1,
      formatDate(b.date),
      b.cutterName,
      b.article,
      `Size ${b.size}`,
      b.type === 'GIVE' ? 'Issued' : b.type === 'RETURN' ? 'Returned' : 'Received',
      b.qty.toLocaleString(),
      b.status,
      b.notes || '-'
    ]);

    if (batchBody.length === 0) {
      batchBody.push(['-', '-', 'No original cutting work batches recorded for this order', '-', '-', '-', '0', '-', '-']);
    }

    startPage = doc.getNumberOfPages();
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['#', 'Date', 'Cutter Name', 'Article', 'Size', 'Batch Type', 'Qty (Pairs)', 'Status', 'Notes']],
      body: batchBody,
      styles: { fontSize: 7.5, cellPadding: 2.1, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [217, 119, 6], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        6: { halign: 'right', fontStyle: 'bold' }
      }
    });
    endPage = doc.getNumberOfPages();
    registerPageRange(startPage, endPage, sectionHeading);
    curY = getAutoTableFinalY() + 6;

    // Transfer History Sub-Table 1 (Transferred Out to Other Orders)
    curY = drawSubHeading('TRANSFER HISTORY - CUTTING TRANSFERRED TO OTHER ORDERS', curY, sectionHeading);
    const outTotal = cuttingTransferOutRows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
    const outBody: Array<Array<string | number>> =
      cuttingTransferOutRows.length > 0
        ? cuttingTransferOutRows.map(r => [
            formatDate(r.date),
            r.fromOrder,
            r.fromArticle,
            r.fromSize,
            `${r.qty.toLocaleString()} Pairs`,
            r.toOrder,
            r.toArticle,
            r.toSize,
            r.note || '-',
            r.transferredBy || '-'
          ])
        : [['-', '-', 'No Transfer History - No Cutting Transferred Yet', '-', '-', '-', '-', '-', '-', '-']];

    if (cuttingTransferOutRows.length > 0) {
      outBody.push([
        'TOTAL',
        '',
        'Total Transferred Out:',
        '',
        `${outTotal.toLocaleString()} Pairs`,
        '',
        '',
        '',
        '',
        ''
      ]);
    }

    startPage = doc.getNumberOfPages();
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['Date', 'From Order', 'From Article', 'From Size', 'Transfer Qty', 'To Order / To PO', 'To Article', 'To Size', 'Note', 'Transferred By']],
      body: outBody,
      styles: { fontSize: 7, cellPadding: 1.9, textColor: [30, 41, 59], lineColor: [253, 186, 116] },
      headStyles: { fillColor: [234, 88, 12], textColor: 255, fontStyle: 'bold', fontSize: 7 },
      bodyStyles: { fillColor: [255, 247, 237] },
      columnStyles: {
        4: { halign: 'right', fontStyle: 'bold', textColor: [194, 65, 12] }
      },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal === 'TOTAL') {
          data.cell.styles.fillColor = [254, 215, 170];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [124, 45, 18];
        }
      }
    });
    endPage = doc.getNumberOfPages();
    registerPageRange(startPage, endPage, sectionHeading);
    curY = getAutoTableFinalY() + 6;

    // Transfer History Sub-Table 2 (Received In from Other Orders)
    if (cuttingTransferInRows.length > 0) {
      curY = drawSubHeading('TRANSFER HISTORY - CUTTING RECEIVED FROM OTHER ORDERS', curY, sectionHeading);
      const inTotal = cuttingTransferInRows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
      const inBody: Array<Array<string | number>> = cuttingTransferInRows.map(r => [
        formatDate(r.date),
        r.fromOrder,
        r.fromArticle,
        r.fromSize,
        `+${r.qty.toLocaleString()} Pairs`,
        r.toOrder,
        r.toArticle,
        r.toSize,
        r.note || '-',
        r.transferredBy || '-'
      ]);
      inBody.push([
        'TOTAL',
        '',
        'Total Transferred In:',
        '',
        `+${inTotal.toLocaleString()} Pairs`,
        '',
        '',
        '',
        '',
        ''
      ]);

      startPage = doc.getNumberOfPages();
      autoTable(doc, {
        startY: curY,
        margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
        theme: 'grid',
        head: [['Date', 'From Order', 'From Article', 'From Size', 'Transfer Qty', 'To Order / To PO', 'To Article', 'To Size', 'Note', 'Transferred By']],
        body: inBody,
        styles: { fontSize: 7, cellPadding: 1.9, textColor: [30, 41, 59], lineColor: [167, 243, 208] },
        headStyles: { fillColor: [5, 150, 105], textColor: 255, fontStyle: 'bold', fontSize: 7 },
        bodyStyles: { fillColor: [236, 253, 245] },
        columnStyles: {
          4: { halign: 'right', fontStyle: 'bold', textColor: [4, 120, 87] }
        },
        didParseCell: data => {
          const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
          if (firstVal === 'TOTAL') {
            data.cell.styles.fillColor = [167, 243, 208];
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.textColor = [6, 95, 70];
          }
        }
      });
      endPage = doc.getNumberOfPages();
      registerPageRange(startPage, endPage, sectionHeading);
      curY = getAutoTableFinalY() + 6;
    }

    return curY;
  };

  // Helper: Render Stitching Section (for Full Order PDF)
  const renderStitchingSection = (startY: number, sectionHeading: string): number => {
    let curY = drawSubHeading('Stitching Production & Receipt Details', startY, sectionHeading);

    const stitchingBody: Array<Array<string | number>> = [];
    if (stitchingHistory.length > 0) {
      stitchingHistory.forEach((h, idx) => {
        stitchingBody.push([
          idx + 1,
          formatDate(h.date),
          h.stitcherName || '-',
          h.article || '-',
          h.type === 'ISSUE' ? 'Issued' : h.type === 'RETURN' ? 'Returned' : h.type === 'STATUS' ? 'Status Update' : 'Received',
          (Number(h.quantity) || 0).toLocaleString(),
          h.remarks || '-'
        ]);
      });
    } else if (stitchingOrders.length > 0) {
      stitchingOrders.forEach((so, idx) => {
        stitchingBody.push([
          idx + 1,
          formatDate(so.issueDate),
          so.stitcherName || '-',
          so.article || '-',
          so.status || 'Pending',
          `Iss: ${(Number(so.qty) || 0).toLocaleString()} / Rec: ${(Number(so.receivedQuantity) || 0).toLocaleString()}`,
          so.remarks || '-'
        ]);
      });
    } else {
      stitchingBody.push(['-', '-', 'No stitching records recorded for this order yet', '-', '-', '0', '-']);
    }

    const startPage = doc.getNumberOfPages();
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['#', 'Date', 'Stitcher Name', 'Article', 'Type / Status', 'Quantity (Pairs)', 'Remarks']],
      body: stitchingBody,
      styles: { fontSize: 7.5, cellPadding: 2.2, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        5: { halign: 'right', fontStyle: 'bold' }
      }
    });
    const endPage = doc.getNumberOfPages();
    registerPageRange(startPage, endPage, sectionHeading);
    return getAutoTableFinalY() + 6;
  };

  // Helper: Render Order Status Report (ARTICLE | SIZE | ORDERED QTY | CUTTING RECEIVED | DELIVERED | REMAINING TO SEND + Total Highlight Box)
  const renderOrderStatusSection = (startY: number, sectionHeading: string): number => {
    let curY = drawSubHeading('Order Dispatch & Remaining Status (Size-Wise Breakdown)', startY, sectionHeading);

    const byArticle = new Map<string, OrderPdfSummaryRow[]>();
    summaryRows.forEach(r => {
      const list = byArticle.get(r.article) || [];
      list.push(r);
      byArticle.set(r.article, list);
    });

    const statusBody: Array<Array<string | number>> = [];
    byArticle.forEach((rows, artName) => {
      let artOrd = 0;
      let artCut = 0;
      let artDel = 0;
      rows.forEach((r, idx) => {
        artOrd += r.ordered;
        artCut += r.cuttingReceived;
        artDel += r.delivered;
        const rowRem = r.ordered - r.delivered;
        statusBody.push([
          idx === 0 ? artName : '',
          `Size ${r.size}`,
          r.ordered.toLocaleString(),
          r.cuttingReceived.toLocaleString(),
          r.delivered.toLocaleString(),
          rowRem > 0
            ? `${rowRem.toLocaleString()} Pairs`
            : rowRem === 0
              ? '0 - Complete'
              : `Extra: ${Math.abs(rowRem).toLocaleString()}`
        ]);
      });
      const artRem = artOrd - artDel;
      statusBody.push([
        `TOTAL - ${artName}`,
        `${rows.length} Size${rows.length > 1 ? 's' : ''}`,
        artOrd.toLocaleString(),
        artCut.toLocaleString(),
        artDel.toLocaleString(),
        artRem > 0
          ? `${artRem.toLocaleString()} Pairs`
          : artRem === 0
            ? '0 - Complete'
            : `Extra: ${Math.abs(artRem).toLocaleString()}`
      ]);
    });

    if (statusBody.length === 0) {
      statusBody.push(['No order rows recorded', '-', '0', '0', '0', '0']);
    }

    statusBody.push([
      'GRAND TOTAL',
      'All Articles & Sizes',
      totals.totalOriginalPairs.toLocaleString(),
      totals.cuttingReceivedPairs.toLocaleString(),
      totals.totalDeliveredPairs.toLocaleString(),
      totals.remainingToDeliverPairs > 0
        ? `${totals.remainingToDeliverPairs.toLocaleString()} Pairs`
        : totals.remainingToDeliverPairs === 0
          ? '0 - Complete'
          : `Extra: ${Math.abs(totals.remainingToDeliverPairs).toLocaleString()}`
    ]);

    const startPage = doc.getNumberOfPages();
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['ARTICLE', 'SIZE', 'ORDERED QTY', 'CUTTING RECEIVED', 'DELIVERED', 'REMAINING TO SEND']],
      body: statusBody,
      styles: { fontSize: 8, cellPadding: 2.4, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8 },
      columnStyles: {
        0: { fontStyle: 'bold' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right', fontStyle: 'bold' },
        5: { halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal.startsWith('TOTAL - ')) {
          data.cell.styles.fillColor = [239, 246, 255];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [30, 64, 175];
        } else if (firstVal === 'GRAND TOTAL') {
          data.cell.styles.fillColor = [226, 232, 240];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [15, 23, 42];
        }
        if (data.section === 'body' && data.column.index === 5) {
          const textVal = String(data.cell.raw ?? '');
          if (textVal.startsWith('Extra:')) {
            data.cell.styles.textColor = [185, 28, 28];
          } else if (textVal === '0 - Complete') {
            data.cell.styles.textColor = [4, 120, 87];
          } else if (textVal !== '0') {
            data.cell.styles.textColor = [194, 65, 12];
          }
        }
      }
    });
    const endPage = doc.getNumberOfPages();
    registerPageRange(startPage, endPage, sectionHeading);

    const boxY = ensureSpace(getAutoTableFinalY() + 6, 18, sectionHeading);
    const remTotal = totals.remainingToDeliverPairs;
    if (remTotal > 0) {
      doc.setFillColor(255, 237, 213);
      doc.setDrawColor(234, 88, 12);
    } else if (remTotal === 0) {
      doc.setFillColor(209, 250, 229);
      doc.setDrawColor(5, 150, 105);
    } else {
      doc.setFillColor(254, 226, 226);
      doc.setDrawColor(220, 38, 38);
    }
    doc.roundedRect(marginX, boxY, pageWidth - marginX * 2, 12, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    if (remTotal > 0) {
      doc.setTextColor(154, 52, 18);
      doc.text(
        `TOTAL REMAINING TO SEND: ${remTotal.toLocaleString()} Pairs - URGENT`,
        pageWidth / 2,
        boxY + 7.5,
        { align: 'center' }
      );
    } else if (remTotal === 0) {
      doc.setTextColor(6, 95, 70);
      doc.text(
        'TOTAL REMAINING TO SEND: 0 Pairs - COMPLETE',
        pageWidth / 2,
        boxY + 7.5,
        { align: 'center' }
      );
    } else {
      doc.setTextColor(185, 28, 28);
      doc.text(
        `EXTRA DELIVERED BEYOND ORDER: ${Math.abs(remTotal).toLocaleString()} Pairs`,
        pageWidth / 2,
        boxY + 7.5,
        { align: 'center' }
      );
    }

    return boxY + 18;
  };

  // Helper: Render Delivery History Section (Full Order Delivery History — All Gate Passes Date Wise)
  const renderDeliverySection = (startY: number, sectionHeading: string): number => {
    const netDeliveredTotal = totals.totalDeliveredPairs;
    const returnTotal = totals.returnInwardPairs ?? deliveryRows
      .filter(r => r.entryType === 'return_inward')
      .reduce((s, r) => s + Math.abs(Number(r.qty) || 0), 0);

    // Sort: Newest Date first, then Gate Pass No descending, then Article A-Z
    const sortedRows = [...deliveryRows].sort((a, b) => {
      const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
      if (dateCmp !== 0) return dateCmp;
      const gpCmp = String(b.gatePassNo || '').localeCompare(String(a.gatePassNo || ''), undefined, { numeric: true });
      if (gpCmp !== 0) return gpCmp;
      const artCmp = String(a.article || '').localeCompare(String(b.article || ''));
      if (artCmp !== 0) return artCmp;
      return String(a.size || '').localeCompare(String(b.size || ''), undefined, { numeric: true });
    });

    const rawDates = sortedRows
      .map(r => String(r.date || '').trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    const dateRangeLabel =
      rawDates.length === 0
        ? 'No Deliveries Yet'
        : rawDates[0] === rawDates[rawDates.length - 1]
          ? formatDate(rawDates[0])
          : `${formatDate(rawDates[0])} to ${formatDate(rawDates[rawDates.length - 1])}`;

    let curY = drawSubHeading(
      `All Gate Passes — Date Wise   |   Date Range: ${dateRangeLabel}`,
      startY,
      sectionHeading
    );

    const deliveryBody: Array<Array<string | number>> = sortedRows.map(d => {
      const isReturn = d.entryType === 'return_inward';
      const qtyNum = Math.abs(Number(d.qty) || 0);
      return [
        formatDate(d.date),
        d.gatePassNo || '-',
        d.article || '-',
        d.size || '-',
        isReturn ? `-${qtyNum.toLocaleString()} Pairs` : `${qtyNum.toLocaleString()} Pairs`,
        d.deliveredTo || order.customerName || '-',
        d.vehicleNo || '-',
        d.driverName || '-',
        isReturn ? 'RETURN INWARD' : 'DELIVERED'
      ];
    });

    if (deliveryBody.length === 0) {
      deliveryBody.push(['-', '-', 'No deliveries dispatched yet', '-', '0 Pairs', order.customerName || '-', '-', '-', '-']);
    }

    const balanceText =
      totals.remainingToDeliverPairs > 0
        ? `${totals.remainingToDeliverPairs.toLocaleString()} Pairs`
        : totals.remainingToDeliverPairs === 0
          ? '0 Pairs (Complete)'
          : `Extra ${Math.abs(totals.remainingToDeliverPairs).toLocaleString()} Pairs`;

    const startPage = doc.getNumberOfPages();
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['Date', 'Gate Pass No', 'Article', 'Size', 'Qty (Pairs)', 'Party', 'Vehicle', 'Driver', 'Status']],
      body: deliveryBody,
      styles: { fontSize: 7.4, cellPadding: 2.1, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [5, 150, 105], textColor: 255, fontStyle: 'bold', fontSize: 7.4 },
      columnStyles: {
        1: { fontStyle: 'bold' },
        2: { fontStyle: 'bold' },
        4: { halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: data => {
        const statusVal = Array.isArray(data.row.raw) ? String(data.row.raw[8] ?? '') : '';
        if (statusVal === 'RETURN INWARD') {
          data.cell.styles.fillColor = [255, 247, 237];
          data.cell.styles.textColor = [154, 52, 18];
        }
      }
    });
    const endPage = doc.getNumberOfPages();
    registerPageRange(startPage, endPage, sectionHeading);

    const summaryBoxY = ensureSpace(getAutoTableFinalY() + 6, 16, sectionHeading);
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(16, 185, 129);
    doc.roundedRect(marginX, summaryBoxY, pageWidth - marginX * 2, 11, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(6, 95, 70);
    const returnSuffix = returnTotal > 0 ? `   |   Return Inward: ${returnTotal.toLocaleString()} Pairs` : '';
    doc.text(
      `Total Delivered: ${netDeliveredTotal.toLocaleString()} Pairs${returnSuffix}   |   Balance Remaining: ${balanceText}`,
      pageWidth / 2,
      summaryBoxY + 7,
      { align: 'center' }
    );

    return summaryBoxY + 16;
  };

  // Helper: Render Section C - Order History (1. Original Contract Specification + 2. Cutting History + 3. Delivery History)
  const renderOrderHistorySection = (startY: number, sectionHeading: string): number => {
    let curY = drawSubHeading('1. Original Contract Specification', startY, sectionHeading);

    const createdBody = orderCreatedRows.map(r => [
      r.index,
      `#${r.orderNo}`,
      r.customer,
      r.article,
      r.sizeMatrix,
      r.unitRate !== null ? `Rs. ${r.unitRate.toLocaleString()}` : '',
      r.originalQty.toLocaleString(),
      r.totalValue !== null ? `Rs. ${r.totalValue.toLocaleString()}` : ''
    ]);

    if (createdBody.length === 0) {
      createdBody.push(['-', `#${order.orderNo}`, order.customerName, 'No line items', '-', '', '0', '']);
    }

    const startPage = doc.getNumberOfPages();
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['#', 'Order No', 'Customer', 'Article / Glove', 'Size Matrix', 'Unit Rate', 'Original Qty', 'Total Value']],
      body: createdBody,
      styles: { fontSize: 7.5, cellPadding: 2.2, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        5: { halign: 'right' },
        6: { halign: 'right', fontStyle: 'bold' },
        7: { halign: 'right', fontStyle: 'bold' }
      }
    });
    const endPage = doc.getNumberOfPages();
    registerPageRange(startPage, endPage, sectionHeading);
    curY = getAutoTableFinalY() + 6;

    curY = renderCuttingSection(curY, sectionHeading);
    curY = renderDeliverySection(curY, sectionHeading);
    return curY;
  };

  // Render each selected section starting on a new page
  selectedSections.forEach((sectionKey, sectionIndex) => {
    if (sectionIndex > 0) {
      doc.addPage();
    }
    const sectionHeading = SECTION_HEADINGS[sectionKey];
    const firstPageOfSection = doc.getNumberOfPages();
    pageSectionMap.set(firstPageOfSection, sectionHeading);

    let y = contentTopY;
    if (sectionKey === 'full_order') {
      y = renderOriginalOrderSection(y, sectionHeading);
      y = renderSummarySection(y, sectionHeading);
      y = renderCuttingSection(y, sectionHeading);
      y = renderStitchingSection(y, sectionHeading);
      renderDeliverySection(y, sectionHeading);
    } else if (sectionKey === 'order_status') {
      renderOrderStatusSection(y, sectionHeading);
    } else if (sectionKey === 'original_order') {
      renderOriginalOrderSection(y, sectionHeading);
    } else if (sectionKey === 'review_order') {
      renderReviewOrderSection(y, sectionHeading);
    } else if (sectionKey === 'live_progress' || sectionKey === 'summary') {
      renderSummarySection(y, sectionHeading);
    } else if (sectionKey === 'cutting_detail') {
      renderCuttingSection(y, sectionHeading);
    } else if (sectionKey === 'delivery_detail') {
      renderDeliverySection(y, sectionHeading);
    } else if (sectionKey === 'order_history') {
      renderOrderHistorySection(y, sectionHeading);
    }
  });

  // Final Pass: Draw consistent A4 Company/Order Header & Footer on EVERY page
  const totalPages = doc.getNumberOfPages();
  const printedAt = formatPrintDateTime(new Date());
  const customSub =
    factoryName && factoryName.trim() && factoryName.trim().toLowerCase() !== 'glove factory erp'
      ? factoryName.trim()
      : '';

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    doc.setPage(pageNum);
    const heading = pageSectionMap.get(pageNum) || SECTION_HEADINGS[selectedSections[0]] || 'ORDER REPORT';

    // Top Brand Strip
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, 10, pageWidth - marginX * 2, 13, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text('Glove Factory ERP', marginX + 4, 17.5);

    if (customSub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(203, 213, 225);
      doc.text(customSub, marginX + 52, 17.5);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(191, 219, 254);
    doc.text(
      `Status: ${totals.isOrderCompleted ? 'Completed' : order.status || 'In Progress'}`,
      pageWidth - marginX - 4,
      17.5,
      { align: 'right' }
    );

    // Order Metadata Strip
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, 23, pageWidth - marginX * 2, 17, 'FD');

    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.text('Order No:', marginX + 3, 29);
    doc.text('Customer Name:', marginX + 60, 29);
    doc.text('Order Date:', marginX + 3, 36);
    doc.text('Delivery Date:', marginX + 60, 36);
    doc.text('Total Ordered:', marginX + 125, 29);
    doc.text('Delivered / Bal:', marginX + 125, 36);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`#${order.orderNo}`, marginX + 20, 29);
    doc.text(String(order.customerName || '-').slice(0, 34), marginX + 87, 29);
    doc.setFont('helvetica', 'normal');
    doc.text(formatDate(order.orderDate), marginX + 22, 36);
    doc.text(formatDate(order.deliveryDate), marginX + 84, 36);
    doc.setFont('helvetica', 'bold');
    doc.text(`${totals.totalOriginalPairs.toLocaleString()} Pairs`, marginX + 150, 29);
    doc.text(
      `${totals.totalDeliveredPairs.toLocaleString()} / ${totals.remainingToDeliverPairs.toLocaleString()}`,
      marginX + 151,
      36
    );

    // Section Heading Bar
    doc.setFillColor(30, 58, 138);
    doc.rect(marginX, 42, pageWidth - marginX * 2, 9, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(255, 255, 255);
    doc.text(heading, marginX + 3, 47.8);

    // Footer Line & Metadata (Page No, Date & Time of Printing, Space for Signature)
    const footerLineY = pageHeight - 17;
    doc.setDrawColor(148, 163, 184);
    doc.line(marginX, footerLineY, pageWidth - marginX, footerLineY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(`Page ${pageNum} of ${totalPages}`, marginX, pageHeight - 11);
    doc.text(`Generated On ${printedAt} - Glove Factory ERP`, pageWidth / 2, pageHeight - 11, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text('Signature: _______________________', pageWidth - marginX, pageHeight - 11, { align: 'right' });
  }

  const safeOrderSlug = (order.orderNo || order.id || 'order').replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '');
  const safeCustomerSlug = (order.customerName || 'customer')
    .trim()
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  const suffix = safeCustomerSlug ? `-${safeCustomerSlug}` : '';
  const singleKey = selectedSections.length === 1 ? selectedSections[0] : null;
  const fileName =
    singleKey === 'delivery_detail'
      ? `DeliveryHistory-${safeOrderSlug}${suffix}.pdf`
      : singleKey === 'cutting_detail'
        ? `CuttingHistory-${safeOrderSlug}${suffix}.pdf`
        : singleKey === 'summary'
          ? `Summary-${safeOrderSlug}${suffix}.pdf`
          : singleKey === 'original_order'
            ? `OriginalOrder-${safeOrderSlug}${suffix}.pdf`
            : `${safeOrderSlug}${suffix}-report.pdf`;
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  return { doc, blob, blobUrl, fileName };
};

export const generateOrderBillsPdfDocument = (input: {
  order: CustomerOrder;
  factoryName?: string;
  bills: ExportBill[];
  currency?: string;
}): GeneratedOrderPdfResult => {
  const { order, factoryName, bills, currency = 'Rs.' } = input;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentTopY = 56;
  const marginBottom = 24;

  const billRows = bills.map(b => {
    const isCancelled = Boolean(b.isCancelled);
    const totalPairs = isCancelled ? 0 : Number(b.totalPairs) || 0;
    const amt = isCancelled ? 0 : Number(b.billAmount) || 0;
    const paid = isCancelled ? 0 : b.status === 'paid' ? amt : Number(b.paidAmount) || 0;
    const due = Math.max(0, amt - paid);
    return [
      b.billNo || '-',
      formatDate(b.date),
      b.companyName || order.customerName,
      totalPairs.toLocaleString(),
      `${currency} ${amt.toLocaleString()}`,
      `${currency} ${paid.toLocaleString()}`,
      `${currency} ${due.toLocaleString()}`,
      isCancelled ? 'CANCELLED' : due <= 0 && amt > 0 ? 'PAID' : 'UNPAID'
    ];
  });

  if (billRows.length === 0) {
    billRows.push(['-', '-', 'No bills created for this order yet', '0', `${currency} 0`, `${currency} 0`, `${currency} 0`, '-']);
  }

  const activeBills = bills.filter(b => !b.isCancelled);
  const sumPairs = activeBills.reduce((s, b) => s + (Number(b.totalPairs) || 0), 0);
  const sumAmt = activeBills.reduce((s, b) => s + (Number(b.billAmount) || 0), 0);
  const sumPaid = activeBills.reduce((s, b) => s + (b.status === 'paid' ? Number(b.billAmount) || 0 : Number(b.paidAmount) || 0), 0);
  const sumDue = Math.max(0, sumAmt - sumPaid);

  billRows.push([
    'TOTAL',
    `${activeBills.length} Active`,
    order.customerName,
    sumPairs.toLocaleString(),
    `${currency} ${sumAmt.toLocaleString()}`,
    `${currency} ${sumPaid.toLocaleString()}`,
    `${currency} ${sumDue.toLocaleString()}`,
    sumDue <= 0 && sumAmt > 0 ? 'SETTLED' : 'OPEN'
  ]);

  autoTable(doc, {
    startY: contentTopY,
    margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
    theme: 'grid',
    head: [['Bill No', 'Date', 'Customer', 'Pairs', 'Bill Amount', 'Paid', 'Balance Due', 'Status']],
    body: billRows,
    styles: { fontSize: 8, cellPadding: 2.3, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', fontSize: 8 },
    columnStyles: {
      0: { fontStyle: 'bold' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: data => {
      const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
      if (firstVal === 'TOTAL') {
        data.cell.styles.fillColor = [239, 246, 255];
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = [30, 64, 175];
      }
    }
  });

  const totalPages = doc.getNumberOfPages();
  const printedAt = formatPrintDateTime(new Date());
  const customSub =
    factoryName && factoryName.trim() && factoryName.trim().toLowerCase() !== 'glove factory erp'
      ? factoryName.trim()
      : '';

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    doc.setPage(pageNum);
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, 10, pageWidth - marginX * 2, 13, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text('Glove Factory ERP', marginX + 4, 17.5);
    if (customSub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(203, 213, 225);
      doc.text(customSub, marginX + 52, 17.5);
    }

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, 23, pageWidth - marginX * 2, 17, 'FD');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.text('Order No:', marginX + 3, 29);
    doc.text('Customer Name:', marginX + 60, 29);
    doc.text('Order Date:', marginX + 3, 36);
    doc.text('Bills Count:', marginX + 60, 36);
    doc.setTextColor(15, 23, 42);
    doc.text(`#${order.orderNo}`, marginX + 20, 29);
    doc.text(String(order.customerName || '-').slice(0, 34), marginX + 87, 29);
    doc.setFont('helvetica', 'normal');
    doc.text(formatDate(order.orderDate), marginX + 22, 36);
    doc.text(`${bills.length} Bill(s)`, marginX + 84, 36);

    doc.setFillColor(30, 58, 138);
    doc.rect(marginX, 42, pageWidth - marginX * 2, 9, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(255, 255, 255);
    doc.text('ORDER BILLS & INVOICES SUMMARY', marginX + 3, 47.8);

    const footerLineY = pageHeight - 17;
    doc.setDrawColor(148, 163, 184);
    doc.line(marginX, footerLineY, pageWidth - marginX, footerLineY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(`Page ${pageNum} of ${totalPages}`, marginX, pageHeight - 11);
    doc.text(`Generated On ${printedAt} - Glove Factory ERP`, pageWidth / 2, pageHeight - 11, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text('Signature: _______________________', pageWidth - marginX, pageHeight - 11, { align: 'right' });
  }

  const safeOrderSlug = (order.orderNo || order.id || 'order').replace(/[^a-z0-9_-]+/gi, '-');
  const fileName = `${safeOrderSlug}-bills.pdf`;
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  return { doc, blob, blobUrl, fileName };
};

