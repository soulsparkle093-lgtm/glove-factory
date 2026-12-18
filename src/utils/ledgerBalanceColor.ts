export type BalanceDirection = 'get' | 'give' | 'settled';

export interface BalanceColorSpec {
  direction: BalanceDirection;
  hex: string;
  textClass: string;
  mutedTextClass: string;
  bgClass: string;
  borderClass: string;
  badgeClass: string;
  boxClass: string;
  pillClass: string;
  shortHint: 'You Will Get' | 'You Will Give' | 'Settled';
  englishShort: 'You Will Get' | 'You Will Give' | 'Settled';
  englishFull: 'You Will Get' | 'You Will Give' | 'Settled';
}

export type LedgerBalanceScope = 'export' | 'local' | 'advance';

/**
 * Single Source of Truth for Ledger Balance Colors across ALL Ledger screens:
 * - GOT-side balance (cumulative GOT > cumulative GAVE)  => GREEN (#16A34A)
 * - GAVE-side balance (cumulative GAVE > cumulative GOT) => RED (#DC2626)
 * - Zero / Settled balance                               => GREY (#64748B)
 *
 * Sign conventions in this app:
 * - Local Ledger:          balance = opening + GOT - GAVE  (balance > 0 => GOT side GREEN, < 0 => GAVE side RED)
 * - Export/Advance Ledger: balance = opening + GAVE - GOT  (balance > 0 => GAVE side RED, < 0 => GOT side GREEN)
 */
const RED_BALANCE_SPEC = {
  hex: '#DC2626',
  textClass: 'text-[#DC2626]',
  mutedTextClass: 'text-red-600',
  bgClass: 'bg-red-50',
  borderClass: 'border-red-200',
  badgeClass: 'bg-red-50 text-[#DC2626] border border-red-200',
  boxClass: 'bg-red-50/80 text-[#DC2626] border border-red-200',
  pillClass: 'bg-red-100 text-[#DC2626] border border-red-200'
};

const GREEN_BALANCE_SPEC = {
  hex: '#16A34A',
  textClass: 'text-[#16A34A]',
  mutedTextClass: 'text-green-600',
  bgClass: 'bg-green-50',
  borderClass: 'border-green-200',
  badgeClass: 'bg-green-50 text-[#16A34A] border border-green-200',
  boxClass: 'bg-green-50/80 text-[#16A34A] border border-green-200',
  pillClass: 'bg-green-100 text-[#16A34A] border border-green-200'
};

export const getBalanceColor = (
  balance: number,
  scope: LedgerBalanceScope = 'export'
): BalanceColorSpec => {
  const num = Number(balance) || 0;
  const clean = Math.abs(num) < 0.005 ? 0 : num;
  const isLocal = scope === 'local';

  if (clean > 0) {
    const palette = isLocal ? GREEN_BALANCE_SPEC : RED_BALANCE_SPEC;
    return {
      direction: 'get',
      ...palette,
      shortHint: 'You Will Get',
      englishShort: 'You Will Get',
      englishFull: 'You Will Get'
    };
  }

  if (clean < 0) {
    const palette = isLocal ? RED_BALANCE_SPEC : GREEN_BALANCE_SPEC;
    return {
      direction: 'give',
      ...palette,
      shortHint: 'You Will Give',
      englishShort: 'You Will Give',
      englishFull: 'You Will Give'
    };
  }

  return {
    direction: 'settled',
    hex: '#64748B',
    textClass: 'text-slate-600',
    mutedTextClass: 'text-slate-500',
    bgClass: 'bg-slate-100',
    borderClass: 'border-slate-200',
    badgeClass: 'bg-slate-100 text-slate-600 border border-slate-200',
    boxClass: 'bg-slate-100 text-slate-600 border border-slate-200',
    pillClass: 'bg-slate-100 text-slate-600 border border-slate-200',
    shortHint: 'Settled',
    englishShort: 'Settled',
    englishFull: 'Settled'
  };
};

export const YOU_GAVE_TEXT_CLASS = 'text-[#DC2626]';
export const YOU_GOT_TEXT_CLASS = 'text-[#16A34A]';
export const YOU_GAVE_BTN_CLASS = 'bg-[#DC2626] hover:bg-red-700 text-white';
export const YOU_GOT_BTN_CLASS = 'bg-[#16A34A] hover:bg-green-700 text-white';

export const YOU_GAVE_RGB: [number, number, number] = [220, 38, 38];
export const YOU_GOT_RGB: [number, number, number] = [22, 163, 74];
export const SETTLED_RGB: [number, number, number] = [100, 116, 139];

