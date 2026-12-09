/**
 * Cutting Ledger Integrity & Normalization Helpers
 */

export const cleanSize = (size?: string | null): string => {
  const raw = String(size || '').trim();
  if (!raw) return 'Standard';
  const stripped = raw.replace(/^size\s*[:\-]?\s*/i, '').trim();
  return stripped || 'Standard';
};

/**
 * Deterministic 64-bit / hex fingerprint hash for cutting & audit ledger entries.
 * Synchronous so it can be called inside transactions, batches, and audit logs.
 */
export const computeEntryHash = (payload: Record<string, unknown>): string => {
  const canonicalKeys = Object.keys(payload).sort();
  const canonicalObj: Record<string, unknown> = {};
  for (const k of canonicalKeys) {
    const val = payload[k];
    if (val !== undefined) canonicalObj[k] = val;
  }
  const serialized = JSON.stringify(canonicalObj);
  let h1 = 0xdeadbeef ^ serialized.length;
  let h2 = 0x41c6ce57 ^ serialized.length;
  for (let i = 0; i < serialized.length; i++) {
    const ch = serialized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const partA = (h2 >>> 0).toString(16).padStart(8, '0');
  const partB = (h1 >>> 0).toString(16).padStart(8, '0');
  return `${partA}${partB}-${serialized.length.toString(16)}`;
};
