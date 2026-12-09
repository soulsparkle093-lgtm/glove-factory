import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from '../firebase';
import type { Firestore } from 'firebase/firestore';

export const OFFLINE_SYNC_QUEUE_KEY = 'gferp_offline_sync_queue_v1';
export const SERVER_TIMESTAMP_SENTINEL = '__GF_SERVER_TIMESTAMP__';

export interface OfflineSyncOp {
  id: string;
  colName: string;
  docId: string;
  op: 'set' | 'update' | 'delete';
  data?: Record<string, any>;
  merge?: boolean;
  queuedAt: string;
  attempts?: number;
}

export type EnqueueOfflineOpInput = {
  colName?: string;
  collection?: string;
  docId: string;
  op?: 'set' | 'update' | 'delete';
  type?: 'set' | 'update' | 'delete';
  data?: Record<string, any>;
  merge?: boolean;
};

type QueueListener = (count: number) => void;
const listeners = new Set<QueueListener>();

const emitCount = (count: number) => {
  listeners.forEach(fn => {
    try {
      fn(count);
    } catch {
      // ignore listener errors
    }
  });
};

export const readOfflineQueue = (): OfflineSyncOp[] => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(OFFLINE_SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeOfflineQueue = (ops: OfflineSyncOp[]) => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(OFFLINE_SYNC_QUEUE_KEY, JSON.stringify(ops));
    }
  } catch {
    // ignore storage quota errors
  }
  emitCount(ops.length);
};

export const getOfflineQueueCount = (): number => readOfflineQueue().length;

export const subscribeOfflineQueue = (listener: QueueListener): (() => void) => {
  listeners.add(listener);
  listener(getOfflineQueueCount());
  const onStorage = (e: StorageEvent) => {
    if (e.key === OFFLINE_SYNC_QUEUE_KEY) {
      listener(getOfflineQueueCount());
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
};

export const isNavigatorOffline = (): boolean =>
  typeof navigator !== 'undefined' && navigator.onLine === false;

export const isLikelyNetworkError = (err: unknown): boolean => {
  if (isNavigatorOffline()) return true;
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: string }).code || '').toLowerCase();
  const msg = String((err as { message?: string }).message || '').toLowerCase();
  return (
    code.includes('unavailable') ||
    code.includes('network') ||
    code.includes('deadline-exceeded') ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('unavailable')
  );
};

const replaceTimestampSentinelsForStorage = (value: unknown): any => {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map(item => replaceTimestampSentinelsForStorage(item));
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    const isPlain = proto === Object.prototype || proto === null;
    if (!isPlain) {
      // Non-plain Firestore sentinels (e.g., serverTimestamp())
      return SERVER_TIMESTAMP_SENTINEL;
    }
    const out: Record<string, any> = {};
    Object.entries(value as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) {
        out[k] = replaceTimestampSentinelsForStorage(v);
      }
    });
    return out;
  }
  return value;
};

const restoreTimestampSentinelsForWrite = (value: unknown): any => {
  if (value === SERVER_TIMESTAMP_SENTINEL) {
    return serverTimestamp();
  }
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map(item => restoreTimestampSentinelsForWrite(item));
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    const isPlain = proto === Object.prototype || proto === null;
    if (!isPlain) return value;
    const out: Record<string, any> = {};
    Object.entries(value as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) {
        out[k] = restoreTimestampSentinelsForWrite(v);
      }
    });
    return out;
  }
  return value;
};

export const serializeFirestorePayload = replaceTimestampSentinelsForStorage;

export const enqueueOfflineOp = (input: EnqueueOfflineOpInput): void => {
  const colName = input.colName || input.collection || '';
  const opType: 'set' | 'update' | 'delete' = input.op || input.type || 'set';
  if (!colName || !input.docId) return;

  const queue = readOfflineQueue();
  const sanitizedData = input.data ? replaceTimestampSentinelsForStorage(input.data) : undefined;

  // Deduplicate same docId in queue: a delete supersedes prior ops on same doc,
  // and a newer set/update merges over prior pending set/update on same doc.
  const idx = queue.findIndex(item => item.colName === colName && item.docId === input.docId);
  const nextEntry: OfflineSyncOp = {
    id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    colName,
    docId: input.docId,
    op: opType,
    data: sanitizedData,
    merge: input.merge,
    queuedAt: new Date().toISOString(),
    attempts: 0
  };

  if (idx !== -1) {
    if (opType === 'delete' || queue[idx].op === 'delete') {
      queue[idx] = nextEntry;
    } else {
      queue[idx] = {
        ...nextEntry,
        op: queue[idx].op === 'set' ? 'set' : opType,
        merge: queue[idx].merge ?? input.merge,
        data: { ...(queue[idx].data || {}), ...(sanitizedData || {}) }
      };
    }
  } else {
    queue.push(nextEntry);
  }
  writeOfflineQueue(queue);
};

let isFlushing = false;

export const flushOfflineQueue = async (
  firestoreDb: Firestore | null
): Promise<{ flushed: number; remaining: number }> => {
  if (!firestoreDb || isNavigatorOffline() || isFlushing) {
    return { flushed: 0, remaining: getOfflineQueueCount() };
  }
  const queue = readOfflineQueue();
  if (queue.length === 0) return { flushed: 0, remaining: 0 };

  isFlushing = true;
  let flushed = 0;
  const remainingOps: OfflineSyncOp[] = [];

  try {
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      try {
        const ref = doc(firestoreDb, item.colName, item.docId);
        if (item.op === 'delete') {
          await deleteDoc(ref);
        } else if (item.op === 'update' && item.data) {
          const payload = {
            ...restoreTimestampSentinelsForWrite(item.data),
            updatedAtServer: serverTimestamp()
          };
          await updateDoc(ref, payload);
        } else if (item.data) {
          const payload = {
            ...restoreTimestampSentinelsForWrite(item.data),
            updatedAtServer: serverTimestamp()
          };
          await setDoc(ref, payload, { merge: item.merge !== false });
        }
        flushed += 1;
      } catch (err) {
        if (isLikelyNetworkError(err)) {
          // Stop flushing and keep this + subsequent ops in order
          remainingOps.push({ ...item, attempts: (item.attempts || 0) + 1 }, ...queue.slice(i + 1));
          break;
        }
        // Keep failed op up to 3 attempts so data isn't silently lost on transient issues
        if ((item.attempts || 0) < 3) {
          remainingOps.push({ ...item, attempts: (item.attempts || 0) + 1 });
        }
      }
    }
    writeOfflineQueue(remainingOps);
    return { flushed, remaining: remainingOps.length };
  } finally {
    isFlushing = false;
  }
};
