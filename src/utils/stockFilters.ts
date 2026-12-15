const NON_STOCK_LEDGER_PATTERNS: RegExp[] = [
  /\bfreight\b/i,
  /rial|riyal|\bsar\b/i,
  /\b(discount|disc)\b/i,
  /\bcash\b/i,
  /\ble\s+k[ae]?\s+d[iy]a\b/i,
  /\bsalman\s+(se|sy|say)\b/i,
  /\b(old|previous|opening|prev)\s+bal(ance)?\b/i,
  /\bebp\b/i,
  /\badvance\s+(cut|adjust|adjustment|deduct)/i,
  /\b(kiraya|bhara)\b/i,
  /\b(loading|unloading|transport|shipping|courier|bilty|bank)\s+(charge|charges|expense|expenses|fee|cost|out)\b/i,
  /^size\s+matrix$/i,
];

/**
 * Returns true for financial/accounting ledger descriptions (e.g. Freight, 50 Rial,
 * Discount, Cash, Cash at home, Salman sy le ke dia, Old balance, EBP) that must never
 * be treated as physical glove stock articles.
 */
export const isNonStockLedgerEntryName = (rawName?: string | null): boolean => {
  if (!rawName) return false;
  const trimmed = String(rawName).trim();
  if (!trimmed) return false;
  return NON_STOCK_LEDGER_PATTERNS.some(pattern => pattern.test(trimmed));
};
