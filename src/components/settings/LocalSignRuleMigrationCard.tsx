import React, { useState } from 'react';
import {
  collection,
  db,
  doc,
  getDocs,
  getDocsFromServer,
  writeBatch
} from '../../firebase';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import { AdvanceEntry, AdvanceParty, ExportBill, Party, PartyTransaction } from '../../types/factory';
import { getAdvanceStatsForParty } from '../../utils/advanceLedger';

interface LedgerTotals {
  youWillGet: number;
  youWillGive: number;
  netBalance: number;
}

interface SnapshotData {
  capturedAt: string;
  totals: {
    local: LedgerTotals;
    export: LedgerTotals;
    advance: LedgerTotals;
  };
  counts: {
    parties: number;
    partyTransactions: number;
    advanceParties: number;
    advanceEntries: number;
    localParties: number;
    localPartiesAlreadyV2: number;
    localPartiesPending: number;
    localTxTotal: number;
    localTxCredit: number;
    localTxDebit: number;
    localTxAlreadyV2: number;
    localTxPending: number;
    exportParties: number;
    exportTxTotal: number;
  };
}

interface FlipResult {
  flippedLocalParties: number;
  flippedLocalTransactions: number;
  skippedAlreadyV2Parties: number;
  skippedAlreadyV2Transactions: number;
  exportTouched: number;
  advanceTouched: number;
  executedAt: string;
}

const fmtAmt = (val: number, currency: string): string => {
  const num = Number(val) || 0;
  const clean = Math.abs(num) < 0.005 ? 0 : num;
  return `${currency} ${Math.abs(clean).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  })}`;
};

const isClose = (a: number, b: number): boolean => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.01;

const readColFresh = async (colName: string): Promise<Array<{ id: string; data: Record<string, any> }>> => {
  if (!db) throw new Error('Firestore is not connected.');
  let snap;
  try {
    snap = await getDocsFromServer(collection(db, colName));
  } catch {
    snap = await getDocs(collection(db, colName));
  }
  return snap.docs.map(d => ({ id: d.id, data: (d.data() || {}) as Record<string, any> }));
};

const isLocalPartyDoc = (p: Party): boolean => p.ledgerScope === 'local';

const isLocalTxDoc = (tx: PartyTransaction, partyScopeById: Map<string, 'local' | 'export'>): boolean => {
  if (tx.ledgerScope === 'local') return true;
  if (tx.ledgerScope === 'export') return false;
  return partyScopeById.get(tx.partyId) === 'local';
};

