import React, { useEffect, useMemo, useState } from 'react';
import { Coins, ShieldCheck, WifiOff } from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { AdvanceLedgerAdjustmentInput } from '../../types/factory';
import { formatCurrency } from '../../utils/factoryFormatters';
import { getAdvanceBalance, getAdvanceCategoryLabel } from '../../utils/advanceLedger';

interface AdvanceAdjustmentSectionProps {
  selectedPartyName?: string;
  billAmount: number;
  value: AdvanceLedgerAdjustmentInput | null;
  onChange: (next: AdvanceLedgerAdjustmentInput | null) => void;
  currency: string;
  disabled?: boolean;
}

export const AdvanceAdjustmentSection: React.FC<AdvanceAdjustmentSectionProps> = ({
  selectedPartyName,
  billAmount,
  value,
  onChange,
  currency,
  disabled = false
}) => {
  const { advanceParties = [], advanceEntries = [], customPartyCategories = [], settings } = useFactory();
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [manualPartyId, setManualPartyId] = useState<string | null>(null);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Reset manual override whenever selectedPartyName changes on the bill
  useEffect(() => {
    setManualPartyId(null);
  }, [selectedPartyName]);

  const advanceCustomCats = useMemo(
    () => (customPartyCategories || []).filter(c => c.ledgerScope === 'advance'),
    [customPartyCategories]
  );

  const autoMatchedParty = useMemo(() => {
    const norm = (selectedPartyName || '').trim().toLowerCase();
    if (!norm) return null;
    return advanceParties.find(p => p.name.trim().toLowerCase() === norm) || null;
  }, [advanceParties, selectedPartyName]);

  const activeAdvanceParty = useMemo(() => {
    if (manualPartyId === '__none__') return null;
    if (manualPartyId) {
      return advanceParties.find(p => p.id === manualPartyId) || null;
    }
    return autoMatchedParty;
  }, [manualPartyId, advanceParties, autoMatchedParty]);

  const liveAdvanceBalance = useMemo(() => {
    if (!activeAdvanceParty) return 0;
    return Math.max(0, getAdvanceBalance(activeAdvanceParty.id, advanceEntries));
  }, [activeAdvanceParty, advanceEntries]);

  const cleanBillAmt = Math.max(0, Number(billAmount) || 0);
  const maxCut = Math.min(liveAdvanceBalance, cleanBillAmt);
  const currentMode = value?.mode || 'none';
  const currentCutAmount =
    !isOnline || !activeAdvanceParty || currentMode === 'none'
      ? 0
      : currentMode === 'full'
        ? maxCut
        : Math.max(0, Math.min(maxCut, Number(value?.cutAmount) || 0));
  const payableNow = Math.max(0, Number((cleanBillAmt - currentCutAmount).toFixed(2)));

  // Keep parent state synced if billAmount or liveAdvanceBalance changes while mode === 'full' or party auto-matches
  useEffect(() => {
    if (!activeAdvanceParty || !isOnline || liveAdvanceBalance <= 0) {
      if (value && value.cutAmount > 0) {
        onChange(null);
      }
      return;
    }
    if (value?.advancePartyId === activeAdvanceParty.id) {
      if (value.mode === 'full' && Math.abs(value.cutAmount - maxCut) >= 0.01) {
        onChange({
          advancePartyId: activeAdvanceParty.id,
          advancePartyName: activeAdvanceParty.name,
          mode: 'full',
          cutAmount: maxCut
        });
      } else if (value.mode === 'partial' && value.cutAmount > maxCut) {
        onChange({
          advancePartyId: activeAdvanceParty.id,
          advancePartyName: activeAdvanceParty.name,
          mode: 'partial',
          cutAmount: maxCut
        });
      }
    }
  }, [activeAdvanceParty, liveAdvanceBalance, maxCut, isOnline, value, onChange]);

  const handleSelectMode = (mode: 'full' | 'partial' | 'none') => {
    if (!activeAdvanceParty || !isOnline || disabled) return;
    if (mode === 'none') {
      onChange({
        advancePartyId: activeAdvanceParty.id,
        advancePartyName: activeAdvanceParty.name,
        mode: 'none',
        cutAmount: 0
      });
      return;
    }
    if (mode === 'full') {
      onChange({
        advancePartyId: activeAdvanceParty.id,
        advancePartyName: activeAdvanceParty.name,
        mode: 'full',
        cutAmount: maxCut
      });
      return;
    }
    onChange({
      advancePartyId: activeAdvanceParty.id,
      advancePartyName: activeAdvanceParty.name,
      mode: 'partial',
      cutAmount: value && value.cutAmount > 0 ? Math.min(maxCut, value.cutAmount) : maxCut
    });
  };

  if (advanceParties.length === 0) return null;

  return (
    <div className="rounded-xl border-2 border-blue-200 bg-gradient-to-br from-blue-50/80 via-indigo-50/40 to-slate-50/60 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Coins className="w-4 h-4 text-blue-600 shrink-0" />
          <span className="font-black text-xs uppercase text-blue-900">
            Advance Adjustment - From Advance Ledger
          </span>
        </div>
        {isOnline ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
            <ShieldCheck className="w-3 h-3" />
            Live Advance Balance
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-black">
            <WifiOff className="w-3 h-3" />
            OFFLINE - Advance Entry Not Allowed
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
            Advance Ledger Party
          </label>
          <select
            disabled={disabled || !isOnline}
            value={activeAdvanceParty ? activeAdvanceParty.id : '__none__'}
            onChange={e => {
              const id = e.target.value;
              setManualPartyId(id);
              if (id === '__none__') {
                onChange(null);
              } else {
                const target = advanceParties.find(p => p.id === id);
                if (target) {
                  const bal = Math.max(0, getAdvanceBalance(target.id, advanceEntries));
                  const defaultCut = Math.min(bal, cleanBillAmt);
                  onChange(
                    defaultCut > 0
                      ? { advancePartyId: target.id, advancePartyName: target.name, mode: 'none', cutAmount: 0 }
                      : null
                  );
                }
              }
            }}
            className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white text-xs font-bold text-slate-800"
          >
            <option value="__none__">-- No Advance Ledger Party --</option>
            {advanceParties.map(p => {
              const bal = getAdvanceBalance(p.id, advanceEntries);
              return (
                <option key={p.id} value={p.id}>
                  {p.name} ({getAdvanceCategoryLabel(p.category, advanceCustomCats, settings.ledgerCategoryMeta)}) — Bal: {formatCurrency(bal, currency)}
                </option>
              );
            })}
          </select>
        </div>

        <div className="rounded-lg bg-white border border-blue-200 px-3 py-1.5 flex items-center justify-between">
          <span className="text-[11px] font-bold text-slate-600">Advance Balance:</span>
          <span
            className={`text-sm font-black font-mono ${
              liveAdvanceBalance > 0 ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            {formatCurrency(liveAdvanceBalance, currency)}
          </span>
        </div>
      </div>

      {activeAdvanceParty && liveAdvanceBalance > 0 && isOnline && (
        <div className="space-y-2.5 pt-1 border-t border-blue-200/70">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={currentMode === 'full'}
                onChange={() => handleSelectMode(currentMode === 'full' ? 'none' : 'full')}
                className="rounded border-blue-400 text-blue-600"
              />
              <span>Deduct Full Advance</span>
            </label>
            <label className="inline-flex items-center gap-1.5 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={currentMode === 'partial'}
                onChange={() => handleSelectMode(currentMode === 'partial' ? 'none' : 'partial')}
                className="rounded border-blue-400 text-blue-600"
              />
              <span>Partial Cut</span>
            </label>
            <label className="inline-flex items-center gap-1.5 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={currentMode === 'none'}
                onChange={() => handleSelectMode('none')}
                className="rounded border-slate-400 text-slate-600"
              />
              <span>Do Not Deduct Advance</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div>
              <label className="block text-[10px] font-bold uppercase text-blue-800 mb-1">
                Advance to Cut (Max {formatCurrency(maxCut, currency)})
              </label>
              <input
                type="number"
                min={0}
                max={maxCut}
                step="any"
                disabled={disabled || currentMode === 'none'}
                value={currentMode === 'none' ? '0' : String(currentCutAmount)}
                onChange={e => {
                  const raw = Math.max(0, Math.min(maxCut, Number(e.target.value) || 0));
                  onChange({
                    advancePartyId: activeAdvanceParty.id,
                    advancePartyName: activeAdvanceParty.name,
                    mode: raw >= maxCut && maxCut > 0 ? 'full' : raw === 0 ? 'none' : 'partial',
                    cutAmount: raw
                  });
                }}
                className="w-full px-3 py-1.5 rounded-lg border border-blue-300 bg-white font-mono font-black text-sm text-rose-700 disabled:bg-slate-100 disabled:text-slate-400"
              />
            </div>

            <div className="rounded-lg bg-white border-2 border-indigo-200 px-3 py-2 flex items-center justify-between">
              <span className="text-[11px] font-black uppercase text-indigo-900">Payable Now:</span>
              <span className="text-sm font-black font-mono text-indigo-800">
                {formatCurrency(payableNow, currency)}
              </span>
            </div>
          </div>

          {currentCutAmount > 0 && (
            <div className="text-[11px] font-bold text-slate-700 bg-white/80 rounded-lg px-2.5 py-1.5 border border-blue-200">
              Bill {formatCurrency(cleanBillAmt, currency)} - Advance Cut{' '}
              {formatCurrency(currentCutAmount, currency)} = Payable{' '}
              {formatCurrency(payableNow, currency)}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
