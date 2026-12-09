import ExcelJS from 'exceljs';

export type ExcelCellAlign = 'left' | 'center' | 'right';

export interface StyledExcelColumn {
  header: string;
  width: number;
  align?: ExcelCellAlign;
}

export interface StyledExcelCellStyle {
  bold?: boolean;
  color?: string; // ARGB hex like 'FFDC2626'
  align?: ExcelCellAlign;
  fillColor?: string;
}

export interface StyledExcelRow {
  values: Array<string | number>;
  cellStyles?: Record<number, StyledExcelCellStyle | undefined>;
}

export interface StyledExcelTotalCell {
  value: string | number;
  align?: ExcelCellAlign;
  color?: string; // e.g. 'FFDC2626' for RED Return total
}

export interface StyledExcelExportOptions {
  fileName: string;
  sheetName: string;
  title: string;
  subtitle: string;
  columns: StyledExcelColumn[];
  rows: StyledExcelRow[];
  totalRow?: {
    mergeCols?: number; // Number of leading columns merged for "TOTAL" label (default 3 -> A:C)
    label?: string;
    cells: Record<number, StyledExcelTotalCell>; // 0-based column index -> total cell config
  };
}

const THIN_BLACK_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF000000' } },
  left: { style: 'thin', color: { argb: 'FF000000' } },
  bottom: { style: 'thin', color: { argb: 'FF000000' } },
  right: { style: 'thin', color: { argb: 'FF000000' } }
};

const THICK_BLACK_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thick', color: { argb: 'FF000000' } },
  left: { style: 'thick', color: { argb: 'FF000000' } },
  bottom: { style: 'thick', color: { argb: 'FF000000' } },
  right: { style: 'thick', color: { argb: 'FF000000' } }
};

const TOTAL_ROW_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thick', color: { argb: 'FF000000' } },
  bottom: { style: 'thick', color: { argb: 'FF000000' } },
  left: { style: 'thin', color: { argb: 'FF000000' } },
  right: { style: 'thin', color: { argb: 'FF000000' } }
};

const toExcelColLetter = (colNumber: number): string => {
  let n = colNumber;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result || 'A';
};

