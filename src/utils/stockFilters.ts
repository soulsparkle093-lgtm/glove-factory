const NON_STOCK_LEDGER_PATTERNS: RegExp[] = [
  /\bfreight\b/i,
  /rial|riyal|\bsar\b/i,
  /\b(discount|disc)\b/i,
  /\bcash\b/i,
  /\ble\s+k[ae]?\s+d[iy]a\b/i,
  /\bsalman\s+(se|sy|say)\b/i,
  /\bsameed\s*waly\b/i,
  /\bsdsdds\b/i,
  /^bill(\s*(entry|item|no|#|\d+))?$/i,
  /^able$/i,
  /^random\s+entry$/i,
  /^(cash\s+)?payment(\s+(given|received|entry))?$/i,
  /^(you\s+)?(gave|got)$/i,
  /\b(old|previous|opening|prev)\s+bal(ance)?\b/i,
  /\bebp\b/i,
  /\badvance\s+(cut|adjust|adjustment|deduct)/i,
  /\b(kiraya|bhara)\b/i,
  /\b(loading|unloading|transport|shipping|courier|bilty|bank)\s+(charge|charges|expense|expenses|fee|cost|out)\b/i,
  /^size\s+matrix$/i,
  /^material(\s+(receipt|bill|item|entry|cost))?$/i,
  /\bmaterial\s+receipt\b/i,
  /\b(raw|cutting|stitching|packing)\s+material\b/i,
  /\b(thread|dhaga|lining|astar|elastic|velcro|piping|cuff|rexine|leather\s+sheet|fabric\s+roll|cloth\s+roll|chemical|glue|adhesive|carton\s+box|poly\s*bag)\b/i,
  /\b(salary|wages|commission|customs|clearing|forwarding)\b/i,
  /\b(general\s+expense|other\s+charges?|miscellaneous)\b/i,
  /^(test|testing|demo|asdf+|qwer+|zxcv+)$/i,
  /^\d+$/
];

/**
 * Returns true for financial, material-receipt, or non-glove ledger descriptions
 * (e.g. Freight, 50 Rial, Discount, Cash, Material Receipt, Sameed waly, sdsdds, bill, able)
 * that must never appear inside Gloves Stock Management.
 */
export const isNonStockLedgerEntryName = (rawName?: string | null): boolean => {
  if (!rawName) return false;
  const trimmed = String(rawName).trim();
  if (!trimmed) return false;
  return NON_STOCK_LEDGER_PATTERNS.some(pattern => pattern.test(trimmed));
};

export const isBillEligibleForStock = (bill?: {
  isCancelled?: boolean;
  billCategory?: string | null;
  entryKind?: string | null;
} | null): boolean => {
  if (!bill) return false;
  if (bill.isCancelled) return false;
  if (bill.billCategory === 'material_receipt') return false;
  if (bill.entryKind === 'random_entry') return false;
  return true;
};