export const getBalancePdfColors = (
  balance: number,
  scope: LedgerBalanceScope = 'export'
): {
  textRgb: [number, number, number];
  fillRgb: [number, number, number];
  borderRgb: [number, number, number];
} => {
  const num = Number(balance) || 0;
  const clean = Math.abs(num) < 0.005 ? 0 : num;
  if (clean === 0) {
    return {
      textRgb: SETTLED_RGB,
      fillRgb: [248, 250, 252],
      borderRgb: [203, 213, 225]
    };
  }
  const isGotSide = scope === 'local' ? clean > 0 : clean < 0;
  return isGotSide
    ? {
        textRgb: [22, 163, 74],
        fillRgb: [240, 253, 244],
        borderRgb: [187, 247, 208]
      }
    : {
        textRgb: [220, 38, 38],
        fillRgb: [254, 242, 242],
        borderRgb: [254, 202, 202]
      };
};

export type HighAimsBillDirection = 'got' | 'gave';

export interface HighAimsDirectionSpec {
  direction: HighAimsBillDirection;
  label: 'High Aims Got' | 'High Aims Gave';
  textClass: string;
  rgb: [number, number, number];
}

/**
 * Single Source of Truth for Bill Header Status:
 * - You Gave (Red #DC2626)   => "High Aims Gave"
 * - You Got (Green #16A34A)  => "High Aims Got"
 */
export const getHighAimsDirectionSpec = (isGave: boolean): HighAimsDirectionSpec =>
  isGave
    ? {
        direction: 'gave',
        label: 'High Aims Gave',
        textClass: 'text-[#DC2626]',
        rgb: YOU_GAVE_RGB
      }
    : {
        direction: 'got',
        label: 'High Aims Got',
        textClass: 'text-[#16A34A]',
        rgb: YOU_GOT_RGB
      };

export const getExportBillHighAimsSpec = (bill: {
  entryType?: 'give' | 'take';
  ledgerScope?: 'export' | 'local';
  billAmount?: number;
}): HighAimsDirectionSpec => {
  const isGiveEntry = bill.entryType === 'give';
  const baseGave = bill.ledgerScope === 'local' ? isGiveEntry : !isGiveEntry;
  const isGaveSide = (Number(bill.billAmount) || 0) < 0 ? !baseGave : baseGave;
  return getHighAimsDirectionSpec(isGaveSide);
};

/**
 * Row-level Balance column color:
 * - GOT-side balance:  GREEN (`text-[#16A34A]`)
 * - GAVE-side balance: RED (`text-[#DC2626]`)
 * - zero / settled:    SLATE (`text-slate-600`)
 */
export const getLedgerRowBalanceClass = (params: {
  gave?: number;
  got?: number;
  balance?: number;
  scope?: LedgerBalanceScope;
}): string => getBalanceColor(Number(params.balance) || 0, params.scope || 'export').textClass;

export const getLedgerRowBalanceRgb = (params: {
  gave?: number;
  got?: number;
  balance?: number;
  scope?: LedgerBalanceScope;
}): [number, number, number] =>
  getBalancePdfColors(Number(params.balance) || 0, params.scope || 'export').textRgb;

/**
 * Display-only cleaner for ledger descriptions/details:
 * Strips Urdu/Arabic script, Roman-Urdu words (e.g. "Lena", "Dena", "Hissa", "Cash Wusooli"),
 * and verbose cash/bank filler labels without modifying any persisted Firestore records or amounts.
 */