const triggerBufferDownload = (buffer: ArrayBuffer | Uint8Array, fileName: string) => {
  const blob = new Blob([buffer as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
};

export async function exportStyledExcelTable(options: StyledExcelExportOptions): Promise<void> {
  const { fileName, sheetName, title, subtitle, columns, rows, totalRow } = options;
  const colCount = columns.length;
  const lastColLetter = toExcelColLetter(colCount);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Gloves Factory ERP';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName.slice(0, 31) || 'Sheet1', {
    views: [{ state: 'frozen', ySplit: 3, showGridLines: true }],
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9, // A4
      margins: {
        left: 0.7,
        right: 0.7,
        top: 0.75,
        bottom: 0.75,
        header: 0.3,
        footer: 0.3
      }
    }
  });

  // Row 1: TITLE ROW - Merged A1:LastCol1, Font Size 14, BOLD, Center Aligned, Light Grey Background
  const titleRow = sheet.addRow([title]);
  sheet.mergeCells(`A1:${lastColLetter}1`);
  titleRow.height = 28;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = titleRow.getCell(c);
    cell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF000000' } },
      left: c === 1 ? { style: 'thin', color: { argb: 'FF000000' } } : undefined,
      right: c === colCount ? { style: 'thin', color: { argb: 'FF000000' } } : undefined,
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } }
    };
  }

  // Row 2: SUBTITLE ROW - Merged A2:LastCol2, Normal, Center Aligned
  const subRow = sheet.addRow([subtitle]);
  sheet.mergeCells(`A2:${lastColLetter}2`);
  subRow.height = 20;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = subRow.getCell(c);
    cell.font = { name: 'Calibri', size: 10, bold: false, color: { argb: 'FF334155' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
    cell.border = {
      left: c === 1 ? { style: 'thin', color: { argb: 'FF000000' } } : undefined,
      right: c === colCount ? { style: 'thin', color: { argb: 'FF000000' } } : undefined
    };
  }

  // Row 3: HEADER ROW - BOLD, Size 11, White Text on Dark Blue Background, Center, Thick Black Borders
  const headerRow = sheet.addRow(columns.map(col => col.header));
  headerRow.height = 26;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = headerRow.getCell(c);
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    cell.border = THICK_BLACK_BORDER;
  }

  // Track max text width per column for auto-fit without shrinking below requested column widths
  const maxTextWidths = columns.map(col => col.width);

  // DATA ROWS - Thin Black Border on all 4 sides + Alternate White / Light Grey
  rows.forEach((rowDef, rowIdx) => {
    const rowValues = columns.map((_, idx) => rowDef.values[idx] ?? '');
    const excelRow = sheet.addRow(rowValues);
    const isAltRow = rowIdx % 2 === 1;
    const defaultFill = isAltRow ? 'FFF3F4F6' : 'FFFFFFFF';

    let maxLines = 1;
    columns.forEach((col, colIdx) => {
      const valStr = String(rowValues[colIdx] ?? '');
      const lines = valStr.split('\n');
      maxLines = Math.max(maxLines, lines.length);
      const longestLine = lines.reduce((m, s) => Math.max(m, s.length), 0);
      if (longestLine + 2 > maxTextWidths[colIdx]) {
        maxTextWidths[colIdx] = Math.min(42, longestLine + 2);
      }

      const style = rowDef.cellStyles?.[colIdx];
      const cell = excelRow.getCell(colIdx + 1);
      cell.font = {
        name: 'Calibri',
        size: 10.5,
        bold: Boolean(style?.bold),
        color: { argb: style?.color || 'FF0F172A' }
      };
      cell.alignment = {
        horizontal: style?.align || col.align || 'center',
        vertical: 'middle',
        wrapText: true
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: style?.fillColor || defaultFill }
      };
      cell.border = THIN_BLACK_BORDER;
    });

    excelRow.height = maxLines > 1 ? Math.max(22, maxLines * 15 + 6) : 22;
  });

  // TOTAL ROW - BOLD, Size 12, Yellow / Light Orange Background, Thick Black Top + Bottom Borders
  let lastRowNumber = 3 + rows.length;
  if (totalRow) {
    lastRowNumber += 1;
    const mergeCols = Math.max(1, Math.min(colCount, totalRow.mergeCols ?? 3));
    const totalValues = columns.map((_, colIdx) => {
      if (colIdx === 0) return totalRow.label || 'TOTAL';
      if (colIdx < mergeCols) return '';
      return totalRow.cells[colIdx]?.value ?? '';
    });

    const tRow = sheet.addRow(totalValues);
    tRow.height = 26;

    if (mergeCols > 1) {
      const mergeEndCol = toExcelColLetter(mergeCols);
      sheet.mergeCells(`A${lastRowNumber}:${mergeEndCol}${lastRowNumber}`);
    }

    for (let colIdx = 0; colIdx < colCount; colIdx += 1) {
      const cell = tRow.getCell(colIdx + 1);
      const custom = totalRow.cells[colIdx];
      const valStr = String(totalValues[colIdx] ?? '');
      if (valStr.length + 3 > maxTextWidths[colIdx] && colIdx >= mergeCols) {
        maxTextWidths[colIdx] = Math.min(42, valStr.length + 3);
      }
      cell.font = {
        name: 'Calibri',
        size: 12,
        bold: true,
        color: { argb: custom?.color || 'FF0F172A' }
      };
      cell.alignment = {
        horizontal: colIdx < mergeCols ? 'center' : (custom?.align || columns[colIdx].align || 'center'),
        vertical: 'middle',
        wrapText: true
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFFEF08A' } // Highlighted Yellow / Light Amber
      };
      cell.border = {
        ...TOTAL_ROW_BORDER,
        left: colIdx === 0 ? { style: 'thick', color: { argb: 'FF000000' } } : { style: 'thin', color: { argb: 'FF000000' } },
        right: colIdx === colCount - 1 ? { style: 'thick', color: { argb: 'FF000000' } } : { style: 'thin', color: { argb: 'FF000000' } }
      };
    }
  }

  // Apply column widths (exact configured base widths, auto-expanded only so text is never cut off)
  columns.forEach((col, idx) => {
    sheet.getColumn(idx + 1).width = Math.max(col.width, maxTextWidths[idx]);
  });

  // Print Area = Full Table Only
  sheet.pageSetup.printArea = `A1:${lastColLetter}${lastRowNumber}`;

  const buffer = await workbook.xlsx.writeBuffer();
  triggerBufferDownload(buffer, fileName);
}
