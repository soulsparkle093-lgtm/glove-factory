import React, { useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { Party, PartyTransaction } from '../../types/factory';
import { formatCurrency } from '../../utils/factoryFormatters';

const toSortableDateTime = (dateStr?: string, timestampStr?: string): string => {
  const d = (dateStr || (timestampStr ? timestampStr.slice(0, 10) : '') || '').slice(0, 10);
  const timePart = timestampStr && timestampStr.length >= 19 ? timestampStr.slice(11, 23) : '00:00:00.000';
  return `${d}T${timePart}`;
};

export interface BillSummaryAdjustmentsPayload {
  othersAmount?: number;
  specialDiscount?: number;
  advanceAmount?: number;
  advanceNote?: string;
  expenseAmount?: number;
  expenseNote?: string;
  cashExpenseAmount?: number;
  cashExpenseNote?: string;
}

export interface ComputedBillSummaryData {
  subTotal: number;
  others: number;
  specialDisc: number;
  netTotal: number;
  preBalance: number;
  advance: number;
  expense: number;
  cashExpense: number;
  paidAmount: number;
  balance: number;
  balanceStatus: 'give' | 'get' | 'clear';
  balanceLabel: string;
}

export function computePartyPreBalanceBeforeBill(params: {
  party?: Party | null;
  partyTransactions: PartyTransaction[];
  billId?: string;
  billDate?: string;
  billCreatedAt?: string;
}): number {
  const { party, partyTransactions, billId, billDate, billCreatedAt } = params;
  if (!party) return 0;

  let bal = Number(party.openingBalance) || 0;
  const partyTxs = partyTransactions.filter(t => t.partyId === party.id);

  if (!billId) {
    for (const t of partyTxs) {
      const amt = Number(t.amount) || 0;
      bal += t.type === 'debit' ? amt : -amt;
    }
    return bal;
  }

  const cutoff = toSortableDateTime(billDate, billCreatedAt || '9999-12-31T23:59:59.999Z');
  for (const t of partyTxs) {
    if (t.exportBillId === billId || t.receiveBillId === billId || t.referenceId === billId) {
      continue;
    }
    if (billDate) {
      const txKey = toSortableDateTime(t.date, t.createdAt);
      if (txKey > cutoff) continue;
    }
    const amt = Number(t.amount) || 0;
    bal += t.type === 'debit' ? amt : -amt;
  }
  return bal;
}

export function computePartyPriorAdvanceBeforeBill(params: {
  partyId?: string;
  partyTransactions: PartyTransaction[];
  billId?: string;
  billDate?: string;
  billCreatedAt?: string;
}): number {
  const { partyId, partyTransactions, billId, billDate, billCreatedAt } = params;
  if (!partyId) return 0;
  const cutoff = toSortableDateTime(billDate, billCreatedAt || '9999-12-31T23:59:59.999Z');
  let total = 0;
  for (const t of partyTransactions) {
    if (t.partyId !== partyId) continue;
    if (billId && (t.exportBillId === billId || t.receiveBillId === billId || t.referenceId === billId)) {
      continue;
    }
    if (billDate) {
      const txKey = toSortableDateTime(t.date, t.createdAt);
      if (txKey > cutoff) continue;
    }
    const isAdv =
      t.billAdjustmentType === 'advance' ||
      /\badvance\b/i.test(t.description || '');
    if (isAdv) {
      total += Math.max(0, Number(t.amount) || 0);
    }
  }
  return Number(total.toFixed(2));
}

export function computeBillSummaryData(params: {
  mode: 'sale' | 'receive';
  billId?: string;
  billDate?: string;
  billCreatedAt?: string;
  subTotal: number;
  othersAmount?: number;
  specialDiscount?: number;
  advanceAmount?: number;
  expenseAmount?: number;
  cashExpenseAmount?: number;
  billPaidAmount?: number;
  isPaidStatus?: boolean;
  isCancelled?: boolean;
  party?: Party | null;
  partyTransactions: PartyTransaction[];
  preBalanceOverride?: number;
}): ComputedBillSummaryData {
  const {
    mode,
    billId,
    billDate,
    billCreatedAt,
    party,
    partyTransactions,
    preBalanceOverride,
    isCancelled
  } = params;

  const preBalance =
    preBalanceOverride !== undefined
      ? Number(preBalanceOverride) || 0
      : computePartyPreBalanceBeforeBill({
          party,
          partyTransactions,
          billId,
          billDate,
          billCreatedAt
        });

  if (isCancelled) {
    const balanceStatus: 'give' | 'get' | 'clear' =
      preBalance < 0 ? 'give' : preBalance > 0 ? 'get' : 'clear';
    const balanceLabel =
      balanceStatus === 'give'
        ? 'Balance Payable - Due To Party (Minus)'
        : balanceStatus === 'get'
          ? 'Balance Receivable - Due From Party (Plus)'
          : 'Settled - Zero Balance';
    return {
      subTotal: 0,
      others: 0,
      specialDisc: 0,
      netTotal: 0,
      preBalance,
      advance: 0,
      expense: 0,
      cashExpense: 0,
      paidAmount: 0,
      balance: preBalance,
      balanceStatus,
      balanceLabel
    };
  }

  const subTotal = Number(params.subTotal) || 0;
  const others = Math.max(0, Number(params.othersAmount) || 0);
  const specialDisc = Math.max(0, Number(params.specialDiscount) || 0);
  const netTotal = Number((subTotal + others - specialDisc).toFixed(2));
  const advance = Math.max(0, Number(params.advanceAmount) || 0);
  const expense = Math.max(0, Number(params.expenseAmount) || 0);
  const cashExpense = Math.max(0, Number(params.cashExpenseAmount) || 0);

  let linkedPaidFromTxs = 0;
  if (billId) {
    linkedPaidFromTxs = partyTransactions
      .filter(
        t =>
          (t.exportBillId === billId || t.receiveBillId === billId || t.referenceId === billId) &&
          t.referenceType === 'cash_payment' &&
          !t.billAdjustmentType
      )
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
  }

  const storedPaid = Math.max(0, Number(params.billPaidAmount) || 0);
  let paidAmount = Math.max(storedPaid, linkedPaidFromTxs);
  if (params.isPaidStatus && paidAmount === 0 && advance + expense + cashExpense < netTotal) {
    paidAmount = Math.max(0, netTotal - advance - expense - cashExpense);
  }

  const balance =
    mode === 'receive'
      ? preBalance - netTotal + advance + expense + cashExpense + paidAmount
      : netTotal + preBalance - advance - expense - cashExpense - paidAmount;

  const balanceStatus: 'give' | 'get' | 'clear' =
    balance < 0 ? 'give' : balance > 0 ? 'get' : 'clear';
  const balanceLabel =
    balanceStatus === 'give'
      ? 'Balance Payable - Due To Party (Minus)'
      : balanceStatus === 'get'
        ? 'Balance Receivable - Due From Party (Plus)'
        : 'Settled - Zero Balance';

  return {
    subTotal,
    others,
    specialDisc,
    netTotal,
    preBalance,
    advance,
    expense,
    cashExpense,
    paidAmount,
    balance,
    balanceStatus,
    balanceLabel
  };
}

function formatSignedCurrency(value: number, currency: string): string {
  const absFormatted = formatCurrency(Math.abs(value), currency);
  if (value < 0) return `-${absFormatted}`;
  return absFormatted;
}

type EditableFieldKey = 'advance' | 'expense' | 'cash_expense' | 'others' | 'special_disc';

interface LocalBillSummaryBoxProps {
  currency: string;
  summary: ComputedBillSummaryData;
  totalPlusAmount?: number;
  totalMinusAmount?: number;
  advanceRows?: Array<{ id: string; description: string; amount: number }>;
  advanceBalanceBefore?: number;
  advanceBalanceAfter?: number;
  advanceNote?: string;
  expenseNote?: string;
  cashExpenseNote?: string;
  isCancelled?: boolean;
  onSaveAdjustments?: (payload: BillSummaryAdjustmentsPayload) => Promise<void>;
}

export const LocalBillSummaryBox: React.FC<LocalBillSummaryBoxProps> = ({
  currency,
  summary,
  totalPlusAmount,
  totalMinusAmount,
  advanceRows,
  advanceBalanceBefore,
  advanceBalanceAfter,
  advanceNote,
  expenseNote,
  cashExpenseNote,
  isCancelled,
  onSaveAdjustments
}) => {
  const [editingKey, setEditingKey] = useState<EditableFieldKey | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const openEditor = (key: EditableFieldKey) => {
    setEditingKey(key);
    if (key === 'advance') {
      setAmountInput(summary.advance > 0 ? String(summary.advance) : '');
      setNoteInput(advanceNote || '');
    } else if (key === 'expense') {
      setAmountInput(summary.expense > 0 ? String(summary.expense) : '');
      setNoteInput(expenseNote || '');
    } else if (key === 'cash_expense') {
      setAmountInput(summary.cashExpense > 0 ? String(summary.cashExpense) : '');
      setNoteInput(cashExpenseNote || '');
    } else if (key === 'others') {
      setAmountInput(summary.others > 0 ? String(summary.others) : '');
      setNoteInput('');
    } else if (key === 'special_disc') {
      setAmountInput(summary.specialDisc > 0 ? String(summary.specialDisc) : '');
      setNoteInput('');
    }
  };

  const handleSave = async () => {
    if (!onSaveAdjustments || !editingKey || isSaving) return;
    const numericVal = Math.max(0, Number(amountInput) || 0);
    const payload: BillSummaryAdjustmentsPayload = {};
    if (editingKey === 'advance') {
      payload.advanceAmount = numericVal;
      payload.advanceNote = noteInput.trim();
    } else if (editingKey === 'expense') {
      payload.expenseAmount = numericVal;
      payload.expenseNote = noteInput.trim();
    } else if (editingKey === 'cash_expense') {
      payload.cashExpenseAmount = numericVal;
      payload.cashExpenseNote = noteInput.trim();
    } else if (editingKey === 'others') {
      payload.othersAmount = numericVal;
    } else if (editingKey === 'special_disc') {
      payload.specialDiscount = numericVal;
    }
    try {
      setIsSaving(true);
      await onSaveAdjustments(payload);
      setEditingKey(null);
    } finally {
      setIsSaving(false);
    }
  };

  const canEdit = Boolean(onSaveAdjustments) && !isCancelled;

  const renderInlineEditor = (key: EditableFieldKey, withNote: boolean, label: string) => {
    if (editingKey !== key) return null;
    return (
      <div className="mt-1.5 rounded-lg border border-blue-200 bg-blue-50/70 p-2 space-y-1.5">
        <div className="text-[10px] font-bold uppercase text-blue-800">{label}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="number"
            min="0"
            step="any"
            value={amountInput}
            onChange={e => setAmountInput(e.target.value)}
            placeholder="Amount"
            className="w-28 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            autoFocus
          />
          {withNote && (
            <input
              type="text"
              value={noteInput}
              onChange={e => setNoteInput(e.target.value)}
              placeholder="Note (e.g. Advance received)"
              className="flex-1 min-w-[140px] rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          )}
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="inline-flex items-center gap-1 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
          >
            <Check className="w-3 h-3" />
            <span>Save</span>
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => setEditingKey(null)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  const balanceBoxClass =
    summary.balanceStatus === 'give'
      ? 'bg-rose-50 border-rose-300 text-rose-700'
      : summary.balanceStatus === 'get'
        ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
        : 'bg-slate-100 border-slate-300 text-slate-700';

  const hasPlus = totalPlusAmount !== undefined && Math.abs(totalPlusAmount) >= 0.005;
  const hasMinus = totalMinusAmount !== undefined && Math.abs(totalMinusAmount) >= 0.005;
  const showAdvance =
    summary.advance > 0 || (advanceRows && advanceRows.length > 0) || editingKey === 'advance';
  const showAdvTrack =
    Math.abs(advanceBalanceBefore || 0) >= 0.005 || Math.abs(advanceBalanceAfter || 0) >= 0.005;
  const showExpense = summary.expense > 0 || editingKey === 'expense';
  const showCashExpense = summary.cashExpense > 0 || editingKey === 'cash_expense';
  const showOthers = summary.others > 0 || editingKey === 'others';
  const showSpecialDisc = summary.specialDisc > 0 || editingKey === 'special_disc';
  const showPreBalance = Math.abs(summary.preBalance) >= 0.005;
  const showNetRemaining = summary.advance > 0;
  const showPaidAmount = summary.paidAmount > 0;

  const hiddenEditableActions: Array<{ key: EditableFieldKey; label: string }> = [
    ...(!showAdvance ? [{ key: 'advance' as const, label: '+ Advance' }] : []),
    ...(!showExpense ? [{ key: 'expense' as const, label: '+ Expense' }] : []),
    ...(!showCashExpense ? [{ key: 'cash_expense' as const, label: '+ Cash Exp' }] : []),
    ...(!showOthers ? [{ key: 'others' as const, label: '+ Others' }] : []),
    ...(!showSpecialDisc ? [{ key: 'special_disc' as const, label: '+ Disc' }] : [])
  ];

  return (
    <div className="flex justify-end">
      <div className="w-full sm:w-[400px] rounded-xl border-2 border-slate-300 bg-slate-50/60 overflow-hidden shadow-xs">
        <div className="px-3.5 py-2 bg-slate-800 text-white flex items-center justify-between">
          <span className="text-[11px] font-black uppercase tracking-wider">Bill Summary</span>
        </div>

        <div className="divide-y divide-slate-200 text-xs">
          {hasPlus && (
            <div className="px-3.5 py-1.5 flex items-center justify-between bg-emerald-50/40">
              <span className="font-bold text-slate-700">Total Plus Amount</span>
              <span className="font-mono font-bold text-slate-900">
                {formatCurrency(totalPlusAmount || 0, currency)}
              </span>
            </div>
          )}
          {hasMinus && (
            <div className="px-3.5 py-1.5 flex items-center justify-between bg-rose-50/40">
              <span className="font-bold text-rose-700">Total Minus Amount</span>
              <span className="font-mono font-bold text-rose-700">
                - {formatCurrency(totalMinusAmount || 0, currency)}
              </span>
            </div>
          )}

          {/* 1. Bill Total (Always shown, supports signed negative totals) */}
          <div className="px-3.5 py-2 flex items-center justify-between bg-white">
            <span className="font-bold text-slate-700">Total Amount</span>
            <span className={`font-mono font-black ${summary.subTotal < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
              {formatSignedCurrency(summary.subTotal, currency)}
            </span>
          </div>

          {/* 2. Advance Payment Taken / Deducted */}
          {showAdvance && (
            <div className="px-3.5 py-2 bg-blue-50/35">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-blue-800">Advance (Deducted)</span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditor('advance')}
                      className="inline-flex items-center gap-0.5 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                      <span>Edit</span>
                    </button>
                  )}
                </div>
                <span className="font-mono font-bold text-blue-700">
                  - {formatCurrency(summary.advance, currency)}
                </span>
              </div>
              {advanceRows && advanceRows.length > 0 && (
                <div className="mt-1 space-y-0.5 pl-2 border-l-2 border-blue-300">
                  {advanceRows.map((ar, idx) => (
                    <div key={ar.id || idx} className="flex items-center justify-between text-[10px] text-blue-800">
                      <span>{ar.description}</span>
                      <span className="font-mono font-bold">- {formatCurrency(ar.amount, currency)}</span>
                    </div>
                  ))}
                </div>
              )}
              {showAdvTrack && (
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-blue-900 bg-blue-100/70 rounded px-2 py-1">
                  <span>Prev Adv: <strong>{formatCurrency(advanceBalanceBefore || 0, currency)}</strong></span>
                  <span>Rem Adv: <strong>{formatSignedCurrency(advanceBalanceAfter || 0, currency)}</strong></span>
                </div>
              )}
              {advanceNote && (
                <div className="text-[10px] text-slate-500 mt-0.5">Note: {advanceNote}</div>
              )}
              {renderInlineEditor('advance', true, 'Edit Advance Payment Deducted')}
            </div>
          )}

          {/* 3. Expense */}
          {showExpense && (
            <div className="px-3.5 py-2 bg-white">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-700">Expense</span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditor('expense')}
                      className="inline-flex items-center gap-0.5 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                      <span>Edit</span>
                    </button>
                  )}
                </div>
                <span className="font-mono font-bold text-slate-900">
                  {formatCurrency(summary.expense, currency)}
                </span>
              </div>
              {expenseNote && (
                <div className="text-[10px] text-slate-500 mt-0.5">Note: {expenseNote}</div>
              )}
              {renderInlineEditor('expense', true, 'Edit Expense')}
            </div>
          )}

          {/* 4. Cash Expense */}
          {showCashExpense && (
            <div className="px-3.5 py-2 bg-white">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-700">Cash Expense</span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditor('cash_expense')}
                      className="inline-flex items-center gap-0.5 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                      <span>Edit</span>
                    </button>
                  )}
                </div>
                <span className="font-mono font-bold text-slate-900">
                  {formatCurrency(summary.cashExpense, currency)}
                </span>
              </div>
              {cashExpenseNote && (
                <div className="text-[10px] text-slate-500 mt-0.5">Note: {cashExpenseNote}</div>
              )}
              {renderInlineEditor('cash_expense', true, 'Edit Cash Expense')}
            </div>
          )}

          {/* 5. Others & Special Discount */}
          {showOthers && (
            <div className="px-3.5 py-2 bg-white">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-600">Others (+)</span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditor('others')}
                      className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                      <span>Edit</span>
                    </button>
                  )}
                </div>
                <span className="font-mono font-bold text-slate-800">
                  {formatCurrency(summary.others, currency)}
                </span>
              </div>
              {renderInlineEditor('others', false, 'Edit Others Charges')}
            </div>
          )}

          {showSpecialDisc && (
            <div className="px-3.5 py-2 bg-white">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-600">Others / Special Disc (-)</span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditor('special_disc')}
                      className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                      <span>Edit</span>
                    </button>
                  )}
                </div>
                <span className="font-mono font-bold text-slate-800">
                  {formatCurrency(summary.specialDisc, currency)}
                </span>
              </div>
              {renderInlineEditor('special_disc', false, 'Edit Special Discount')}
            </div>
          )}

          {/* 6. Previous Balance */}
          {showPreBalance && (
            <div className="px-3.5 py-2 flex items-center justify-between bg-slate-50">
              <span className="font-bold text-slate-700">Previous Balance</span>
              <span
                className={`font-mono font-black ${
                  summary.preBalance < 0
                    ? 'text-rose-700'
                    : summary.preBalance > 0
                      ? 'text-emerald-700'
                      : 'text-slate-700'
                }`}
              >
                {formatSignedCurrency(summary.preBalance, currency)}
              </span>
            </div>
          )}

          {/* 7. Balance / Remaining (After Advance) */}
          {showNetRemaining && (
            <div className="px-3.5 py-2 flex items-center justify-between bg-slate-100">
              <span className="font-black text-slate-900">Net Total / Balance Remaining</span>
              <span className="font-mono font-black text-sm text-slate-950">
                {formatSignedCurrency(summary.netTotal - summary.advance, currency)}
              </span>
            </div>
          )}

          {/* 8. Paid Amount */}
          {showPaidAmount && (
            <div className="px-3.5 py-2 flex items-center justify-between bg-white">
              <span className="font-bold text-slate-700">Paid Amount</span>
              <span className="font-mono font-bold text-emerald-700">
                {formatCurrency(summary.paidAmount, currency)}
              </span>
            </div>
          )}

          {/* Compact quick-add actions when editable */}
          {canEdit && hiddenEditableActions.length > 0 && (
            <div className="px-3 py-1.5 bg-white flex flex-wrap items-center gap-1">
              {hiddenEditableActions.map(act => (
                <button
                  key={act.key}
                  type="button"
                  onClick={() => openEditor(act.key)}
                  className="rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 px-2 py-0.5 text-[10px] font-bold text-slate-600 cursor-pointer transition"
                >
                  {act.label}
                </button>
              ))}
            </div>
          )}

          {/* 9. Final Balance (Always shown) */}
          <div className={`px-3.5 py-2.5 border-t-2 ${balanceBoxClass}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-black text-xs uppercase">Final Balance</span>
              <span className="font-mono font-black text-base">
                {formatSignedCurrency(summary.balance, currency)}
              </span>
            </div>
            <div className="text-[11px] font-black mt-0.5">{summary.balanceLabel}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