const buildSnapshot = (params: {
  partiesDocs: Array<{ id: string; data: Record<string, any> }>;
  txDocs: Array<{ id: string; data: Record<string, any> }>;
  billDocs: Array<{ id: string; data: Record<string, any> }>;
  advPartyDocs: Array<{ id: string; data: Record<string, any> }>;
  advEntryDocs: Array<{ id: string; data: Record<string, any> }>;
  mode: 'before' | 'after';
}): SnapshotData => {
  const parties = params.partiesDocs.map(d => ({ ...(d.data as Party), id: d.id }));
  const txs = Array.from(
    new Map(params.txDocs.map(d => [d.id, { ...(d.data as PartyTransaction), id: d.id }])).values()
  );
  const bills = params.billDocs.map(d => ({ ...(d.data as ExportBill), id: d.id }));
  const advParties = params.advPartyDocs.map(d => ({ ...(d.data as AdvanceParty), id: d.id }));
  const advEntries = Array.from(
    new Map(params.advEntryDocs.map(d => [d.id, { ...(d.data as AdvanceEntry), id: d.id }])).values()
  );

  const partyScopeById = new Map<string, 'local' | 'export'>();
  let localParties = 0;
  let localPartiesAlreadyV2 = 0;
  let localPartiesPending = 0;
  let exportParties = 0;
  parties.forEach(p => {
    const scope: 'local' | 'export' = isLocalPartyDoc(p) ? 'local' : 'export';
    partyScopeById.set(p.id, scope);
    if (scope === 'local') {
      localParties += 1;
      if (p.signRuleVersion === 2) localPartiesAlreadyV2 += 1;
      else localPartiesPending += 1;
    } else {
      exportParties += 1;
    }
  });

  const billById = new Map<string, ExportBill>();
  bills.forEach(b => billById.set(b.id, b));

  const txsByParty = new Map<string, PartyTransaction[]>();
  let localTxTotal = 0;
  let localTxCredit = 0;
  let localTxDebit = 0;
  let localTxAlreadyV2 = 0;
  let localTxPending = 0;
  let exportTxTotal = 0;

  txs.forEach(tx => {
    if (isLocalTxDoc(tx, partyScopeById)) {
      localTxTotal += 1;
      if (tx.type === 'credit') localTxCredit += 1;
      else localTxDebit += 1;
      if (tx.signRuleVersion === 2) localTxAlreadyV2 += 1;
      else localTxPending += 1;
    } else {
      exportTxTotal += 1;
    }
    if (!tx.partyId) return;
    const list = txsByParty.get(tx.partyId);
    if (list) list.push(tx);
    else txsByParty.set(tx.partyId, [tx]);
  });

  const calcScopeTotals = (targetScope: 'local' | 'export'): LedgerTotals => {
    let youWillGet = 0;
    let youWillGive = 0;
    parties.forEach(p => {
      const scope: 'local' | 'export' = isLocalPartyDoc(p) ? 'local' : 'export';
      if (scope !== targetScope) return;
      const rawOpening = Number(p.openingBalance) || 0;
      const useLegacyOpening =
        params.mode === 'before' && scope === 'local' && p.signRuleVersion !== 2;
      const opening = useLegacyOpening ? -rawOpening : rawOpening;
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
        const useLegacyTx =
          params.mode === 'before' && scope === 'local' && tx.signRuleVersion !== 2;
        const isYouGave = useLegacyTx ? tx.type !== 'debit' : tx.type === 'debit';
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
  advParties.forEach(ap => {
    const stats = getAdvanceStatsForParty(ap.id, advEntries, ap.createdAt, ap.openingBalance);
    if (stats.balance > 0.005) advGet += stats.balance;
    else if (stats.balance < -0.005) advGive += Math.abs(stats.balance);
  });
  const advNet = advGet - advGive;

  return {
    capturedAt: new Date().toISOString(),
    totals: {
      local: calcScopeTotals('local'),
      export: calcScopeTotals('export'),
      advance: {
        youWillGet: Number(advGet.toFixed(2)),
        youWillGive: Number(advGive.toFixed(2)),
        netBalance: Math.abs(advNet) < 0.005 ? 0 : Number(advNet.toFixed(2))
      }
    },
    counts: {
      parties: parties.length,
      partyTransactions: txs.length,
      advanceParties: advParties.length,
      advanceEntries: advEntries.length,
      localParties,
      localPartiesAlreadyV2,
      localPartiesPending,
      localTxTotal,
      localTxCredit,
      localTxDebit,
      localTxAlreadyV2,
      localTxPending,
      exportParties,
      exportTxTotal
    }
  };
};

const totalsMatch = (a: LedgerTotals, b: LedgerTotals): boolean =>
  isClose(a.youWillGet, b.youWillGet) &&
  isClose(a.youWillGive, b.youWillGive) &&
  isClose(a.netBalance, b.netBalance);

interface LocalSignRuleMigrationCardProps {
  currency?: string;
}

export const LocalSignRuleMigrationCard: React.FC<LocalSignRuleMigrationCardProps> = ({
  currency = 'Rs.'
}) => {
  const [isBusy, setIsBusy] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [beforeSnap, setBeforeSnap] = useState<SnapshotData | null>(null);
  const [afterSnap, setAfterSnap] = useState<SnapshotData | null>(null);
  const [flipResult, setFlipResult] = useState<FlipResult | null>(null);
  const [backupConfirmed, setBackupConfirmed] = useState(false);

  const loadAllLiveCollections = async () => {
    const [partiesDocs, txDocs, billDocs, advPartyDocs, advEntryDocs] = await Promise.all([
      readColFresh('parties'),
      readColFresh('party_transactions'),
      readColFresh('export_bills'),
      readColFresh('advance_parties'),
      readColFresh('advance_entries')
    ]);
    return { partiesDocs, txDocs, billDocs, advPartyDocs, advEntryDocs };
  };

  const handleRecordBefore = async () => {
    if (isBusy) return;
    setErrorMsg('');
    setIsBusy(true);
    setProgressText('Reading live Firestore collections (read-only)...');
    try {
      const live = await loadAllLiveCollections();
      const snap = buildSnapshot({ ...live, mode: 'before' });
      setBeforeSnap(snap);
      setAfterSnap(null);
      setFlipResult(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to read live Firestore data.');
    } finally {
      setIsBusy(false);
      setProgressText('');
    }
  };

  const handleRunOneTimeFlip = async () => {
    if (isBusy || !db) return;
    if (!beforeSnap) {
      setErrorMsg('Record the BEFORE snapshot (Step 1) first.');
      return;
    }
    if (!backupConfirmed) {
      setErrorMsg('Confirm that you downloaded the Full JSON Backup file first.');
      return;
    }

    setErrorMsg('');
    setIsBusy(true);
    setProgressText('Loading fresh Local records for one-time migration...');
    try {
      const live = await loadAllLiveCollections();
      const partyScopeById = new Map<string, 'local' | 'export'>();
      live.partiesDocs.forEach(d => {
        const p = d.data as Party;
        partyScopeById.set(d.id, isLocalPartyDoc(p) ? 'local' : 'export');
      });

      const ops: Array<{ col: 'parties' | 'party_transactions'; id: string; payload: Record<string, any> }> = [];
      let skippedAlreadyV2Parties = 0;
      let skippedAlreadyV2Transactions = 0;
      let flippedLocalParties = 0;
      let flippedLocalTransactions = 0;

      // Local parties only: flip openingBalance sign & stamp signRuleVersion = 2
      live.partiesDocs.forEach(d => {
        const p = d.data as Party;
        if (!isLocalPartyDoc(p)) return;
        if (p.signRuleVersion === 2) {
          skippedAlreadyV2Parties += 1;
          return;
        }
        const rawOpening = Number(p.openingBalance) || 0;
        const flippedOpening = rawOpening === 0 ? 0 : -rawOpening;
        ops.push({
          col: 'parties',
          id: d.id,
          payload: {
            openingBalance: flippedOpening,
            signRuleVersion: 2
          }
        });
        flippedLocalParties += 1;
      });

      // Local party_transactions only: flip credit <-> debit & stamp signRuleVersion = 2
      live.txDocs.forEach(d => {
        const tx = { ...(d.data as PartyTransaction), id: d.id };
        if (!isLocalTxDoc(tx, partyScopeById)) return;
        if (tx.signRuleVersion === 2) {
          skippedAlreadyV2Transactions += 1;
          return;
        }
        const nextType: 'credit' | 'debit' = tx.type === 'credit' ? 'debit' : 'credit';
        ops.push({
          col: 'party_transactions',
          id: d.id,
          payload: {
            type: nextType,
            signRuleVersion: 2
          }
        });
        flippedLocalTransactions += 1;
      });

      // Execute in safe Firestore batches (<= 400 writes per batch)
      const BATCH_LIMIT = 400;
      for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
        const chunk = ops.slice(i, i + BATCH_LIMIT);
        setProgressText(
          `Updating Local records ${Math.min(i + chunk.length, ops.length)}/${ops.length}...`
        );
        const batch = writeBatch(db);
        chunk.forEach(op => {
          batch.update(doc(db!, op.col, op.id), op.payload);
        });
        await batch.commit();
      }

      setFlipResult({
        flippedLocalParties,
        flippedLocalTransactions,
        skippedAlreadyV2Parties,
        skippedAlreadyV2Transactions,
        exportTouched: 0,
        advanceTouched: 0,
        executedAt: new Date().toISOString()
      });

      // Step 5: Re-read fresh server data and compute AFTER record
      setProgressText('Verifying AFTER totals from live Firestore...');
      const afterLive = await loadAllLiveCollections();
      const snapAfter = buildSnapshot({ ...afterLive, mode: 'after' });
      setAfterSnap(snapAfter);
    } catch (err: any) {
      setErrorMsg(
        err?.message || 'Migration failed. Stop and check your Full JSON Backup before retrying.'
      );
    } finally {
      setIsBusy(false);
      setProgressText('');
    }
  };

  const handleRecheckAfter = async () => {
    if (isBusy) return;
    setErrorMsg('');
    setIsBusy(true);
    setProgressText('Reading live Firestore for AFTER verification...');
    try {
      const live = await loadAllLiveCollections();
      setAfterSnap(buildSnapshot({ ...live, mode: 'after' }));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to verify AFTER totals.');
    } finally {
      setIsBusy(false);
      setProgressText('');
    }
  };

  const matchCheck = (() => {
    if (!beforeSnap || !afterSnap) return null;
    const localOk = totalsMatch(beforeSnap.totals.local, afterSnap.totals.local);
    const exportOk = totalsMatch(beforeSnap.totals.export, afterSnap.totals.export);
    const advanceOk = totalsMatch(beforeSnap.totals.advance, afterSnap.totals.advance);
    const countsOk =
      beforeSnap.counts.parties === afterSnap.counts.parties &&
      beforeSnap.counts.partyTransactions === afterSnap.counts.partyTransactions &&
      beforeSnap.counts.advanceParties === afterSnap.counts.advanceParties &&
      beforeSnap.counts.advanceEntries === afterSnap.counts.advanceEntries;
    return {
      allMatch: localOk && exportOk && advanceOk && countsOk,
      localOk,
      exportOk,
      advanceOk,
      countsOk
    };
  })();

  const renderTotalsTable = (title: string, snap: SnapshotData) => (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <div className="px-2.5 py-1.5 bg-slate-100 font-bold text-[11px] text-slate-800 flex items-center justify-between">
        <span>{title}</span>
        <span className="font-normal text-[10px] text-slate-500">
          {new Date(snap.capturedAt).toLocaleString()}
        </span>
      </div>
      <div className="p-2 space-y-1.5 text-[11px]">
        {(['local', 'export', 'advance'] as const).map(k => {
          const t = snap.totals[k];
          return (
            <div key={k} className="grid grid-cols-4 gap-1 items-center border-b border-slate-100 pb-1 last:border-b-0 last:pb-0">
              <span className="font-bold uppercase text-[10px] text-slate-600">{k}</span>
              <span className="text-right font-mono font-bold text-[#DC2626]">
                {fmtAmt(t.youWillGet, currency)}
              </span>
              <span className="text-right font-mono font-bold text-[#16A34A]">
                {fmtAmt(t.youWillGive, currency)}
              </span>
              <span className="text-right font-mono font-bold text-slate-900">
                {fmtAmt(t.netBalance, currency)}
                <span className="block text-[9px] font-normal text-slate-500">
                  {t.netBalance > 0.005 ? 'GET' : t.netBalance < -0.005 ? 'GIVE' : 'SETTLED'}
                </span>
              </span>
            </div>
          );
        })}
        <div className="pt-1.5 border-t border-slate-200 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] text-slate-600">
          <div>Parties: <strong className="text-slate-900">{snap.counts.parties}</strong></div>
          <div>Party Txs: <strong className="text-slate-900">{snap.counts.partyTransactions}</strong></div>
          <div>Adv Parties: <strong className="text-slate-900">{snap.counts.advanceParties}</strong></div>
          <div>Adv Entries: <strong className="text-slate-900">{snap.counts.advanceEntries}</strong></div>
          <div>Local Credit: <strong className="text-slate-900">{snap.counts.localTxCredit}</strong></div>
          <div>Local Debit: <strong className="text-slate-900">{snap.counts.localTxDebit}</strong></div>
          <div>Local v2 Parties: <strong className="text-slate-900">{snap.counts.localPartiesAlreadyV2}/{snap.counts.localParties}</strong></div>
          <div>Local v2 Txs: <strong className="text-slate-900">{snap.counts.localTxAlreadyV2}/{snap.counts.localTxTotal}</strong></div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/60 space-y-3 text-xs">
      <div className="font-bold text-amber-950 flex items-center gap-1.5">
        <ArrowRightLeft className="w-4 h-4 text-amber-700 shrink-0" />
        <span>One-Time Local Sign Rule Migration (v2)</span>
      </div>
      <p className="text-[11px] text-amber-900/90 leading-relaxed">
        Converts old Local entries (credit/debit flip) and Local opening balances (sign flip) to
        match Export &amp; Advance. Stamps <strong>signRuleVersion = 2</strong> so it can never flip twice.
        Export and Advance records are never touched.
      </p>

      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-bold text-[11px] flex items-start gap-1.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {progressText && (
        <div className="p-2 rounded-lg bg-white border border-amber-200 text-amber-900 text-[11px] font-semibold flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>{progressText}</span>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <button
          type="button"
          disabled={isBusy}
          onClick={handleRecordBefore}
          className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Step 1: Record BEFORE Totals &amp; Counts</span>
        </button>

        {beforeSnap && renderTotalsTable('BEFORE Record (No party names)', beforeSnap)}

        {beforeSnap && (
          <div className="space-y-2 pt-1">
            {beforeSnap.counts.localPartiesPending === 0 && beforeSnap.counts.localTxPending === 0 ? (
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Already migrated (all Local records have signRuleVersion = 2).</span>
              </div>
            ) : (
              <>
                <label className="flex items-start gap-2 text-[11px] text-amber-950 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={backupConfirmed}
                    onChange={e => setBackupConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400"
                  />
                  <span>
                    I have downloaded the Full JSON Backup file above and verified it saved safely.
                  </span>
                </label>
                <button
                  type="button"
                  disabled={isBusy || !backupConfirmed}
                  onClick={handleRunOneTimeFlip}
                  className="w-full py-2 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>
                    Step 3: Run One-Time Local Flip ({beforeSnap.counts.localPartiesPending} parties,{' '}
                    {beforeSnap.counts.localTxPending} entries)
                  </span>
                </button>
              </>
            )}

            <button
              type="button"
              disabled={isBusy}
              onClick={handleRecheckAfter}
              className="w-full py-1.5 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 font-bold text-[11px] cursor-pointer disabled:opacity-50"
            >
              Step 5: Re-check AFTER Totals
            </button>
          </div>
        )}

        {flipResult && (
          <div className="p-2.5 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-700 space-y-0.5">
            <div className="font-bold text-slate-900">Flip Summary</div>
            <div>Flipped Local parties: <strong>{flipResult.flippedLocalParties}</strong> (skipped v2: {flipResult.skippedAlreadyV2Parties})</div>
            <div>Flipped Local entries: <strong>{flipResult.flippedLocalTransactions}</strong> (skipped v2: {flipResult.skippedAlreadyV2Transactions})</div>
            <div>Export touched: <strong>{flipResult.exportTouched}</strong> | Advance touched: <strong>{flipResult.advanceTouched}</strong></div>
          </div>
        )}

        {afterSnap && renderTotalsTable('AFTER Record (Unified Rule)', afterSnap)}

        {matchCheck && beforeSnap && afterSnap && (
          <div
            className={`p-3 rounded-xl border text-[11px] space-y-1 ${
              matchCheck.allMatch
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="font-black text-xs flex items-center gap-1.5">
              {matchCheck.allMatch ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>MATCH — All Totals &amp; Counts Match BEFORE</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>NOT MATCH — STOP &amp; Check Differences</span>
                </>
              )}
            </div>
            <div>
              Local: <strong>{matchCheck.localOk ? 'OK' : 'DIFF'}</strong> | Export:{' '}
              <strong>{matchCheck.exportOk ? 'OK' : 'DIFF'}</strong> | Advance:{' '}
              <strong>{matchCheck.advanceOk ? 'OK' : 'DIFF'}</strong> | Counts:{' '}
              <strong>{matchCheck.countsOk ? 'OK' : 'DIFF'}</strong>
            </div>
            {!matchCheck.allMatch && (
              <div className="pt-1 space-y-1 text-[10px]">
                <div>
                  Local Net diff: <strong>{fmtAmt(afterSnap.totals.local.netBalance - beforeSnap.totals.local.netBalance, currency)}</strong>
                </div>
                <div>
                  Export Net diff: <strong>{fmtAmt(afterSnap.totals.export.netBalance - beforeSnap.totals.export.netBalance, currency)}</strong>
                </div>
                <div>
                  Advance Net diff: <strong>{fmtAmt(afterSnap.totals.advance.netBalance - beforeSnap.totals.advance.netBalance, currency)}</strong>
                </div>
                <div className="font-bold pt-1">
                  Rollback: Do not add new entries. Restore `parties` and `party_transactions` from your downloaded Full JSON Backup file (using the Restore steps in the backup card above).
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
