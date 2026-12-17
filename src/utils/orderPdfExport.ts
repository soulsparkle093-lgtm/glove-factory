import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CustomerOrder,
  Cutting,
  CuttingEntry,
  CuttingStockTransfer,
  CuttingTransaction,
  DailyPage,
  DailyPageType,
  DeliveryHistoryEntry,
  ExportBill,
  ExtraCuttingSale,
  ExtraCuttingTransfer,
  OrderDispatchHistory,
  StitchingHistoryEntry,
  StitchingOrder
} from '../types/factory';
import { formatDate, getTodayKarachiDate, isOrderInactiveStatus } from './factoryFormatters';
import { getOrderDeliveryBreakdown, getOrderDerivedMetrics, normalizeTextKey } from './deliveryCalculations';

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
  billNo?: string;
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

const PDF_CONTENT_TOP_Y = 34.5;
const PDF_MARGIN_BOTTOM = 10;

const drawInlineSignatureFooter = (
  doc: jsPDF,
  lastContentY: number,
  options: {
    marginX: number;
    pageWidth: number;
    pageHeight: number;
    contentTopY: number;
    printedAt: string;
    onAddPage?: () => void;
  }
): void => {
  const { marginX, pageWidth, pageHeight, contentTopY, printedAt, onAddPage } = options;
  let footerY = lastContentY + 3.5;
  if (footerY + 10 > pageHeight - 8) {
    doc.addPage();
    onAddPage?.();
    footerY = contentTopY + 1;
  }
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.25);
  doc.line(marginX, footerY, pageWidth - marginX, footerY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Generated On ${printedAt} - Glove Factory ERP`, marginX, footerY + 4.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('Signature: _______________________', pageWidth - marginX, footerY + 4.8, { align: 'right' });
};

const drawPageNumberBottom = (
  doc: jsPDF,
  pageNum: number,
  totalPages: number,
  marginX: number,
  pageWidth: number,
  pageHeight: number
): void => {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(`Page ${pageNum} of ${totalPages}`, pageWidth - marginX, pageHeight - 4.2, { align: 'right' });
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
  const marginX = 11;
  const contentTopY = PDF_CONTENT_TOP_Y;
  const marginBottom = PDF_MARGIN_BOTTOM;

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
    doc.roundedRect(marginX, safeY, pageWidth - marginX * 2, 6.5, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text(title, marginX + 2.5, safeY + 4.5);
    return safeY + 8;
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

  // Helper: Render Cutting Detail & Work Batches Section (only non-empty tables)
  const renderCuttingSection = (startY: number, sectionHeading: string): number => {
    let curY = startY;
    const originalBatchesOnly = cuttingBatches.filter(
      b => b.type !== 'TRANSFER_OUT' && !b.isExtraTransferCredit
    );

    if (
      cuttingGroups.length === 0 &&
      originalBatchesOnly.length === 0 &&
      cuttingTransferOutRows.length === 0 &&
      cuttingTransferInRows.length === 0
    ) {
      return startY;
    }

    if (cuttingGroups.length > 0) {
      curY = drawSubHeading('Cutting Status Summary (By Article & Size)', curY, sectionHeading);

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

      const startPage = doc.getNumberOfPages();
      autoTable(doc, {
        startY: curY,
        margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
        theme: 'grid',
        head: [['Article', 'Size', 'Ordered Qty', 'Issued', 'Received', 'Balance', 'Extra Cut', 'Cutting Status']],
        body: summaryBody,
        styles: { fontSize: 7.4, cellPadding: 1.8, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
        headStyles: { fillColor: [180, 83, 9], textColor: 255, fontStyle: 'bold', fontSize: 7.4 },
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
      const endPage = doc.getNumberOfPages();
      registerPageRange(startPage, endPage, sectionHeading);
      curY = getAutoTableFinalY() + 4;
    }

    if (originalBatchesOnly.length > 0) {
      curY = drawSubHeading('Cutting Work Batches — Original Issued & Received Log', curY, sectionHeading);
      const batchBody = originalBatchesOnly.map((b, idx) => [
        idx + 1,
        formatDate(b.date),
        b.billNo ? `Bill: ${b.billNo}` : '-',
        b.cutterName,
        b.article,
        `Size ${b.size}`,
        b.type === 'GIVE' ? 'Issued' : b.type === 'RETURN' ? 'Returned' : 'Received',
        b.qty.toLocaleString(),
        b.status,
        b.notes || '-'
      ]);

      const startPage = doc.getNumberOfPages();
      autoTable(doc, {
        startY: curY,
        margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
        theme: 'grid',
        head: [['#', 'Date', 'Bill / GP No', 'Cutter Name', 'Article', 'Size', 'Batch Type', 'Qty (Pairs)', 'Status', 'Notes']],
        body: batchBody,
        styles: { fontSize: 7.2, cellPadding: 1.7, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
        headStyles: { fillColor: [217, 119, 6], textColor: 255, fontStyle: 'bold', fontSize: 7.2 },
        columnStyles: {
          0: { halign: 'center', cellWidth: 7 },
          7: { halign: 'right', fontStyle: 'bold' }
        }
      });
      const endPage = doc.getNumberOfPages();
      registerPageRange(startPage, endPage, sectionHeading);
      curY = getAutoTableFinalY() + 4;
    }

    // Transfer History Sub-Table 1 (Transferred Out to Other Orders) — hide when empty
    if (cuttingTransferOutRows.length > 0) {
      curY = drawSubHeading('TRANSFER HISTORY - CUTTING TRANSFERRED TO OTHER ORDERS', curY, sectionHeading);
      const outTotal = cuttingTransferOutRows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
      const outBody: Array<Array<string | number>> = cuttingTransferOutRows.map(r => [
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
      ]);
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

      const startPage = doc.getNumberOfPages();
      autoTable(doc, {
        startY: curY,
        margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
        theme: 'grid',
        head: [['Date', 'From Order', 'From Article', 'From Size', 'Transfer Qty', 'To Order / To PO', 'To Article', 'To Size', 'Note', 'Transferred By']],
        body: outBody,
        styles: { fontSize: 7, cellPadding: 1.7, textColor: [30, 41, 59], lineColor: [253, 186, 116] },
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
      const endPage = doc.getNumberOfPages();
      registerPageRange(startPage, endPage, sectionHeading);
      curY = getAutoTableFinalY() + 4;
    }

    // Transfer History Sub-Table 2 (Received In from Other Orders) — hide when empty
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

      const startPage = doc.getNumberOfPages();
      autoTable(doc, {
        startY: curY,
        margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
        theme: 'grid',
        head: [['Date', 'From Order', 'From Article', 'From Size', 'Transfer Qty', 'To Order / To PO', 'To Article', 'To Size', 'Note', 'Transferred By']],
        body: inBody,
        styles: { fontSize: 7, cellPadding: 1.7, textColor: [30, 41, 59], lineColor: [167, 243, 208] },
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
      const endPage = doc.getNumberOfPages();
      registerPageRange(startPage, endPage, sectionHeading);
      curY = getAutoTableFinalY() + 4;
    }

    return curY;
  };

  // Helper: Render Stitching Section (hidden if zero stitching records exist)
  const renderStitchingSection = (startY: number, sectionHeading: string): number => {
    if (stitchingHistory.length === 0 && stitchingOrders.length === 0) {
      return startY;
    }
    const curY = drawSubHeading('Stitching Production & Receipt Details', startY, sectionHeading);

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
    } else {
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
    }

    const startPage = doc.getNumberOfPages();
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['#', 'Date', 'Stitcher Name', 'Article', 'Type / Status', 'Quantity (Pairs)', 'Remarks']],
      body: stitchingBody,
      styles: { fontSize: 7.4, cellPadding: 1.8, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: 'bold', fontSize: 7.4 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        5: { halign: 'right', fontStyle: 'bold' }
      }
    });
    const endPage = doc.getNumberOfPages();
    registerPageRange(startPage, endPage, sectionHeading);
    return getAutoTableFinalY() + 4;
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

  // Helper: Render Delivery History Section (hidden when empty unless explicitly requested alone)
  const renderDeliverySection = (startY: number, sectionHeading: string): number => {
    if (deliveryRows.length === 0) {
      return startY;
    }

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
      rawDates[0] === rawDates[rawDates.length - 1]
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
        `${qtyNum.toLocaleString()} Pairs`,
        d.deliveredTo || order.customerName || '-',
        d.vehicleNo || '-',
        d.driverName || '-',
        isReturn ? 'RETURN INWARD' : 'DELIVERED'
      ];
    });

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
  let finalRenderedY = contentTopY;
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
      y = renderDeliverySection(y, sectionHeading);
    } else if (sectionKey === 'order_status') {
      y = renderOrderStatusSection(y, sectionHeading);
    } else if (sectionKey === 'original_order') {
      y = renderOriginalOrderSection(y, sectionHeading);
    } else if (sectionKey === 'review_order') {
      y = renderReviewOrderSection(y, sectionHeading);
    } else if (sectionKey === 'live_progress' || sectionKey === 'summary') {
      y = renderSummarySection(y, sectionHeading);
    } else if (sectionKey === 'cutting_detail') {
      y = renderCuttingSection(y, sectionHeading);
    } else if (sectionKey === 'delivery_detail') {
      y = renderDeliverySection(y, sectionHeading);
    } else if (sectionKey === 'order_history') {
      y = renderOrderHistorySection(y, sectionHeading);
    }
    finalRenderedY = y;
  });

  const printedAt = formatPrintDateTime(new Date());
  const lastHeading = pageSectionMap.get(doc.getNumberOfPages()) || SECTION_HEADINGS[selectedSections[0]] || 'ORDER REPORT';
  drawInlineSignatureFooter(doc, Math.max(contentTopY + 4, finalRenderedY - 3), {
    marginX,
    pageWidth,
    pageHeight,
    contentTopY,
    printedAt,
    onAddPage: () => {
      pageSectionMap.set(doc.getNumberOfPages(), lastHeading);
    }
  });

  // Final Pass: Draw compact consistent A4 Company/Order Header & tiny Page No on EVERY page
  const totalPages = doc.getNumberOfPages();
  const customSub =
    factoryName && factoryName.trim() && factoryName.trim().toLowerCase() !== 'glove factory erp'
      ? factoryName.trim()
      : '';

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    doc.setPage(pageNum);
    const heading = pageSectionMap.get(pageNum) || SECTION_HEADINGS[selectedSections[0]] || 'ORDER REPORT';

    // Compact Top Brand Strip (y = 4..12.5)
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, 4, pageWidth - marginX * 2, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text('Glove Factory ERP', marginX + 3, 9.6);

    if (customSub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(203, 213, 225);
      doc.text(customSub, marginX + 43, 9.6);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(191, 219, 254);
    doc.text(
      `Status: ${totals.isOrderCompleted ? 'Completed' : order.status || 'In Progress'}`,
      pageWidth - marginX - 3,
      9.6,
      { align: 'right' }
    );

    // Compact Order Metadata Strip (y = 12.5..24.5)
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, 12.5, pageWidth - marginX * 2, 12, 'FD');

    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.text('Order No:', marginX + 2.5, 17);
    doc.text('Customer:', marginX + 58, 17);
    doc.text('Order Date:', marginX + 2.5, 22);
    doc.text('Delivery Date:', marginX + 58, 22);
    doc.text('Ordered:', marginX + 125, 17);
    doc.text('Deliv / Bal:', marginX + 125, 22);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`#${order.orderNo}`, marginX + 18, 17);
    doc.text(String(order.customerName || '-').slice(0, 34), marginX + 75, 17);
    doc.setFont('helvetica', 'normal');
    doc.text(formatDate(order.orderDate), marginX + 20, 22);
    doc.text(formatDate(order.deliveryDate), marginX + 79, 22);
    doc.setFont('helvetica', 'bold');
    doc.text(`${totals.totalOriginalPairs.toLocaleString()} Pairs`, marginX + 141, 17);
    doc.text(
      `${totals.totalDeliveredPairs.toLocaleString()} / ${totals.remainingToDeliverPairs.toLocaleString()}`,
      marginX + 144,
      22
    );

    // Compact Section Heading Bar (y = 25.5..32)
    doc.setFillColor(30, 58, 138);
    doc.rect(marginX, 25.5, pageWidth - marginX * 2, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(255, 255, 255);
    doc.text(heading, marginX + 2.5, 30);

    drawPageNumberBottom(doc, pageNum, totalPages, marginX, pageWidth, pageHeight);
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
  const marginX = 11;
  const contentTopY = PDF_CONTENT_TOP_Y;
  const marginBottom = PDF_MARGIN_BOTTOM;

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
    styles: { fontSize: 7.8, cellPadding: 2, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', fontSize: 7.8 },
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

  const lastTableY =
    typeof (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY === 'number'
      ? (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable!.finalY!
      : contentTopY;
  const printedAt = formatPrintDateTime(new Date());
  drawInlineSignatureFooter(doc, lastTableY, {
    marginX,
    pageWidth,
    pageHeight,
    contentTopY,
    printedAt
  });

  const totalPages = doc.getNumberOfPages();
  const customSub =
    factoryName && factoryName.trim() && factoryName.trim().toLowerCase() !== 'glove factory erp'
      ? factoryName.trim()
      : '';

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    doc.setPage(pageNum);
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, 4, pageWidth - marginX * 2, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text('Glove Factory ERP', marginX + 3, 9.6);
    if (customSub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(203, 213, 225);
      doc.text(customSub, marginX + 43, 9.6);
    }

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, 12.5, pageWidth - marginX * 2, 12, 'FD');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.text('Order No:', marginX + 2.5, 17);
    doc.text('Customer:', marginX + 58, 17);
    doc.text('Order Date:', marginX + 2.5, 22);
    doc.text('Bills Count:', marginX + 58, 22);
    doc.setTextColor(15, 23, 42);
    doc.text(`#${order.orderNo}`, marginX + 18, 17);
    doc.text(String(order.customerName || '-').slice(0, 34), marginX + 75, 17);
    doc.setFont('helvetica', 'normal');
    doc.text(formatDate(order.orderDate), marginX + 20, 22);
    doc.text(`${bills.length} Bill(s)`, marginX + 78, 22);

    doc.setFillColor(30, 58, 138);
    doc.rect(marginX, 25.5, pageWidth - marginX * 2, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(255, 255, 255);
    doc.text('ORDER BILLS & INVOICES SUMMARY', marginX + 2.5, 30);

    drawPageNumberBottom(doc, pageNum, totalPages, marginX, pageWidth, pageHeight);
  }

  const safeOrderSlug = (order.orderNo || order.id || 'order').replace(/[^a-z0-9_-]+/gi, '-');
  const fileName = `${safeOrderSlug}-bills.pdf`;
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  return { doc, blob, blobUrl, fileName };
};

export interface ArticlePdfContractRow {
  size: string;
  originalPairs: number;
  rate: number | null;
}

export interface ArticlePdfCuttingRow {
  srNo: number;
  date: string;
  billNo: string;
  cutterType: string;
  article: string;
  size: string;
  pairs: number;
  rateTag: string;
  status: string;
  notes?: string;
}

export interface ArticlePdfTransferRow {
  date: string;
  fromOrderLabel: string;
  toOrderLabel: string;
  size: string;
  pairs: number;
  note?: string;
  direction: 'out' | 'in';
}

export interface ArticlePdfDeliveryRow {
  date: string;
  size: string;
  pairs: number;
}

export interface ArticleCuttingPdfInput {
  factoryName?: string;
  customerName: string;
  orderNo: string;
  orderDate: string;
  articleName: string;
  sizeName?: string;
  contractRows: ArticlePdfContractRow[];
  cuttingRows: ArticlePdfCuttingRow[];
  transferRows?: ArticlePdfTransferRow[];
  deliveryRows: ArticlePdfDeliveryRow[];
  summary: {
    totalOriginal: number;
    totalCuttingReceived: number;
    totalDelivered: number;
    remainingBalance: number;
  };
}

export const generateArticleCuttingPdfDocument = (
  input: ArticleCuttingPdfInput
): GeneratedOrderPdfResult => {
  const {
    factoryName,
    customerName,
    orderNo,
    orderDate,
    articleName,
    sizeName,
    contractRows,
    cuttingRows,
    transferRows = [],
    deliveryRows,
    summary
  } = input;
  const cleanTargetSize = (sizeName || '').trim().replace(/^size\s*/i, '').trim();
  const isSizeReport = Boolean(cleanTargetSize && cleanTargetSize !== '-');

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 9;
  const contentTopY = PDF_CONTENT_TOP_Y;
  const marginBottom = PDF_MARGIN_BOTTOM;

  const getFinalY = (): number => {
    const last = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    return typeof last?.finalY === 'number' ? last.finalY : contentTopY;
  };

  const ensureSpace = (currentY: number, neededMm: number): number => {
    if (currentY + neededMm > pageHeight - marginBottom) {
      doc.addPage();
      return contentTopY;
    }
    return currentY;
  };

  const drawSubHeading = (title: string, y: number, minBodyMm = 16): number => {
    const safeY = ensureSpace(y, 8 + minBodyMm);
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(marginX, safeY, pageWidth - marginX * 2, 6.2, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(15, 23, 42);
    doc.text(title, marginX + 2.5, safeY + 4.3);
    return safeY + 7.4;
  };

  let curY = contentTopY;

  // 1. MAIN TABLE — CUTTING HISTORY FOR THIS ARTICLE (OR SIZE) ONLY
  if (cuttingRows.length > 0) {
    const filteredCuttingSum = cuttingRows.reduce((s, r) => s + (Number(r.pairs) || 0), 0);
    if (isSizeReport) {
      curY = drawSubHeading(
        `Order: ${orderNo || '-'} | Article: ${articleName} | SIZE ${cleanTargetSize} REPORT (${cuttingRows.length} Entries)`,
        curY,
        18
      );
      const sizeBody: Array<Array<string | number>> = cuttingRows.map(r => [
        formatDate(r.date),
        r.cutterType || '-',
        r.article || articleName,
        r.size ? `Size ${r.size}` : `Size ${cleanTargetSize}`,
        r.pairs.toLocaleString(),
        (r.notes && r.notes.trim()) || r.status || '-'
      ]);
      sizeBody.push([
        'TOTAL',
        '',
        articleName,
        `Size ${cleanTargetSize}`,
        filteredCuttingSum.toLocaleString(),
        'Pairs'
      ]);

      autoTable(doc, {
        startY: curY,
        margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
        theme: 'grid',
        head: [['Date', 'Cutter', 'Article', 'Size', 'Pairs', 'Note']],
        body: sizeBody,
        styles: {
          fontSize: 7.8,
          cellPadding: 1.7,
          textColor: [30, 41, 59],
          lineColor: [203, 213, 225],
          overflow: 'linebreak'
        },
        headStyles: {
          fillColor: [180, 83, 9],
          textColor: 255,
          fontStyle: 'bold',
          fontSize: 7.8
        },
        columnStyles: {
          0: { cellWidth: 24 },
          1: { cellWidth: 38 },
          2: { cellWidth: 42 },
          3: { cellWidth: 20 },
          4: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
          5: { cellWidth: 46 }
        },
        didParseCell: data => {
          const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
          if (firstVal === 'TOTAL') {
            data.cell.styles.fillColor = [254, 243, 199];
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.textColor = [120, 53, 15];
          }
        }
      });
    } else {
      curY = drawSubHeading(`CUTTING HISTORY — ${articleName} ONLY (${cuttingRows.length} Entries)`, curY, 18);
      const cuttingBody: Array<Array<string | number>> = cuttingRows.map((r, idx) => [
        String(r.srNo || idx + 1),
        formatDate(r.date),
        r.billNo && r.billNo.trim() ? r.billNo.trim() : '-',
        r.cutterType || '-',
        r.article || articleName,
        r.size ? `Size ${r.size}` : '-',
        r.pairs.toLocaleString(),
        r.rateTag || '-',
        r.status || 'Cutting Received'
      ]);

      cuttingBody.push([
        '',
        'TOTAL CUTTING RECEIVED',
        '',
        '',
        '',
        '',
        summary.totalCuttingReceived.toLocaleString(),
        '',
        'Pairs'
      ]);

      autoTable(doc, {
        startY: curY,
        margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
        theme: 'grid',
        head: [[
          'Sr No',
          'Date',
          'Bill / Gate Pass No',
          'Cutter / Type',
          'Article',
          'Size',
          'Pairs',
          'Rate / Tag',
          'Status'
        ]],
        body: cuttingBody,
        styles: {
          fontSize: 7.3,
          cellPadding: 1.5,
          textColor: [30, 41, 59],
          lineColor: [203, 213, 225],
          overflow: 'linebreak'
        },
        headStyles: {
          fillColor: [180, 83, 9],
          textColor: 255,
          fontStyle: 'bold',
          fontSize: 7.3
        },
        columnStyles: {
          0: { cellWidth: 10, halign: 'center' },
          1: { cellWidth: 21 },
          2: { cellWidth: 22 },
          3: { cellWidth: 29 },
          4: { cellWidth: 23 },
          5: { cellWidth: 15 },
          6: { cellWidth: 17, halign: 'right', fontStyle: 'bold' },
          7: { cellWidth: 26 },
          8: { cellWidth: 29 }
        },
        didParseCell: data => {
          const secondVal = Array.isArray(data.row.raw) ? String(data.row.raw[1] ?? '') : '';
          if (secondVal === 'TOTAL CUTTING RECEIVED') {
            data.cell.styles.fillColor = [254, 243, 199];
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.textColor = [120, 53, 15];
          }
        }
      });
    }
    curY = getFinalY() + 3.5;
  }

  // 2. TRANSFER HISTORY FOR THIS ARTICLE (OUT & IN) — STRICTLY HIDDEN WHEN EMPTY
  const transferOutRows = transferRows.filter(t => t.direction === 'out' && (Number(t.pairs) || 0) > 0);
  const transferInRows = transferRows.filter(t => t.direction === 'in' && (Number(t.pairs) || 0) > 0);

  if (transferOutRows.length > 0) {
    const outTotal = transferOutRows.reduce((s, t) => s + t.pairs, 0);
    curY = drawSubHeading(
      `TRANSFER HISTORY — CUTTING TRANSFERRED TO OTHER ORDERS (${articleName})`,
      curY,
      16
    );
    const outBody: Array<Array<string | number>> = transferOutRows.map(t => [
      `${t.fromOrderLabel} -> ${t.toOrderLabel}`,
      formatDate(t.date),
      `Size ${t.size || '-'}`,
      t.pairs.toLocaleString(),
      t.note || '-'
    ]);
    outBody.push(['TOTAL TRANSFERRED OUT', '', '', outTotal.toLocaleString(), '']);

    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['From Order -> To Order', 'Date', 'Size', 'Pairs', 'Note']],
      body: outBody,
      styles: { fontSize: 7.5, cellPadding: 1.5, textColor: [30, 41, 59], lineColor: [253, 186, 116] },
      headStyles: { fillColor: [194, 65, 12], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      columnStyles: {
        3: { halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal === 'TOTAL TRANSFERRED OUT') {
          data.cell.styles.fillColor = [255, 237, 213];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [154, 52, 18];
        }
      }
    });
    curY = getFinalY() + 3.5;
  }

  if (transferInRows.length > 0) {
    const inTotal = transferInRows.reduce((s, t) => s + t.pairs, 0);
    curY = drawSubHeading(
      `TRANSFER HISTORY — CUTTING RECEIVED FROM OTHER ORDERS (${articleName})`,
      curY,
      16
    );
    const inBody: Array<Array<string | number>> = transferInRows.map(t => [
      `${t.fromOrderLabel} -> ${t.toOrderLabel}`,
      formatDate(t.date),
      `Size ${t.size || '-'}`,
      `+${t.pairs.toLocaleString()}`,
      t.note || '-'
    ]);
    inBody.push(['TOTAL TRANSFERRED IN', '', '', `+${inTotal.toLocaleString()}`, '']);

    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['From Order -> To Order', 'Date', 'Size', 'Pairs', 'Note']],
      body: inBody,
      styles: { fontSize: 7.5, cellPadding: 1.5, textColor: [30, 41, 59], lineColor: [134, 239, 172] },
      headStyles: { fillColor: [21, 128, 61], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      columnStyles: {
        3: { halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal === 'TOTAL TRANSFERRED IN') {
          data.cell.styles.fillColor = [220, 252, 231];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [20, 83, 45];
        }
      }
    });
    curY = getFinalY() + 3.5;
  }

  // 3. Size-wise Original Contract (hidden when empty)
  if (contractRows.length > 0) {
    curY = drawSubHeading(`Size-Wise Original Contract (${articleName})`, curY, 18);
    const contractBody: Array<Array<string | number>> = contractRows.map(r => [
      `Size ${r.size || '-'}`,
      r.originalPairs.toLocaleString(),
      r.rate !== null && Number.isFinite(r.rate) ? `Rs. ${r.rate.toLocaleString()}` : '-'
    ]);
    contractBody.push(['TOTAL CONTRACT', summary.totalOriginal.toLocaleString(), '']);

    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['Size', 'Original Pairs', 'Rate']],
      body: contractBody,
      styles: { fontSize: 7.5, cellPadding: 1.5, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      columnStyles: {
        1: { halign: 'right', fontStyle: 'bold' },
        2: { halign: 'right' }
      },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal === 'TOTAL CONTRACT') {
          data.cell.styles.fillColor = [239, 246, 255];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [30, 64, 175];
        }
      }
    });
    curY = getFinalY() + 3.5;
  }

  // 4. Delivery / Cut to Pack for THIS Article only (STRICTLY HIDDEN WHEN 0 DELIVERY ROWS)
  if (deliveryRows.length > 0) {
    curY = drawSubHeading(`Delivery / Cut to Pack (${articleName} Only)`, curY, 16);
    const deliveryBody: Array<Array<string | number>> = deliveryRows.map(r => [
      formatDate(r.date),
      `Size ${r.size || '-'}`,
      r.pairs.toLocaleString()
    ]);
    deliveryBody.push(['TOTAL DELIVERED', '', summary.totalDelivered.toLocaleString()]);

    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['Date', 'Size', 'Pairs']],
      body: deliveryBody,
      styles: { fontSize: 7.5, cellPadding: 1.5, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [22, 101, 52], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      columnStyles: {
        2: { halign: 'right', fontStyle: 'bold' }
      },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal === 'TOTAL DELIVERED') {
          data.cell.styles.fillColor = [220, 252, 231];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [20, 83, 45];
        }
      }
    });
    curY = getFinalY() + 3.5;
  }

  // 5. TRANSACTION / SUMMARY at end of PDF (keep subheading + summary table together cleanly)
  curY = drawSubHeading(`ARTICLE TRANSACTION SUMMARY — ${articleName}`, curY, 16);
  autoTable(doc, {
    startY: curY,
    margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
    theme: 'grid',
    head: [[
      'Original Contract Pairs',
      'Total Cutting Received',
      'Total Delivered / Cut to Pack',
      'Remaining Balance'
    ]],
    body: [[
      `${summary.totalOriginal.toLocaleString()} Pairs`,
      `${summary.totalCuttingReceived.toLocaleString()} Pairs`,
      `${summary.totalDelivered.toLocaleString()} Pairs`,
      `${summary.remainingBalance.toLocaleString()} Pairs`
    ]],
    styles: {
      fontSize: 8.4,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      halign: 'center',
      lineColor: [148, 163, 184]
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 7.8,
      halign: 'center'
    },
    didParseCell: data => {
      if (data.section === 'body' && data.column.index === 3) {
        if (summary.remainingBalance < 0) {
          data.cell.styles.textColor = [220, 38, 38];
        } else if (summary.remainingBalance > 0) {
          data.cell.styles.textColor = [4, 120, 87];
        }
      }
    }
  });
  curY = getFinalY();

  const printedAt = formatPrintDateTime(new Date());
  drawInlineSignatureFooter(doc, curY, {
    marginX,
    pageWidth,
    pageHeight,
    contentTopY,
    printedAt
  });

  // Compact Brand Header + subtle bottom Page No across pages
  const totalPages = doc.getNumberOfPages();
  const customSub =
    factoryName && factoryName.trim() && factoryName.trim().toLowerCase() !== 'glove factory erp'
      ? factoryName.trim()
      : '';

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    doc.setPage(pageNum);
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, 4, pageWidth - marginX * 2, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text('Glove Factory ERP', marginX + 3, 9.6);
    if (customSub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(203, 213, 225);
      doc.text(customSub, marginX + 43, 9.6);
    }

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, 12.5, pageWidth - marginX * 2, 12, 'FD');
    doc.setFontSize(7.8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text('Customer Name:', marginX + 2.5, 17);
    doc.text('Order No:', marginX + 108, 17);
    doc.text('Article Name:', marginX + 2.5, 22);
    doc.text('Date:', marginX + 108, 22);

    doc.setTextColor(15, 23, 42);
    doc.text(String(customerName || '-').slice(0, 42), marginX + 28, 17);
    doc.text(orderNo ? `#${orderNo}` : '-', marginX + 125, 17);
    doc.text(String(articleName || '-').slice(0, 42), marginX + 24, 22);
    doc.setFont('helvetica', 'normal');
    doc.text(orderDate ? formatDate(orderDate) : '-', marginX + 118, 22);

    doc.setFillColor(30, 58, 138);
    doc.rect(marginX, 25.5, pageWidth - marginX * 2, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(255, 255, 255);
    doc.text(
      isSizeReport
        ? `Order: ${orderNo || '-'} | Article: ${articleName} | SIZE ${cleanTargetSize} REPORT`
        : `ARTICLE CUTTING HISTORY & SUMMARY — ${articleName}`,
      marginX + 2.5,
      30
    );

    drawPageNumberBottom(doc, pageNum, totalPages, marginX, pageWidth, pageHeight);
  }

  const cleanToken = (val: string, fallback: string) =>
    (val || fallback)
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || fallback;

  const fileName = `${cleanToken(customerName, 'Customer')}_${cleanToken(orderNo, 'Stock')}_${cleanToken(articleName, 'Article')}.pdf`;
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  return { doc, blob, blobUrl, fileName };
};

