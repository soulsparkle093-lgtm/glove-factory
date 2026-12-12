import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Formats article / glove model item names so patterns like "HIGH 1", "High 2", "high3"
 * are normalized to lowercase "high 1", "high 2", etc.
 * NOTE: Never pass seller or customer company names (e.g. HIGH AIMS ENTERPRISES) into this helper.
 */
export function formatGloveItemName(name?: string | null): string {
  if (!name) return '';
  return String(name).replace(/\bhigh(\s*\d+)/gi, (_match, digits: string) => `high${digits}`);
}

/**
 * Parses ISO strings, epoch ms, or Firestore Timestamp-like objects into milliseconds.
 */
export function parseTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : 0;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof ts === 'object') {
    const maybeObj = ts as { toMillis?: () => number; seconds?: number };
    if (typeof maybeObj.toMillis === 'function') {
      const ms = maybeObj.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof maybeObj.seconds === 'number') {
      return maybeObj.seconds * 1000;
    }
  }
  return 0;
}

/**
 * Hook that enforces a synchronous lock and keeps the submit button disabled
 * showing "Saving..." for at least `minMs` milliseconds (default 2000ms) and until
 * the async callback completes.
 */
export function useSubmitLock(minMs = 2000) {
  const lockRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isLocked, setIsLocked] = useState(false);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const runWithLock = useCallback(
    async <T,>(fn: () => Promise<T> | T): Promise<T | undefined> => {
      if (lockRef.current) return undefined;
      lockRef.current = true;
      setIsLocked(true);
      const startedAt = Date.now();
      try {
        return await fn();
      } finally {
        const elapsed = Date.now() - startedAt;
        const remaining = Math.max(0, minMs - elapsed);
        if (remaining > 0) {
          await new Promise<void>((resolve) => {
            timerRef.current = setTimeout(() => {
              timerRef.current = null;
              resolve();
            }, remaining);
          });
        }
        lockRef.current = false;
        setIsLocked(false);
      }
    },
    [minMs]
  );

  return { isLocked, runWithLock, lockRef };
}

/**
 * Checks whether an entry matching `matcher` was created within `windowMs` (default 60s).
 */
export function findRecentDuplicateEntry<T extends { createdAt?: unknown; date?: string }>(
  entries: T[],
  matcher: (entry: T) => boolean,
  windowMs = 60000
): T | undefined {
  const now = Date.now();
  return entries.find((entry) => {
    if (!matcher(entry)) return false;
    const ts = parseTimestampMs(entry.createdAt);
    if (!ts) return false;
    return now - ts >= 0 && now - ts <= windowMs;
  });
}

/**
 * Checks if a bill / invoice number already exists (case-insensitive trimmed comparison).
 */
export function findDuplicateBillNo<T extends { id?: string; billNo?: string; invoiceNo?: string }>(
  inputNo: string,
  records: T[],
  ignoreId?: string
): T | undefined {
  const normalized = inputNo.trim().toLowerCase();
  if (!normalized) return undefined;
  return records.find((rec) => {
    if (ignoreId && rec.id === ignoreId) return false;
    const candidate = String(rec.billNo ?? rec.invoiceNo ?? '').trim().toLowerCase();
    return candidate === normalized;
  });
}

/**
 * Checks if an order number already exists (case-insensitive trimmed comparison).
 */
export function findDuplicateOrderNo<T extends { id?: string; orderNo?: string; customerName?: string }>(
  orderNo: string,
  orders: T[],
  ignoreId?: string
): T | undefined {
  const normalized = orderNo.trim().toLowerCase();
  if (!normalized) return undefined;
  return orders.find((ord) => {
    if (ignoreId && ord.id === ignoreId) return false;
    return String(ord.orderNo ?? '').trim().toLowerCase() === normalized;
  });
}

const SHORT_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatShortDisplayDate(dateStr?: string | null): string {
  const clean = String(dateStr || '').trim().slice(0, 10);
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return clean || '-';
  const day = parseInt(match[3], 10);
  const monthIdx = parseInt(match[2], 10) - 1;
  return `${day} ${SHORT_MONTH_NAMES[monthIdx] || match[2]}`;
}

export function buildSameEntryMessage(params: {
  date?: string | null;
  actor?: string | null;
  article?: string | null;
  size?: string | null;
  qty?: number | null;
  orderNo?: string | null;
  unitLabel?: string;
}): string {
  const datePart = formatShortDisplayDate(params.date);
  const actorPart = String(params.actor || '').trim();
  const articlePart = String(params.article || '').trim();
  const sizeRaw = String(params.size || '').trim();
  const sizePart = sizeRaw ? (/^size\b/i.test(sizeRaw) ? sizeRaw : `Size ${sizeRaw}`) : '';
  const qtyNum = Math.abs(Number(params.qty) || 0);
  const unit = params.unitLabel || 'Pairs';
  const qtyPart = qtyNum > 0 ? `${qtyNum.toLocaleString()} ${unit}` : '';
  const summary = [datePart, actorPart, articlePart, sizePart, qtyPart].filter(Boolean).join(' - ');
  const orderSuffix = params.orderNo && params.orderNo.trim() ? ` (Order ${params.orderNo.trim()})` : '';
  return `Duplicate entry detected: ${summary}${orderSuffix}. This entry already exists. Do you want to add it again?`;
}

