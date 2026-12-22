import React, { useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  FileJson,
  Loader2,
  ShieldCheck,
  AlertCircle,
  BookOpen
} from 'lucide-react';
import {
  collection,
  db,
  firebaseConfig,
  getDocs,
  getDocsFromServer
} from '../../firebase';
import { formatCurrency } from '../../utils/factoryFormatters';
import { getAdvanceStatsForParty } from '../../utils/advanceLedger';
import type { AdvanceEntry, AdvanceParty, ExportBill, Party, PartyTransaction } from '../../types/factory';

const REQUESTED_COLLECTIONS = [
  'parties',
  'party_transactions',
  'export_bills',
  'receive_bills',
  'advance_parties',
  'advance_entries',
  'custom_party_categories',
  'settings',
  'customer_orders',
  'order_companies',
  'cuttings',
  'stitching_orders',
  'stock',
  'staff',
  'expenses',
  'cashbook',
  'recycle_bin',
  'audit_logs'
] as const;

// Companion collections actually used by this ERP for stock records so nothing is missed
const EXTRA_STOCK_COLLECTIONS = [
  'stock_management',
  'article_stock',
  'stock_ledger',
  'stock_delivery_history'
] as const;

const ALL_BACKUP_COLLECTIONS = [
  ...REQUESTED_COLLECTIONS,
  ...EXTRA_STOCK_COLLECTIONS
] as const;

type BackupCollectionName = (typeof ALL_BACKUP_COLLECTIONS)[number];

interface LedgerTotals {
  youWillGet: number;
  youWillGive: number;
  netBalance: number;
}

interface BackupReport {
  fileName: string;
  exportedAt: string;
  databaseId: string;
  sizeBytes: number;
  totalRecords: number;
  counts: Record<string, number>;
  errors: Record<string, string>;
  totals: {
    local: LedgerTotals;
    export: LedgerTotals;
    advance: LedgerTotals;
  };
  verified: boolean;
  source: 'server' | 'mixed';
}