export interface DailyActivityClosingPdfInput {
  factoryName?: string;
  selectedDate: string;
  filterLabel: string;
  showCutting: boolean;
  showExport: boolean;
  showDelivered: boolean;
  summary: {
    cuttingReceivedToday: number;
    deliveredToday: number;
    exportOutToday: number;
    totalReceivedToday: number;
    closingBalance: number;
  };
  cuttingRows: Array<{
    date: string;
    orderNo: string;
    customer: string;
    article: string;
    billNo: string;
    sizeBreakdown: string;
    totalPairs: number;
  }>;
  exportRows: Array<{
    date: string;
    customerName: string;
    orderNo: string;
    article: string;
    billNos?: string;
    sizeBreakdown: string;
    totalPairsOut: number;
  }>;
  exportCustomerTotals: Array<{
    customerName: string;
    totalPairsOut: number;
  }>;
  deliveredRows: Array<{
    date: string;
    customerName: string;
    orderNo: string;
    article: string;
    gatePassNo: string;
    size: string;
    pairs: number;
  }>;
  materialRows?: Array<{
    date: string;
    billNo: string;
    partyName: string;
    article: string;
    unit: string;
    qty: number;
  }>;
  materialQtyToday?: number;
}

export const generateDailyActivityClosingPdfDocument = (
  input: DailyActivityClosingPdfInput
): GeneratedOrderPdfResult => {
  const {
    factoryName,
    selectedDate,
    filterLabel,
    showCutting,
    showExport,
    showDelivered,
    summary,
    cuttingRows,
    exportRows,
    exportCustomerTotals,
    deliveredRows,
    materialRows = [],
    materialQtyToday = 0
  } = input;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 11;
  const contentTopY = PDF_CONTENT_TOP_Y;
  const marginBottom = PDF_MARGIN_BOTTOM;

  const getFinalY = (): number => {
    const last = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    return typeof last?.finalY === 'number' ? last.finalY : contentTopY;
  };

  const ensureSpace = (currentY: number, neededMm: number): number => {
    if (currentY + neededMm > pageHeight - marginBottom) {
      doc.addPage();
      return contentTopY;
    }
    return currentY;
  };

  const drawSubHeading = (title: string, y: number, minBodyMm = 16): number => {
    const safeY = ensureSpace(y, 8 + minBodyMm);
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(marginX, safeY, pageWidth - marginX * 2, 6.2, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(title, marginX + 2.5, safeY + 4.3);
    return safeY + 7.5;
  };

  let curY = contentTopY;

  autoTable(doc, {
    startY: curY,
    margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
    theme: 'grid',
    head: [['Cutting Received Today', 'Cut to Pack / Delivered', 'Export / Out Today', 'Total Received Today']],
    body: [[
      `${summary.cuttingReceivedToday.toLocaleString()} Pairs`,
      `${summary.deliveredToday.toLocaleString()} Pairs`,
      `${summary.exportOutToday.toLocaleString()} Pairs`,
      `${summary.totalReceivedToday.toLocaleString()} Pairs`
    ]],
    styles: { fontSize: 8.2, cellPadding: 2.2, textColor: [15, 23, 42], fontStyle: 'bold', halign: 'center' },
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 7.4, halign: 'center' }
  });
  curY = getFinalY() + 4;

  if (showCutting && cuttingRows.length > 0) {
    curY = drawSubHeading('Section 1 — Cutting Detail', curY);
    const body = cuttingRows.map(r => [
      formatDate(r.date),
      r.orderNo || '-',
      r.customer || '-',
      r.article || '-',
      r.billNo || '-',
      r.sizeBreakdown || '-',
      r.totalPairs.toLocaleString()
    ]);
    body.push([
      'TOTAL',
      '',
      '',
      '',
      '',
      'Total Cutting Pairs:',
      summary.cuttingReceivedToday.toLocaleString()
    ]);

    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['Date', 'Order No', 'Customer', 'Article', 'Bill / GP No', 'Size-wise Cutting', 'Total Pairs']],
      body,
      styles: { fontSize: 7.4, cellPadding: 1.6, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [180, 83, 9], textColor: 255, fontStyle: 'bold', fontSize: 7.4 },
      columnStyles: { 6: { halign: 'right', fontStyle: 'bold' } },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal === 'TOTAL') {
          data.cell.styles.fillColor = [254, 243, 199];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [120, 53, 15];
        }
      }
    });
    curY = getFinalY() + 4;
  }

  if (showExport && exportRows.length > 0) {
    curY = drawSubHeading('Section 2 — Export / Out Detail', curY);
    const body = exportRows.map(r => [
      formatDate(r.date),
      r.billNos || '-',
      r.customerName || '-',
      r.orderNo || '-',
      r.article || '-',
      r.sizeBreakdown || '-',
      r.totalPairsOut.toLocaleString()
    ]);
    body.push([
      'TOTAL EXPORT',
      '',
      `${exportCustomerTotals.length} Customer(s)`,
      '',
      '',
      '',
      summary.exportOutToday.toLocaleString()
    ]);

    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['Date', 'Bill / GP No', 'Customer Name', 'Order No', 'Article', 'Size-wise Export', 'Total Pairs Out']],
      body,
      styles: { fontSize: 7.4, cellPadding: 1.6, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', fontSize: 7.4 },
      columnStyles: { 6: { halign: 'right', fontStyle: 'bold' } },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal === 'TOTAL EXPORT') {
          data.cell.styles.fillColor = [239, 246, 255];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [30, 64, 175];
        }
      }
    });
    curY = getFinalY() + 3.5;

    if (exportCustomerTotals.length > 0) {
      autoTable(doc, {
        startY: curY,
        margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
        theme: 'grid',
        head: [['Customer-Wise Export Summary', 'Total Pairs Out']],
        body: exportCustomerTotals.map(c => [c.customerName, `${c.totalPairsOut.toLocaleString()} Pairs`]),
        styles: { fontSize: 7.5, cellPadding: 1.6, textColor: [30, 41, 59] },
        headStyles: { fillColor: [71, 85, 105], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
        columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } }
      });
      curY = getFinalY() + 4;
    }
  }

  if (showDelivered && deliveredRows.length > 0) {
    curY = drawSubHeading('Section 3 — Cut to Pack / Delivered Detail', curY);
    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['Date', 'Gate Pass No', 'Customer', 'Order No', 'Article', 'Size', 'Delivered Pairs']],
      body: deliveredRows.map(r => [
        formatDate(r.date),
        r.gatePassNo || '-',
        r.customerName || '-',
        r.orderNo || '-',
        r.article || '-',
        r.size || '-',
        r.pairs.toLocaleString()
      ]),
      styles: { fontSize: 7.4, cellPadding: 1.6, textColor: [30, 41, 59] },
      headStyles: { fillColor: [22, 101, 52], textColor: 255, fontStyle: 'bold', fontSize: 7.4 },
      columnStyles: { 6: { halign: 'right', fontStyle: 'bold' } }
    });
    curY = getFinalY() + 4;
  }

  if (showDelivered && materialRows.length > 0) {
    curY = drawSubHeading('Section 4 — Material Receipt Detail (Excluded from Export & Pairs)', curY);
    const matBody = materialRows.map(r => [
      formatDate(r.date),
      r.billNo || '-',
      r.partyName || '-',
      r.article || '-',
      r.unit || 'PCS',
      r.qty.toLocaleString()
    ]);
    matBody.push([
      'TOTAL MATERIAL',
      '',
      `${materialRows.length} Entry(s)`,
      '',
      '',
      `${materialQtyToday.toLocaleString()} Qty`
    ]);

    autoTable(doc, {
      startY: curY,
      margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
      theme: 'grid',
      head: [['Date', 'Bill No', 'Party Name', 'Material / Article', 'Unit / Size', 'Qty Received']],
      body: matBody,
      styles: { fontSize: 7.4, cellPadding: 1.6, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      headStyles: { fillColor: [109, 40, 217], textColor: 255, fontStyle: 'bold', fontSize: 7.4 },
      columnStyles: { 5: { halign: 'right', fontStyle: 'bold' } },
      didParseCell: data => {
        const firstVal = Array.isArray(data.row.raw) ? String(data.row.raw[0] ?? '') : '';
        if (firstVal === 'TOTAL MATERIAL') {
          data.cell.styles.fillColor = [245, 243, 255];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = [91, 33, 182];
        }
      }
    });
    curY = getFinalY() + 4;
  }

  // Closing Report Box
  curY = ensureSpace(curY, 20);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(30, 58, 138);
  doc.roundedRect(marginX, curY, pageWidth - marginX * 2, 15.5, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(30, 58, 138);
  doc.text(`Closing Report - ${formatDate(selectedDate)}`, marginX + 3.5, curY + 5.5);
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Total Cutting Received (${summary.cuttingReceivedToday.toLocaleString()}) - Total Delivered (${summary.deliveredToday.toLocaleString()}) - Total Export (${summary.exportOutToday.toLocaleString()}) = Balance (${summary.closingBalance.toLocaleString()} Pairs)`,
    marginX + 3.5,
    curY + 11.5
  );
  curY += 15.5;

  const printedAt = formatPrintDateTime(new Date());
  drawInlineSignatureFooter(doc, curY, {
    marginX,
    pageWidth,
    pageHeight,
    contentTopY,
    printedAt
  });

  const totalPages = doc.getNumberOfPages();
  const customSub =
    factoryName && factoryName.trim() && factoryName.trim().toLowerCase() !== 'glove factory erp'
      ? factoryName.trim()
      : '';

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    doc.setPage(pageNum);
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, 4, pageWidth - marginX * 2, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text('Glove Factory ERP', marginX + 3, 9.6);
    if (customSub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(203, 213, 225);
      doc.text(customSub, marginX + 43, 9.6);
    }

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, 12.5, pageWidth - marginX * 2, 12, 'FD');
    doc.setFontSize(7.8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text('Report Date:', marginX + 2.5, 17);
    doc.text('View Filter:', marginX + 95, 17);
    doc.text('Closing Balance:', marginX + 2.5, 22);
    doc.setTextColor(15, 23, 42);
    doc.text(formatDate(selectedDate), marginX + 23, 17);
    doc.text(filterLabel, marginX + 114, 17);
    doc.text(`${summary.closingBalance.toLocaleString()} Pairs`, marginX + 30, 22);

    doc.setFillColor(30, 58, 138);
    doc.rect(marginX, 25.5, pageWidth - marginX * 2, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(255, 255, 255);
    doc.text(`DAILY ACTIVITY & CLOSING REPORT — ${formatDate(selectedDate)}`, marginX + 2.5, 30);

    drawPageNumberBottom(doc, pageNum, totalPages, marginX, pageWidth, pageHeight);
  }

  const fileName = `Closing_Report_${selectedDate}.pdf`;
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  return { doc, blob, blobUrl, fileName };
};

export const DAILY_PAGE_TYPE_LABELS: Record<DailyPageType, string> = {
  cutting: 'Cutting Detail',
  export: 'Export / Out Detail',
  delivered: 'Cut to Pack / Delivered Detail',
  receiving: 'Receiving Detail',
  other: 'Other Detail'
};

export const generateDailyPagePdfDocument = (
  dailyPage: DailyPage,
  factoryName?: string
): GeneratedOrderPdfResult => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 11;
  const contentTopY = PDF_CONTENT_TOP_Y;
  const marginBottom = PDF_MARGIN_BOTTOM;

  const typeLabel = DAILY_PAGE_TYPE_LABELS[dailyPage.type] || 'Daily Detail';
  const formattedDate = formatDate(dailyPage.date);
  const rows = Array.isArray(dailyPage.rows) ? dailyPage.rows : [];
  const totalPairs = rows.reduce((s, r) => s + (Number(r.pairs) || 0), 0);

  const isOther = dailyPage.type === 'other';
  const head = isOther
    ? [['Sr No', 'Party / Ref', 'Description / Item', 'Article', 'Size', 'Pairs / Qty', 'Bill / Ref No', 'Note']]
    : [['Sr No', 'Customer / Party', 'Order No', 'Article', 'Size', 'Pairs', 'Bill / Gate Pass No', 'Cutter / Note']];

  const body: string[][] =
    rows.length > 0
      ? rows.map((r, idx) => {
          const partyOrCust =
            dailyPage.type === 'receiving' || dailyPage.type === 'other'
              ? r.partyName || r.customerName || '-'
              : r.customerName || r.partyName || '-';
          const gpOrBill = [r.billNo ? `Bill: ${r.billNo}` : '', r.gatePassNo ? `GP: ${r.gatePassNo}` : '']
            .filter(Boolean)
            .join(' / ') || '-';
          if (isOther) {
            return [
              String(idx + 1),
              partyOrCust,
              r.description || '-',
              r.article || '-',
              r.size || '-',
              (Number(r.pairs) || 0).toLocaleString(),
              gpOrBill,
              r.notes || '-'
            ];
          }
          return [
            String(idx + 1),
            partyOrCust,
            r.orderNo || '-',
            r.article || '-',
            r.size || '-',
            (Number(r.pairs) || 0).toLocaleString(),
            gpOrBill,
            dailyPage.type === 'cutting'
              ? r.cutterName || r.notes || '-'
              : r.notes || r.description || '-'
          ];
        })
      : [['-', 'No rows entered on this page', '-', '-', '-', '0', '-', '-']];

  body.push([
    'TOTAL',
    `${rows.length} Entry Row(s)`,
    '',
    '',
    'Total:',
    `${totalPairs.toLocaleString()} Pairs`,
    '',
    ''
  ]);

  autoTable(doc, {
    startY: contentTopY,
    margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
    theme: 'grid',
    head,
    body,
    styles: {
      fontSize: 7.6,
      cellPadding: 1.8,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      valign: 'middle'
    },
    headStyles: {
      fillColor: [30, 58, 138],
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 7.5
    },
    columnStyles: {
      0: { cellWidth: 11, halign: 'center' },
      5: { halign: 'right', fontStyle: 'bold' }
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

  const lastTableY =
    typeof (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY === 'number'
      ? (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable!.finalY!
      : contentTopY;
  const printedAt = formatPrintDateTime(new Date());
  drawInlineSignatureFooter(doc, lastTableY, {
    marginX,
    pageWidth,
    pageHeight,
    contentTopY,
    printedAt
  });

  const totalPages = doc.getNumberOfPages();
  const customSub =
    factoryName && factoryName.trim() && factoryName.trim().toLowerCase() !== 'glove factory erp'
      ? factoryName.trim()
      : '';

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    doc.setPage(pageNum);
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, 4, pageWidth - marginX * 2, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text('Glove Factory ERP', marginX + 3, 9.6);
    if (customSub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(203, 213, 225);
      doc.text(customSub, marginX + 43, 9.6);
    }

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, 12.5, pageWidth - marginX * 2, 12, 'FD');
    doc.setFontSize(7.8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text('Date:', marginX + 2.5, 17);
    doc.text('Page Type:', marginX + 66, 17);
    doc.text('Total Pairs:', marginX + 138, 17);
    doc.text('Note / Title:', marginX + 2.5, 22);
    doc.setTextColor(15, 23, 42);
    doc.text(formattedDate, marginX + 13, 17);
    doc.text(typeLabel, marginX + 85, 17);
    doc.text(`${totalPairs.toLocaleString()} Pairs`, marginX + 157, 17);
    doc.setFont('helvetica', 'normal');
    doc.text(dailyPage.title?.trim() || '-', marginX + 22, 22, { maxWidth: pageWidth - marginX * 2 - 26 });

    doc.setFillColor(30, 58, 138);
    doc.rect(marginX, 25.5, pageWidth - marginX * 2, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(255, 255, 255);
    doc.text(`Daily Activity - ${formattedDate} - ${typeLabel}`, marginX + 2.5, 30);

    drawPageNumberBottom(doc, pageNum, totalPages, marginX, pageWidth, pageHeight);
  }

  const safeType = typeLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const fileName = `Daily_Activity_${dailyPage.date}_${safeType}.pdf`;
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  return { doc, blob, blobUrl, fileName };
};

export interface CompanyActiveOrderPreviewRow {
  key: string;
  orderId: string;
  orderNo: string;
  companyName?: string;
  issueDate: string;
  closeDate: string;
  article: string;
  size: string;
  orderQty: number;
  cuttingReceiveQty: number;
  cuttingBalance: number;
  deliveryQty: number;
  deliveryBalance: number;
  isFirstInOrder: boolean;
  isFirstInArticle: boolean;
  orderGroupIndex: number;
  status: string;
}

const formatPoStatusNum = (val: number): string => {
  const n = Number(val) || 0;
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
};

const COMPACT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const formatCompactReportDate = (raw?: string): string => {
  const clean = (raw || '').trim();
  if (!clean) return '-';
  const ymdMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    const day = ymdMatch[3];
    const monthIdx = Number(ymdMatch[2]) - 1;
    const monthName = COMPACT_MONTHS[monthIdx] || ymdMatch[2];
    return `${day} ${monthName}`;
  }
  return formatDate(clean) || clean;
};

export const buildCompanyActiveOrdersPreviewRows = (params: {
  orders: CustomerOrder[];
  deliveryHistory: DeliveryHistoryEntry[];
  orderDispatchHistory?: OrderDispatchHistory[];
  deletedDeliveryIds?: Set<string> | string[];
  cuttingEntries?: CuttingEntry[];
  cuttingTransactions?: CuttingTransaction[];
  cuttings?: Cutting[];
  deletedCuttingIds?: Set<string> | string[];
  extraCuttingTransfers?: ExtraCuttingTransfer[];
  cuttingStockTransfers?: CuttingStockTransfer[];
  extraCuttingSales?: ExtraCuttingSale[];
  exportBills?: import('../types/factory').ExportBill[];
  mode?: 'active' | 'complete';
}): CompanyActiveOrderPreviewRow[] => {
  const {
    orders,
    deliveryHistory,
    orderDispatchHistory = [],
    deletedDeliveryIds,
    cuttingEntries = [],
    cuttingTransactions = [],
    cuttings = [],
    deletedCuttingIds,
    extraCuttingTransfers = [],
    cuttingStockTransfers = [],
    extraCuttingSales = [],
    exportBills = [],
    mode = 'active'
  } = params;

  const targetOrders = (orders || []).filter(o =>
    mode === 'complete' ? isOrderInactiveStatus(o.status) : !isOrderInactiveStatus(o.status)
  );
  const rows: CompanyActiveOrderPreviewRow[] = [];
  let orderGroupCounter = 0;

  targetOrders.forEach(order => {
    const currentOrderGroupIndex = orderGroupCounter++;
    const metrics = getOrderDerivedMetrics({
      order,
      deliveryHistory,
      orderDispatchHistory,
      deletedDeliveryIds,
      cuttingEntries,
      cuttingTransactions,
      cuttings,
      deletedCuttingIds,
      extraCuttingTransfers,
      cuttingStockTransfers,
      extraCuttingSales,
      exportBills
    });

    const orderNoDisplay = order.orderNo || order.poNo || order.id;
    const companyDisplay = (order.customerName || '-').trim() || '-';
    const issueDate = order.orderDate || (order.createdAt ? order.createdAt.slice(0, 10) : '');
    const closeDate = order.deliveryDate || '';

    const rawSizeRows = metrics.sizeRows.filter(
      sr => sr.ordered > 0 || sr.cuttingReceived > 0 || sr.delivered !== 0
    );

    if (rawSizeRows.length === 0) {
      const orderQty = metrics.orderedQty;
      const cuttingReceiveQty = metrics.cuttingReceived;
      const deliveryQty = metrics.delivered;
      const fallbackArticle = (
        order.items?.[0]?.title ||
        order.items?.[0]?.article ||
        order.article ||
        'Glove Article'
      ).trim();
      rows.push({
        key: `${order.id}__default`,
        orderId: order.id,
        orderNo: orderNoDisplay,
        companyName: companyDisplay,
        issueDate,
        closeDate,
        article: fallbackArticle,
        size: '-',
        orderQty,
        cuttingReceiveQty,
        cuttingBalance: orderQty - cuttingReceiveQty,
        deliveryQty,
        deliveryBalance: orderQty - deliveryQty,
        isFirstInOrder: true,
        isFirstInArticle: true,
        orderGroupIndex: currentOrderGroupIndex,
        status: order.status || (mode === 'complete' ? 'Completed' : 'Active')
      });
      return;
    }

    // Group size rows by article while preserving order-level first flag and article-level first flag
    const articleGroups: Array<{ article: string; sizeRows: typeof rawSizeRows }> = [];
    const articleGroupIndexMap = new Map<string, number>();

    rawSizeRows.forEach(sr => {
      const artKey = normalizeTextKey(sr.article);
      const existingIdx = articleGroupIndexMap.get(artKey);
      if (existingIdx !== undefined) {
        articleGroups[existingIdx].sizeRows.push(sr);
      } else {
        articleGroupIndexMap.set(artKey, articleGroups.length);
        articleGroups.push({
          article: sr.article,
          sizeRows: [sr]
        });
      }
    });

    let emittedOrderRow = false;
    articleGroups.forEach(group => {
      group.sizeRows.forEach((sr, szIdx) => {
        const isFirstInOrder = !emittedOrderRow;
        const isFirstInArticle = szIdx === 0;
        emittedOrderRow = true;

        const orderQty = sr.ordered;
        const cuttingReceiveQty = sr.cuttingReceived;
        const deliveryQty = sr.delivered;

        rows.push({
          key: `${order.id}___${sr.key}`,
          orderId: order.id,
          orderNo: orderNoDisplay,
          companyName: companyDisplay,
          issueDate,
          closeDate,
          article: group.article,
          size: sr.size || '-',
          orderQty,
          cuttingReceiveQty,
          cuttingBalance: orderQty - cuttingReceiveQty,
          deliveryQty,
          deliveryBalance: orderQty - deliveryQty,
          isFirstInOrder,
          isFirstInArticle,
          orderGroupIndex: currentOrderGroupIndex,
          status: order.status || (mode === 'complete' ? 'Completed' : 'Active')
        });
      });
    });
  });

  return rows;
};

export const generateCompanyActiveOrdersPdf = (params: {
  companyName: string;
  companyAddress?: string;
  factoryName?: string;
  reportMode?: 'active' | 'complete';
  isAllCompanies?: boolean;
  rows: CompanyActiveOrderPreviewRow[];
}): GeneratedOrderPdfResult => {
  const { companyName, reportMode = 'active', isAllCompanies = false, rows } = params;
  const effectiveMode = isAllCompanies ? 'active' : reportMode;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 8;
  const contentTopY = 34;
  const marginBottom = 14;
  const todayStr = formatDate(getTodayKarachiDate()) || getTodayKarachiDate();

  const totalOrdersCount = new Set(rows.map(r => r.orderId)).size;
  const totalOrderQty = rows.reduce((s, r) => s + r.orderQty, 0);
  const totalCuttingReceive = rows.reduce((s, r) => s + r.cuttingReceiveQty, 0);
  const totalCuttingBalance = rows.reduce((s, r) => s + r.cuttingBalance, 0);
  const totalDeliveryQty = rows.reduce((s, r) => s + r.deliveryQty, 0);
  const totalDeliveryBalance = rows.reduce((s, r) => s + r.deliveryBalance, 0);

  const cuttingBalColIdx = isAllCompanies ? 8 : 7;
  const deliveryBalColIdx = isAllCompanies ? 10 : 9;

  const body: Array<Array<string | number>> = rows.map(r =>
    isAllCompanies
      ? [
          r.isFirstInOrder ? r.orderNo : '',
          r.isFirstInOrder ? r.companyName || '-' : '',
          r.isFirstInOrder ? formatCompactReportDate(r.issueDate) : '',
          r.isFirstInOrder ? formatCompactReportDate(r.closeDate) : '',
          r.isFirstInArticle ? r.article : '',
          r.size || '-',
          formatPoStatusNum(r.orderQty),
          formatPoStatusNum(r.cuttingReceiveQty),
          formatPoStatusNum(r.cuttingBalance),
          formatPoStatusNum(r.deliveryQty),
          formatPoStatusNum(r.deliveryBalance)
        ]
      : [
          r.isFirstInOrder ? r.orderNo : '',
          r.isFirstInOrder ? formatCompactReportDate(r.issueDate) : '',
          r.isFirstInOrder ? formatCompactReportDate(r.closeDate) : '',
          r.isFirstInArticle ? r.article : '',
          r.size || '-',
          formatPoStatusNum(r.orderQty),
          formatPoStatusNum(r.cuttingReceiveQty),
          formatPoStatusNum(r.cuttingBalance),
          formatPoStatusNum(r.deliveryQty),
          formatPoStatusNum(r.deliveryBalance)
        ]
  );

  body.push(
    isAllCompanies
      ? [
          'TOTAL',
          `ORDERS: ${totalOrdersCount}`,
          '',
          '',
          '',
          '',
          formatPoStatusNum(totalOrderQty),
          formatPoStatusNum(totalCuttingReceive),
          formatPoStatusNum(totalCuttingBalance),
          formatPoStatusNum(totalDeliveryQty),
          formatPoStatusNum(totalDeliveryBalance)
        ]
      : [
          'TOTAL',
          `ORDERS: ${totalOrdersCount}`,
          '',
          '',
          '',
          formatPoStatusNum(totalOrderQty),
          formatPoStatusNum(totalCuttingReceive),
          formatPoStatusNum(totalCuttingBalance),
          formatPoStatusNum(totalDeliveryQty),
          formatPoStatusNum(totalDeliveryBalance)
        ]
  );

  const bodyFontSize =
    rows.length <= 10
      ? isAllCompanies ? 8.6 : 9.2
      : rows.length <= 20
        ? isAllCompanies ? 8.0 : 8.5
        : isAllCompanies ? 7.6 : 8.0;
  const bodyCellPadding = rows.length <= 8 ? 3.2 : rows.length <= 16 ? 2.5 : 2.0;

  autoTable(doc, {
    startY: contentTopY,
    margin: { top: contentTopY, bottom: marginBottom, left: marginX, right: marginX },
    tableWidth: pageWidth - marginX * 2,
    theme: 'grid',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    head: [
      isAllCompanies
        ? [
            'Order No',
            'Company Name',
            'Issue Date',
            'Close Date',
            'Article',
            'Size',
            'Order Qty',
            'Cutting Receive Qty',
            'Cutting Balance',
            'Delivery Qty',
            'Delivery Balance'
          ]
        : [
            'Order No',
            'Issue Date',
            'Close Date',
            'Article',
            'Size',
            'Order Qty',
            'Cutting Receive Qty',
            'Cutting Balance',
            'Delivery Qty',
            'Delivery Balance'
          ]
    ],
    body,
    styles: {
      fontSize: bodyFontSize,
      cellPadding: bodyCellPadding,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      fillColor: [255, 255, 255],
      valign: 'middle'
    },
    headStyles: {
      fillColor: [30, 58, 138],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: isAllCompanies ? 8.0 : 8.4,
      cellPadding: 2.6,
      lineColor: [30, 64, 175],
      lineWidth: 0.3
    },
    columnStyles: isAllCompanies
      ? {
          0: { cellWidth: 22, fontStyle: 'bold' },
          1: { cellWidth: 34, fontStyle: 'bold' },
          2: { cellWidth: 19 },
          3: { cellWidth: 19 },
          4: { cellWidth: 42, fontStyle: 'bold' },
          5: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
          6: { cellWidth: 23, halign: 'right', fontStyle: 'bold' },
          7: { cellWidth: 27, halign: 'right', fontStyle: 'bold' },
          8: { cellWidth: 25, halign: 'right', fontStyle: 'bold' },
          9: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
          10: { cellWidth: 26, halign: 'right', fontStyle: 'bold' }
        }
      : {
          0: { cellWidth: 24, fontStyle: 'bold' },
          1: { cellWidth: 21 },
          2: { cellWidth: 21 },
          3: { cellWidth: 52, fontStyle: 'bold' },
          4: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
          5: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
          6: { cellWidth: 32, halign: 'right', fontStyle: 'bold' },
          7: { cellWidth: 28, halign: 'right', fontStyle: 'bold' },
          8: { cellWidth: 28, halign: 'right', fontStyle: 'bold' },
          9: { cellWidth: 29, halign: 'right', fontStyle: 'bold' }
        },
    didParseCell: data => {
      if (data.section === 'head') {
        return;
      }

      if (data.section === 'body') {
        const isTotalRow = data.row.index === rows.length;
        if (isTotalRow) {
          data.cell.styles.fillColor = [219, 234, 254];
          data.cell.styles.textColor = [30, 58, 138];
          data.cell.styles.fontStyle = 'bold';
          return;
        }

        const sourceRow = rows[data.row.index];
        if (sourceRow) {
          // Per-order alternating White (even order) and Light Sky Blue (odd order)
          const isSkyOrder = (sourceRow.orderGroupIndex ?? 0) % 2 === 1;
          data.cell.styles.fillColor = isSkyOrder ? [232, 244, 253] : [255, 255, 255];

          // Balance columns keep per-order background with crisp dark-green (or red if negative) text
          if (data.column.index === cuttingBalColIdx || data.column.index === deliveryBalColIdx) {
            const val =
              data.column.index === cuttingBalColIdx
                ? sourceRow.cuttingBalance
                : sourceRow.deliveryBalance;
            data.cell.styles.textColor = val < 0 ? [185, 28, 28] : [6, 95, 70];
          }
        }
      }
    }
  });

  const totalPages = doc.getNumberOfPages();
  const modeLabel =
    effectiveMode === 'complete'
      ? `COMPLETE ORDERS (${totalOrdersCount})`
      : `ACTIVE ORDERS (${totalOrdersCount})`;

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    doc.setPage(pageNum);

    // Top White Header Banner with Big Blue Company Name
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.rect(marginX, 5, pageWidth - marginX * 2, 14, 'FD');

    // Measure PURCHASE ORDER STATUS Box dynamically so it NEVER clips
    const statusBoxTitle = 'PURCHASE ORDER STATUS';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    const measuredStatusW = doc.getTextWidth(statusBoxTitle);
    const boxW = Math.max(66, Math.ceil(measuredStatusW + 12));
    const boxH = 8.5;
    const boxX = pageWidth - marginX - boxW - 3;
    const boxY = 7.7;

    // Company Name constrained cleanly to left of status box
    const upperCompany = companyName.toUpperCase();
    const maxCompanyW = Math.max(60, boxX - marginX - 10);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(upperCompany.length > 36 ? 13 : 15.5);
    doc.setTextColor(29, 78, 216);
    doc.text(upperCompany, marginX + 4, 14, { maxWidth: maxCompanyW });

    doc.setFillColor(15, 23, 42);
    doc.rect(boxX, boxY, boxW, boxH, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(255, 255, 255);
    doc.text(statusBoxTitle, boxX + boxW / 2, boxY + 5.7, { align: 'center' });

    // Sub-bar: Mode Badge + Date
    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, 20.5, pageWidth - marginX * 2, 9.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(37, 99, 235);
    doc.text(modeLabel, marginX + 4, 26.7);
    doc.setTextColor(51, 65, 85);
    doc.text(`Date : ${todayStr}`, pageWidth - marginX - 4, 26.7, { align: 'right' });

    drawPageNumberBottom(doc, pageNum, totalPages, marginX, pageWidth, pageHeight);
  }

  const safeCompany = companyName.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const fileName = `${safeCompany}_Purchase_Order_Status_${effectiveMode}_${getTodayKarachiDate()}.pdf`;
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  return { doc, blob, blobUrl, fileName };
};