export const stripHashes = (raw?: string | null): string =>
  String(raw || '')
    .replace(/#/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

export const sanitizeLedgerText = (raw?: string | null, fallback = ''): string => {
  if (!raw) return fallback;
  let cleaned = String(raw)
    // Remove all # hash characters cleanly
    .replace(/#/g, '')
    // Remove Arabic/Urdu Unicode script ranges
    .replace(/[\u0600-\u06FF\uFB50-\uFEFF\u0750-\u077F]+/g, ' ')
    // Remove Roman-Urdu ledger phrases/words
    .replace(/\badvance\s+lena\b/gi, ' ')
    .replace(/\blena\s+dena\b/gi, ' ')
    .replace(/\b(lena|dena|hissa|bakaya|baqi|udhar|jama|wapsi|karigar|hisab|khata|raqam)\b/gi, ' ')
    // Remove extra cash/bank/Roman-Urdu phrases
    .replace(/\bdirect\s+cash\s*\/\s*bank\s*entry\b/gi, ' ')
    .replace(/\bquick\s+cash\s*\/\s*bank\s+given\b/gi, ' ')
    .replace(/\bgeneral\s+account\s+payment\b/gi, ' ')
    .replace(/\bcash\s+w[uao]s[oo]l[iy]*\b/gi, ' ')
    .replace(/\bcash\s+v[uao]s[oo]l[iy]*\b/gi, ' ')
    .replace(/\b[wv][uao]s[oo]l[iy]+\b/gi, ' ')
    .replace(/\bwasool\b/gi, ' ')
    .replace(/\bcash\s+in\s+hand\b/gi, ' ')
    .replace(/\bpetty\s+cash\b/gi, ' ')
    .replace(/\(\s*cash\s*\/\s*bank\s*\)/gi, ' ')
    .replace(/\(\s*cash\s*\/\s*transfer\s*\)/gi, ' ')
    .replace(/\bcash\s*\/\s*bank\b/gi, ' ')
    .replace(/\bcash\s*\/\s*transfer\b/gi, ' ');

  // Clean up empty parentheses and stray leading/trailing/repeated separators
  cleaned = cleaned
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s*[-•·|:]+\s*([-•·|:]+)\s*/g, ' - ')
    .replace(/^\s*[-•·|:,/]+\s*/g, '')
    .replace(/\s*[-•·|:,/]+\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return cleaned || fallback;
};

/**
 * Single source of truth for displaying ledger entry titles without "#" hashes
 * and clearly separating real Bills from Payments / Random Entries.
 */
export const formatLedgerEntryDisplay = (params: {
  isRealBill: boolean;
  billNo?: string | null;
  detail?: string | null;
  itemsCount?: number;
  fallback?: string;
}): {
  billNoLabel: string | null;
  cleanBillNo: string;
  detailText: string;
  itemsLabel: string | null;
} => {
  const rawBill = stripHashes(params.billNo).trim();
  let erpFromBill = '';
  const billWithoutPrefix = rawBill && rawBill !== '-' ? rawBill.replace(/^bill\s*(?:no\.?)?\s*/i, '').trim() : '';
  const erpMatch = billWithoutPrefix.match(/^(.+?)\s*-\s*(erp)$/i);
  const cleanBillNo = params.isRealBill && erpMatch ? erpMatch[1].trim() : billWithoutPrefix;
  if (params.isRealBill && erpMatch) {
    erpFromBill = erpMatch[2].toUpperCase();
  }

  if (params.isRealBill && cleanBillNo) {
    const escapedBill = cleanBillNo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // For real bills, only keep genuine user-entered notes/details; strip auto-generated bill filler text
    const rawDetailClean = sanitizeLedgerText(params.detail, '');
    const strippedDetail = rawDetailClean
      .replace(new RegExp(`^bill\\s*(?:no\\.?\\s*)?${escapedBill}\\s*[-•·:|]*\\s*`, 'i'), '')
      .replace(new RegExp(`^${escapedBill}\\s*[-•·:|]*\\s*`, 'i'), '')
      .trim();
    const isLegacyAutoText =
      !strippedDetail ||
      strippedDetail.toLowerCase() === 'bill' ||
      strippedDetail.toLowerCase() === 'entry' ||
      strippedDetail.toLowerCase() === `bill no. ${cleanBillNo}`.toLowerCase() ||
      strippedDetail.toLowerCase() === `advance bill ${cleanBillNo}`.toLowerCase() ||
      /^(?:local|export|advance)\s+bill$/i.test(strippedDetail) ||
      /^bill\s*-\s*\d+\s*items?$/i.test(strippedDetail) ||
      /^\d+\s*items?$/i.test(strippedDetail) ||
      /^plus\s+rs\./i.test(strippedDetail) ||
      /^bill\s+.+\s+-\s+plus\s+rs\./i.test(strippedDetail);

    const meaningfulNote = !isLegacyAutoText ? strippedDetail : erpFromBill;

    return {
      billNoLabel: `Bill No. ${cleanBillNo}`,
      cleanBillNo,
      detailText: meaningfulNote,
      itemsLabel: null
    };
  }

  // Non-bill / Payment / Random Entry: NO Bill No., NO Bill tag, NO #
  const cleanedDetail = sanitizeLedgerText(params.detail, params.fallback || 'Entry');
  let finalDetail = cleanedDetail.trim();
  if (cleanBillNo && !/^\d+$/.test(cleanBillNo)) {
    const lowerBill = cleanBillNo.toLowerCase();
    const lowerDet = finalDetail.toLowerCase();
    if (!lowerDet || lowerDet === 'entry' || lowerDet === 'payment') {
      finalDetail = cleanBillNo;
    } else if (!lowerDet.includes(lowerBill)) {
      finalDetail = `${cleanBillNo} - ${finalDetail}`;
    }
  } else if (cleanBillNo && /^\d+$/.test(cleanBillNo)) {
    // Strip leading numeric ref token if detail started with "<num> " or "<num> -"
    const escapedNum = cleanBillNo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const withoutLeadingNum = finalDetail.replace(new RegExp(`^${escapedNum}\\s*[-•·:]?\\s*`, 'i'), '').trim();
    if (withoutLeadingNum) {
      finalDetail = withoutLeadingNum;
    }
  }

  return {
    billNoLabel: null,
    cleanBillNo: '',
    detailText: finalDetail || params.fallback || 'Entry',
    itemsLabel: null
  };
};