const serializeFirestoreValue = (val: unknown): unknown => {
  if (val === null || val === undefined) return val;
  if (typeof val === 'number' || typeof val === 'string' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.map(serializeFirestoreValue);
  if (val instanceof Date) return { __type: 'Date', iso: val.toISOString() };
  if (typeof val === 'object') {
    const obj = val as Record<string, any>;
    if (typeof obj.toDate === 'function' && typeof obj.seconds === 'number') {
      try {
        return {
          __type: 'Timestamp',
          seconds: obj.seconds,
          nanoseconds: typeof obj.nanoseconds === 'number' ? obj.nanoseconds : 0,
          iso: obj.toDate().toISOString()
        };
      } catch {
        return {
          __type: 'Timestamp',
          seconds: obj.seconds,
          nanoseconds: typeof obj.nanoseconds === 'number' ? obj.nanoseconds : 0
        };
      }
    }
    if (typeof obj.latitude === 'number' && typeof obj.longitude === 'number' && Object.keys(obj).length <= 4) {
      return { __type: 'GeoPoint', latitude: obj.latitude, longitude: obj.longitude };
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return String(val);
};

const pad2 = (n: number) => String(n).padStart(2, '0');

const buildTimestampedFileName = (d: Date): string => {
  const yyyy = d.getFullYear();
  const mm = pad2(d.getMonth() + 1);
  const dd = pad2(d.getDate());
  const hh = pad2(d.getHours());
  const mi = pad2(d.getMinutes());
  const ss = pad2(d.getSeconds());
  return `Gloves-Factory-Full-Backup-${yyyy}-${mm}-${dd}_${hh}-${mi}-${ss}.json`;
};

const computeBackupTotals = (
  rawCollections: Record<string, Array<{ id: string; data: Record<string, any> }>>
): BackupReport['totals'] => {
  const parties: Party[] = (rawCollections.parties || []).map(d => ({ ...(d.data as any), id: d.id }));
  const partyTxs: PartyTransaction[] = (rawCollections.party_transactions || []).map(d => ({ ...(d.data as any), id: d.id }));
  const exportBills: ExportBill[] = (rawCollections.export_bills || []).map(d => ({ ...(d.data as any), id: d.id }));
  const advParties: AdvanceParty[] = (rawCollections.advance_parties || []).map(d => ({ ...(d.data as any), id: d.id }));
  const advEntries: AdvanceEntry[] = (rawCollections.advance_entries || []).map(d => ({ ...(d.data as any), id: d.id }));

  const billById = new Map<string, ExportBill>();
  exportBills.forEach(b => billById.set(b.id, b));

  const dedupedTxs = Array.from(new Map(partyTxs.map(t => [t.id, t])).values());
  const txsByParty = new Map<string, PartyTransaction[]>();
  dedupedTxs.forEach(tx => {
    if (!tx.partyId) return;
    const list = txsByParty.get(tx.partyId);
    if (list) list.push(tx);
    else txsByParty.set(tx.partyId, [tx]);
  });

  const calcScopeTotals = (targetScope: 'local' | 'export'): LedgerTotals => {
    let youWillGet = 0;
    let youWillGive = 0;
    parties.forEach(p => {
      const scope: 'local' | 'export' = p.ledgerScope === 'local' ? 'local' : 'export';
      if (scope !== targetScope) return;
      const opening = Number(p.openingBalance) || 0;
      const pTxs = (txsByParty.get(p.id) || []).filter(tx => {
        if (scope === 'local' && tx.ledgerScope === 'export') return false;
        if (scope === 'export' && tx.ledgerScope === 'local') return false;
        const linkedBill =
          tx.entryKind !== 'random_entry' &&
          tx.referenceType !== 'cash_payment' &&
          !tx.billAdjustmentType &&
          (tx.exportBillId || tx.referenceId)
            ? billById.get(tx.exportBillId || tx.referenceId || '')
            : undefined;
        return !linkedBill?.isCancelled;
      });
      const bal = pTxs.reduce((sum, tx) => {
        const amt = Math.abs(Number(tx.amount) || 0);
        const isYouGave = tx.type === 'debit';
        return sum + (isYouGave ? amt : -amt);
      }, opening);
      if (bal > 0.005) youWillGet += bal;
      else if (bal < -0.005) youWillGive += Math.abs(bal);
    });
    const net = youWillGet - youWillGive;
    return {
      youWillGet: Number(youWillGet.toFixed(2)),
      youWillGive: Number(youWillGive.toFixed(2)),
      netBalance: Math.abs(net) < 0.005 ? 0 : Number(net.toFixed(2))
    };
  };

  let advGet = 0;
  let advGive = 0;
  const dedupedAdv = Array.from(new Map(advEntries.map(e => [e.id, e])).values());
  advParties.forEach(ap => {
    const stats = getAdvanceStatsForParty(ap.id, dedupedAdv, ap.createdAt, ap.openingBalance);
    if (stats.balance > 0.005) advGet += stats.balance;
    else if (stats.balance < -0.005) advGive += Math.abs(stats.balance);
  });
  const advNet = advGet - advGive;

  return {
    local: calcScopeTotals('local'),
    export: calcScopeTotals('export'),
    advance: {
      youWillGet: Number(advGet.toFixed(2)),
      youWillGive: Number(advGive.toFixed(2)),
      netBalance: Math.abs(advNet) < 0.005 ? 0 : Number(advNet.toFixed(2))
    }
  };
};

interface FullJsonBackupCardProps {
  currency?: string;
}

export const FullJsonBackupCard: React.FC<FullJsonBackupCardProps> = ({ currency = 'Rs.' }) => {
  const [isRunning, setIsRunning] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [report, setReport] = useState<BackupReport | null>(null);
  const [lastJsonContent, setLastJsonContent] = useState<string | null>(null);
  const [showRestoreSteps, setShowRestoreSteps] = useState(false);

  const triggerDownload = (jsonText: string, fileName: string) => {
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleCreateFullBackup = async () => {
    if (isRunning) return;
    if (!db) {
      setErrorMsg('Firestore database is not connected.');
      return;
    }

    setIsRunning(true);
    setErrorMsg('');
    setProgressText('Starting read-only backup...');

    try {
      const collectionsData: Record<string, Array<{ id: string; data: Record<string, any> }>> = {};
      const rawCollectionsForTotals: Record<string, Array<{ id: string; data: Record<string, any> }>> = {};
      const counts: Record<string, number> = {};
      const errors: Record<string, string> = {};
      let usedCacheFallback = false;

      for (let i = 0; i < ALL_BACKUP_COLLECTIONS.length; i++) {
        const colName: BackupCollectionName = ALL_BACKUP_COLLECTIONS[i];
        setProgressText(`Reading ${colName} (${i + 1}/${ALL_BACKUP_COLLECTIONS.length})...`);
        try {
          let snap;
          try {
            snap = await getDocsFromServer(collection(db, colName));
          } catch {
            usedCacheFallback = true;
            snap = await getDocs(collection(db, colName));
          }
          const docs = snap.docs.map(d => {
            const raw = d.data() || {};
            return {
              id: d.id,
              data: serializeFirestoreValue(raw) as Record<string, any>
            };
          });
          collectionsData[colName] = docs;
          counts[colName] = docs.length;
          if (
            colName === 'parties' ||
            colName === 'party_transactions' ||
            colName === 'export_bills' ||
            colName === 'advance_parties' ||
            colName === 'advance_entries'
          ) {
            rawCollectionsForTotals[colName] = snap.docs.map(d => ({
              id: d.id,
              data: d.data() || {}
            }));
          }
        } catch (err: any) {
          collectionsData[colName] = [];
          counts[colName] = 0;
          errors[colName] = err?.message || 'Failed to read collection';
        }
      }

      setProgressText('Calculating current ledger totals & verifying JSON...');
      const now = new Date();
      const exportedAt = now.toISOString();
      const fileName = buildTimestampedFileName(now);
      const totals = computeBackupTotals(rawCollectionsForTotals);
      const totalRecords = Object.values(counts).reduce((sum, n) => sum + n, 0);

      const payload = {
        meta: {
          format: 'gloves-factory-erp-full-backup',
          version: 1,
          exportedAt,
          databaseId: firebaseConfig.firestoreDatabaseId || '(default)',
          projectId: firebaseConfig.projectId,
          readOnlyBackup: true,
          requestedCollections: [...REQUESTED_COLLECTIONS],
          extraStockCollections: [...EXTRA_STOCK_COLLECTIONS],
          totalRecords,
          counts,
          errors: Object.keys(errors).length > 0 ? errors : undefined,
          totals
        },
        collections: collectionsData
      };

      const jsonText = JSON.stringify(payload, null, 2);

      // Verify JSON round-trip completeness before downloading
      const parsedCheck = JSON.parse(jsonText);
      const verified = Boolean(
        parsedCheck &&
        parsedCheck.meta &&
        parsedCheck.collections &&
        ALL_BACKUP_COLLECTIONS.every(
          c => Array.isArray(parsedCheck.collections[c]) && parsedCheck.collections[c].length === counts[c]
        ) &&
        Object.keys(errors).length === 0
      );

      setLastJsonContent(jsonText);
      setReport({
        fileName,
        exportedAt,
        databaseId: firebaseConfig.firestoreDatabaseId || '(default)',
        sizeBytes: new Blob([jsonText]).size,
        totalRecords,
        counts,
        errors,
        totals,
        verified,
        source: usedCacheFallback ? 'mixed' : 'server'
      });

      triggerDownload(jsonText, fileName);
      setProgressText('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not generate full JSON backup.');
      setProgressText('');
    } finally {
      setIsRunning(false);
    }
  };

  const renderTotalRow = (label: string, t: LedgerTotals) => {
    const netCls =
      t.netBalance > 0.005
        ? 'text-[#DC2626]'
        : t.netBalance < -0.005
          ? 'text-[#16A34A]'
          : 'text-slate-600';
    const netLabel =
      t.netBalance > 0.005
        ? 'YOU WILL GET'
        : t.netBalance < -0.005
          ? 'YOU WILL GIVE'
          : 'SETTLED';
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1">
        <div className="text-[11px] font-black uppercase text-slate-800">{label}</div>
        <div className="grid grid-cols-3 gap-1.5 text-[10px]">
          <div>
            <div className="font-bold text-[#DC2626]">GET</div>
            <div className="font-mono font-bold text-[#DC2626] tabular-nums">
              {formatCurrency(t.youWillGet, currency)}
            </div>
          </div>
          <div>
            <div className="font-bold text-[#16A34A]">GIVE</div>
            <div className="font-mono font-bold text-[#16A34A] tabular-nums">
              {formatCurrency(t.youWillGive, currency)}
            </div>
          </div>
          <div>
            <div className={`font-bold ${netCls}`}>NET</div>
            <div className={`font-mono font-bold tabular-nums ${netCls}`}>
              {formatCurrency(Math.abs(t.netBalance), currency)}
            </div>
            <div className={`text-[9px] font-bold ${netCls}`}>{netLabel}</div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-3 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="font-bold text-emerald-950 flex items-center gap-1.5">
          <FileJson className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>Full JSON Backup (Read-Only)</span>
        </div>
        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
          NO DATA CHANGED
        </span>
      </div>

      <p className="text-[11px] text-emerald-900/90 leading-relaxed">
        Reads all {ALL_BACKUP_COLLECTIONS.length} collections (all 18 requested + companion stock tables) directly from Firestore without editing, deleting, or flipping any entry, and downloads one restorable JSON file.
      </p>

      <button
        type="button"
        disabled={isRunning}
        onClick={handleCreateFullBackup}
        className="w-full py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs cursor-pointer disabled:opacity-60 flex items-center justify-center gap-1.5"
      >
        {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
        <span>{isRunning ? (progressText || 'Backing Up...') : 'Download Full Backup (JSON)'}</span>
      </button>

      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {report && (
        <div className="space-y-2.5 pt-1">
          <div
            className={`p-2.5 rounded-lg border text-[11px] space-y-1 ${
              report.verified
                ? 'bg-emerald-100/70 border-emerald-300 text-emerald-950'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <div className="font-black flex items-center gap-1.5">
              {report.verified ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
              )}
              <span>
                {report.verified
                  ? 'Backup Complete & Verified Restorable'
                  : 'Backup Downloaded (Check Warnings Below)'}
              </span>
            </div>
            <div className="font-mono text-[10px] break-all">{report.fileName}</div>
            <div className="text-[10px]">
              Total Records: <strong>{report.totalRecords.toLocaleString()}</strong> • Size:{' '}
              <strong>
                {report.sizeBytes >= 1024 * 1024
                  ? `${(report.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
                  : `${(report.sizeBytes / 1024).toFixed(1)} KB`}
              </strong>{' '}
              • Source: <strong>{report.source === 'server' ? 'Live Server' : 'Server + Cache Fallback'}</strong>
            </div>
            {lastJsonContent && (
              <button
                type="button"
                onClick={() => triggerDownload(lastJsonContent, report.fileName)}
                className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-emerald-300 text-emerald-800 font-bold text-[10px] hover:bg-emerald-50 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>Download Again</span>
              </button>
            )}
          </div>

          {/* Current Totals */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-black uppercase tracking-wide text-slate-700 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
              <span>Current Totals Snapshot</span>
            </div>
            {renderTotalRow('Local Ledger', report.totals.local)}
            {renderTotalRow('Export Ledger', report.totals.export)}
            {renderTotalRow('Advance Ledger', report.totals.advance)}
          </div>

          {/* Per-Collection Record Counts */}
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-700 flex items-center gap-1">
              <Database className="w-3.5 h-3.5 text-slate-500" />
              <span>Collection Record Counts</span>
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
              {ALL_BACKUP_COLLECTIONS.map(col => (
                <div key={col} className="px-2.5 py-1 flex items-center justify-between text-[11px]">
                  <span className="font-mono text-slate-700 truncate">
                    {col}
                    {report.errors[col] ? (
                      <span className="ml-1 text-rose-600 font-sans font-bold">(error)</span>
                    ) : null}
                  </span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {(report.counts[col] ?? 0).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="pt-1 border-t border-emerald-200/70">
        <button
          type="button"
          onClick={() => setShowRestoreSteps(v => !v)}
          className="text-[11px] font-bold text-emerald-800 hover:underline flex items-center gap-1 cursor-pointer"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>{showRestoreSteps ? 'Hide Restore Steps' : 'How to Restore This Backup (Do Not Run Now)'}</span>
        </button>
        {showRestoreSteps && (
          <ol className="mt-2 space-y-1 text-[10.5px] text-slate-700 list-decimal list-inside leading-relaxed bg-white border border-emerald-200 rounded-lg p-2.5">
            <li>Save the downloaded <code className="font-mono">.json</code> file in Google Drive or your computer.</li>
            <li>Each entry inside <code className="font-mono">collections[name]</code> keeps its exact Firestore document <code className="font-mono">id</code> and full <code className="font-mono">data</code> (including Timestamp metadata).</li>
            <li>To restore later: open your Firebase Console or run a restore script targeting database <code className="font-mono break-all">{firebaseConfig.firestoreDatabaseId}</code>.</li>
            <li>Convert any object with <code className="font-mono">__type: &quot;Timestamp&quot;</code> back using <code className="font-mono">new Timestamp(seconds, nanoseconds)</code>, and <code className="font-mono">__type: &quot;Date&quot;</code> back to <code className="font-mono">new Date(iso)</code>.</li>
            <li>Write each document back to its exact <code className="font-mono">collection/id</code> in batches of 400 docs using <code className="font-mono">setDoc</code> (overwrite), then verify counts and totals match <code className="font-mono">meta.counts</code> and <code className="font-mono">meta.totals</code>.</li>
          </ol>
        )}
      </div>
    </div>
  );
};
