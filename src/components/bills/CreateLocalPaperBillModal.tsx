import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, Minus, Plus, Receipt, Trash2, X } from 'lucide-react';
import { AdvanceLedgerAdjustmentInput, BillAttachment, BillCategory, ExportBill, Party, PartyTransaction } from '../../types/factory';
import { formatCurrency, getTodayKarachiDate, toPlainDateYMD } from '../../utils/factoryFormatters';
import { computePartyPreBalanceBeforeBill, computePartyPriorAdvanceBeforeBill } from './LocalBillSummaryBox';
import { AdvanceAdjustmentSection } from './AdvanceAdjustmentSection';
import { BillAttachmentsField } from './BillAttachmentsField';
import { AiBillFillBar } from './AiBillFillBar';
import { ExtractedBillData, matchPartyByExtractedName } from '../../utils/aiBillExtract';
import { DragScrollDiv } from '../../hooks/useDragToScroll';
import { DateInputDMY } from '../common/DateInputDMY';

interface PaperBillDraftRow {
  id: string;
  rowType: 'plus' | 'minus';
  description: string;
  qty: string;
  unit: string;
  rate: string;
  discount: string;
}

interface PaperBillAdvanceRow {
  id: string;
  description: string;
  amount: string;
}

interface CreateLocalPaperBillModalProps {
  isOpen: boolean;
  onClose: () => void;
  party: Party | null;
  localParties: Party[];
  partyTransactions: PartyTransaction[];
  defaultBillNo: string;
  editingBill?: ExportBill | null;
  currency: string;
  onSave: (payload: {
    editingBillId?: string;
    partyId: string;
    companyName: string;
    billNo: string;
    date: string;
    entryType: 'give' | 'take';
    billCategory?: BillCategory;
    attachments?: BillAttachment[];
    items: Array<{
      id: string;
      article: string;
      size: string;
      unit?: string;
      rowType?: 'plus' | 'minus';
      qty: number;
      rate: number;
      grossTotal?: number;
      discount?: number;
      amount: number;
    }>;
    totalPairs: number;
    totalPlusAmount: number;
    totalMinusAmount: number;
    subTotal: number;
    othersAmount: number;
    specialDiscount: number;
    advanceAmount: number;
    advanceRows?: Array<{ id: string; description: string; amount: number }>;
    advanceBalanceBefore?: number;
    advanceBalanceAfter?: number;
    advanceNote?: string;
    expenseAmount: number;
    expenseNote?: string;
    cashExpenseAmount: number;
    cashExpenseNote?: string;
    preBalanceSnapshot: number;
    finalTotalAmount: number;
    paidAmount: number;
    billAmount: number;
    description?: string;
    advanceLedgerAdjustment?: AdvanceLedgerAdjustmentInput;
  }) => Promise<void>;
  onConvertToRandomEntry?: (payload: {
    editingBillId: string;
    partyId: string;
    companyName: string;
    billNo: string;
    date: string;
    entryType: 'give' | 'take';
    amount: number;
    description: string;
    attachments: BillAttachment[];
  }) => Promise<void>;
}

function formatSigned(val: number, currency: string): string {
  const f = formatCurrency(Math.abs(val), currency);
  return val < 0 ? `-${f}` : f;
}

export const CreateLocalPaperBillModal: React.FC<CreateLocalPaperBillModalProps> = ({
  isOpen,
  onClose,
  party,
  localParties,
  partyTransactions,
  defaultBillNo,
  editingBill,
  currency,
  onSave,
  onConvertToRandomEntry
}) => {
  const [paperMode, setPaperMode] = useState<'paper_bill' | 'random_entry'>('paper_bill');
  const [randomAmountInput, setRandomAmountInput] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [entryType, setEntryType] = useState<'give' | 'take'>('take');
  const [billCategory, setBillCategory] = useState<BillCategory>('gloves_pairs');
  const [attachments, setAttachments] = useState<BillAttachment[]>([]);
  const [billNo, setBillNo] = useState('');
  const [billDate, setBillDate] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<PaperBillDraftRow[]>([]);
  const [othersInput, setOthersInput] = useState('');
  const [specialDiscInput, setSpecialDiscInput] = useState('');
  const [preBalInput, setPreBalInput] = useState('0');
  const [preBalTouched, setPreBalTouched] = useState(false);
  const [advanceRows, setAdvanceRows] = useState<PaperBillAdvanceRow[]>([]);
  const [advanceBeforeInput, setAdvanceBeforeInput] = useState('0');
  const [advanceBeforeTouched, setAdvanceBeforeTouched] = useState(false);
  const [advanceInput, setAdvanceInput] = useState('');
  const [advanceNote, setAdvanceNote] = useState('');
  const [expenseInput, setExpenseInput] = useState('');
  const [expenseNote, setExpenseNote] = useState('');
  const [cashExpenseInput, setCashExpenseInput] = useState('');
  const [cashExpenseNote, setCashExpenseNote] = useState('');
  const [paidInput, setPaidInput] = useState('');
  const [advLedgerAdj, setAdvLedgerAdj] = useState<AdvanceLedgerAdjustmentInput | null>(null);
  const [openedOptional, setOpenedOptional] = useState<Record<string, boolean>>({});
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const activeParty = useMemo(() => {
    if (party && !editingBill) return party;
    return localParties.find(p => p.id === selectedPartyId) || party || null;
  }, [party, editingBill, localParties, selectedPartyId]);

  const autoPreBalance = useMemo(
    () =>
      computePartyPreBalanceBeforeBill({
        party: activeParty,
        partyTransactions,
        billId: editingBill?.id,
        billDate: billDate || undefined,
        billCreatedAt: editingBill?.createdAt
      }),
    [activeParty, partyTransactions, editingBill, billDate]
  );

  const autoPriorAdvance = useMemo(
    () =>
      computePartyPriorAdvanceBeforeBill({
        partyId: activeParty?.id,
        partyTransactions,
        billId: editingBill?.id,
        billDate: billDate || undefined,
        billCreatedAt: editingBill?.createdAt
      }),
    [activeParty, partyTransactions, editingBill, billDate]
  );

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (editingBill) {
      setSelectedPartyId(editingBill.partyId || party?.id || '');
      setEntryType(editingBill.entryType === 'give' ? 'give' : 'take');
      setBillCategory(editingBill.billCategory === 'material_receipt' ? 'material_receipt' : 'gloves_pairs');
      setAttachments(editingBill.attachments ? [...editingBill.attachments] : []);
      setBillNo(editingBill.billNo || defaultBillNo);
      setBillDate(toPlainDateYMD(editingBill.date) || getTodayKarachiDate());
      setNotes(editingBill.description || '');
      const mappedRows: PaperBillDraftRow[] =
        editingBill.items && editingBill.items.length > 0
          ? editingBill.items.map((it, idx) => ({
              id: it.id || `pbi-${idx}-${Date.now()}`,
              rowType: it.rowType === 'minus' ? 'minus' : 'plus',
              description: it.article || '',
              qty: it.qty > 0 ? String(it.qty) : '',
              unit: it.unit || it.size || 'Pairs',
              rate: it.rate > 0 ? String(it.rate) : '',
              discount: it.discount && it.discount > 0 ? String(it.discount) : ''
            }))
          : [
              {
                id: `pbi-${Date.now()}`,
                rowType: 'plus',
                description: Math.abs(editingBill.billAmount || 0) >= 0.005 ? (editingBill.description || '') : '',
                qty: Math.abs(editingBill.billAmount || 0) >= 0.005 ? (editingBill.totalPairs > 0 ? String(editingBill.totalPairs) : '1') : '',
                unit: 'Pairs',
                rate: Math.abs(editingBill.billAmount || 0) >= 0.005 ? String(editingBill.billAmount) : '',
                discount: ''
              }
            ];
      setRows(mappedRows);
      setOthersInput(editingBill.othersAmount ? String(editingBill.othersAmount) : '');
      setSpecialDiscInput(editingBill.specialDiscount ? String(editingBill.specialDiscount) : '');
      if (editingBill.advanceRows && editingBill.advanceRows.length > 0) {
        setAdvanceRows(
          editingBill.advanceRows.map((ar, i) => ({
            id: ar.id || `adv-${i}-${Date.now()}`,
            description: ar.description || 'Advance Deducted',
            amount: ar.amount > 0 ? String(ar.amount) : ''
          }))
        );
      } else {
        setAdvanceRows([]);
      }
      if (editingBill.advanceBalanceBefore !== undefined) {
        setAdvanceBeforeInput(String(editingBill.advanceBalanceBefore));
        setAdvanceBeforeTouched(true);
      } else {
        setAdvanceBeforeTouched(false);
      }
      setAdvanceInput(editingBill.advanceAmount ? String(editingBill.advanceAmount) : '');
      setAdvanceNote(editingBill.advanceNote || '');
      setExpenseInput(editingBill.expenseAmount ? String(editingBill.expenseAmount) : '');
      setExpenseNote(editingBill.expenseNote || '');
      setCashExpenseInput(editingBill.cashExpenseAmount ? String(editingBill.cashExpenseAmount) : '');
      setCashExpenseNote(editingBill.cashExpenseNote || '');
      setPaidInput(editingBill.paidAmount ? String(editingBill.paidAmount) : '');
      if (editingBill.preBalanceSnapshot !== undefined) {
        setPreBalInput(String(editingBill.preBalanceSnapshot));
        setPreBalTouched(true);
      } else {
        setPreBalTouched(false);
      }
    } else {
      const initParty = party || localParties[0];
      setSelectedPartyId(initParty?.id || '');
      setEntryType(initParty?.type === 'supplier' || initParty?.type === 'cutter_maker' ? 'give' : 'take');
      setBillCategory('gloves_pairs');
      setAttachments([]);
      setBillNo(defaultBillNo);
      setBillDate(getTodayKarachiDate());
      setNotes('');
      setRows([
        {
          id: `pbi-${Date.now()}`,
          rowType: 'plus',
          description: '',
          qty: '',
          unit: 'Pairs',
          rate: '',
          discount: ''
        }
      ]);
      setAdvanceRows([]);
      setAdvanceBeforeTouched(false);
      setOthersInput('');
      setSpecialDiscInput('');
      setAdvanceInput('');
      setAdvanceNote('');
      setExpenseInput('');
      setExpenseNote('');
      setCashExpenseInput('');
      setCashExpenseNote('');
      setPaidInput('');
      setPreBalTouched(false);
    }
    setAdvLedgerAdj(null);
    setOpenedOptional({});
    setPaperMode(editingBill?.entryKind === 'random_entry' ? 'random_entry' : 'paper_bill');
    setRandomAmountInput(
      editingBill && Math.abs(Number(editingBill.billAmount) || 0) > 0
        ? String(Math.abs(Number(editingBill.billAmount) || 0))
        : ''
    );
  }, [isOpen, editingBill, party, localParties, defaultBillNo]);

  useEffect(() => {
    if (!isOpen || preBalTouched) return;
    setPreBalInput(String(autoPreBalance));
  }, [isOpen, autoPreBalance, preBalTouched]);

  useEffect(() => {
    if (!isOpen || advanceBeforeTouched) return;
    setAdvanceBeforeInput(String(autoPriorAdvance));
  }, [isOpen, autoPriorAdvance, advanceBeforeTouched]);

  const calc = useMemo(() => {
    let plusQty = 0;
    let minusQty = 0;
    let totalPlus = 0;
    let totalMinus = 0;

    const computedRows = rows.map(r => {
      const q = Math.max(0, Number(r.qty) || 0);
      const rt = Math.max(0, Number(r.rate) || 0);
      const gross = Number((q * rt).toFixed(2));
      const disc = Math.max(0, Number(r.discount) || 0);
      const total = Math.max(0, Number((gross - disc).toFixed(2)));
      if (r.rowType === 'minus') {
        minusQty += q;
        totalMinus += total;
      } else {
        plusQty += q;
        totalPlus += total;
      }
      return { ...r, qtyNum: q, rateNum: rt, gross, disc, total };
    });

    const subTotal = Number((totalPlus - totalMinus).toFixed(2));
    const others = Math.max(0, Number(othersInput) || 0);
    const specialDisc = Math.max(0, Number(specialDiscInput) || 0);
    const netTotal = Number((subTotal + others - specialDisc).toFixed(2));
    const preBalance = Number(preBalInput) || 0;
    const advanceRowsTotal = Number(
      advanceRows.reduce((s, ar) => s + Math.max(0, Number(ar.amount) || 0), 0).toFixed(2)
    );
    const manualAdv = Math.max(0, Number(advanceInput) || 0);
    const advance = advanceRows.length > 0 ? Math.max(advanceRowsTotal, manualAdv) : manualAdv;
    const advanceBefore = Math.max(0, Number(advanceBeforeInput) || 0);
    const advanceAfter = Number((advanceBefore - advance).toFixed(2));
    const billBalanceRemaining = Number((netTotal - advance).toFixed(2));
    const expense = Math.max(0, Number(expenseInput) || 0);
    const cashExpense = Math.max(0, Number(cashExpenseInput) || 0);
    const paid = Math.max(0, Number(paidInput) || 0);
    const balance = Number((netTotal + preBalance - advance - expense - cashExpense - paid).toFixed(2));

    const balanceStatus: 'give' | 'get' | 'clear' =
      balance < 0 ? 'give' : balance > 0 ? 'get' : 'clear';
    const balanceLabel =
      balanceStatus === 'give'
        ? 'Balance Payable - Due To Party (Minus)'
        : balanceStatus === 'get'
          ? 'Balance Receivable - Due From Party (Plus)'
          : 'Settled - Zero Balance';

    return {
      computedRows,
      totalPairs: minusQty > 0 ? Math.max(0, plusQty - minusQty) : plusQty,
      totalPlus: Number(totalPlus.toFixed(2)),
      totalMinus: Number(totalMinus.toFixed(2)),
      subTotal,
      others,
      specialDisc,
      netTotal,
      preBalance,
      advance,
      advanceRowsTotal,
      advanceBefore,
      advanceAfter,
      billBalanceRemaining,
      expense,
      cashExpense,
      paid,
      balance,
      balanceStatus,
      balanceLabel
    };
  }, [
    rows,
    advanceRows,
    advanceBeforeInput,
    othersInput,
    specialDiscInput,
    preBalInput,
    advanceInput,
    expenseInput,
    cashExpenseInput,
    paidInput
  ]);

  if (!isOpen) return null;

  const handleAddRow = (rowType: 'plus' | 'minus') => {
    setRows(prev => [
      ...prev,
      {
        id: `pbi-${Date.now()}-${prev.length}`,
        rowType,
        description: '',
        qty: '',
        unit: 'Pairs',
        rate: '',
        discount: ''
      }
    ]);
  };

  const handleAddAdvanceRow = () => {
    setAdvanceRows(prev => [
      ...prev,
      { id: `adv-${Date.now()}-${prev.length}`, description: '', amount: '' }
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    if (paperMode === 'random_entry' && editingBill && onConvertToRandomEntry) {
      const amt = Math.abs(Number(randomAmountInput) || 0);
      const hasValidAtt = attachments.some(a => a && a.url);
      if (amt <= 0 && !hasValidAtt) {
        setErrorMsg('Enter a valid amount greater than 0 or attach a PDF / Picture.');
        return;
      }
      setErrorMsg('');
      try {
        setIsSaving(true);
        await onConvertToRandomEntry({
          editingBillId: editingBill.id,
          partyId: activeParty?.id || editingBill.partyId || '',
          companyName: activeParty?.name || editingBill.companyName || 'Unassigned',
          billNo: billNo.trim(),
          date: toPlainDateYMD(billDate) || getTodayKarachiDate(),
          entryType,
          amount: amt,
          description:
            notes.trim() ||
            (entryType === 'give' ? 'You Gave' : 'You Got'),
          attachments
        });
        onClose();
      } catch (err: any) {
        setErrorMsg(err?.message || 'Could not convert Local Bill to Random Entry.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    if (!billNo.trim()) {
      setErrorMsg('Bill No. is required.');
      return;
    }
    const hasValidAttachments = attachments.some(a => a && a.url);
    const hasPartialItemRow = calc.computedRows.some(r => {
      const touched = Boolean(r.description.trim() || r.qtyNum > 0 || r.rateNum > 0 || r.disc > 0);
      return touched && (!r.description.trim() || r.qtyNum <= 0 || r.rateNum <= 0);
    });
    if (hasPartialItemRow) {
      setErrorMsg('Please complete or delete the partially filled item row (Description, Qty, and Rate required).');
      return;
    }
    const hasPartialAdvRow = advanceRows.some(ar => {
      const touched = Boolean(ar.description.trim() || (Number(ar.amount) || 0) > 0);
      return touched && (!ar.description.trim() || (Number(ar.amount) || 0) <= 0);
    });
    if (hasPartialAdvRow) {
      setErrorMsg('Please complete or remove the partially filled Advance row.');
      return;
    }
    const validRows = calc.computedRows.filter(r => r.description.trim() && r.qtyNum > 0 && r.rateNum > 0);
    if (validRows.length === 0 && !hasValidAttachments) {
      setErrorMsg('Please enter at least one item row OR attach a bill PDF/picture.');
      return;
    }
    const cleanAdvRows = advanceRows
      .filter(ar => ar.description.trim() || (Number(ar.amount) || 0) > 0)
      .map(ar => ({
        id: ar.id,
        description: ar.description.trim() || 'Advance',
        amount: Math.max(0, Number(ar.amount) || 0)
      }));
    setErrorMsg('');
    try {
      setIsSaving(true);
      await onSave({
        editingBillId: editingBill?.id,
        partyId: activeParty?.id || '',
        companyName: activeParty?.name || 'Unassigned',
        billNo: billNo.trim(),
        date: toPlainDateYMD(billDate) || getTodayKarachiDate(),
        entryType,
        billCategory,
        attachments,
        items: validRows.map(r => ({
          id: r.id,
          article: r.description.trim(),
          size: (r.unit || (billCategory === 'material_receipt' ? 'PCS' : 'Pairs')).trim() || 'Pairs',
          unit: (r.unit || (billCategory === 'material_receipt' ? 'PCS' : 'Pairs')).trim() || 'Pairs',
          rowType: r.rowType,
          qty: r.qtyNum,
          rate: r.rateNum,
          grossTotal: r.gross,
          discount: r.disc,
          amount: r.total
        })),
        totalPairs: calc.totalPairs,
        totalPlusAmount: calc.totalPlus,
        totalMinusAmount: calc.totalMinus,
        subTotal: calc.subTotal,
        othersAmount: calc.others,
        specialDiscount: calc.specialDisc,
        advanceAmount: calc.advance,
        advanceRows: cleanAdvRows,
        advanceBalanceBefore: calc.advanceBefore,
        advanceBalanceAfter: calc.advanceAfter,
        advanceNote: advanceNote.trim() || undefined,
        expenseAmount: calc.expense,
        expenseNote: expenseNote.trim() || undefined,
        cashExpenseAmount: calc.cashExpense,
        cashExpenseNote: cashExpenseNote.trim() || undefined,
        preBalanceSnapshot: calc.preBalance,
        finalTotalAmount: calc.balance,
        paidAmount: calc.paid,
        billAmount: calc.netTotal,
        description:
          notes.trim() ||
          (billCategory === 'material_receipt'
            ? validRows.map(r => r.description.trim()).filter(Boolean).join(', ')
            : '')
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save Local Bill.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs overflow-y-auto"
    >
      <form
        onSubmit={handleSubmit}
        onClick={e => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden my-auto max-h-[94vh] flex flex-col border border-slate-200"
      >
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Receipt className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="font-black text-base">
                {editingBill ? `Edit Local Paper Bill (${editingBill.billNo})` : 'Create Bill (Local Ledger — Paper Bill Style)'}
              </h3>
              <p className="text-[11px] text-slate-300">
                Local Party Paper Bill with Sub Total, Pre Balance, Advance, Expense &amp; Balance
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="p-1.5 hover:bg-white/15 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
          <AiBillFillBar
            existingAttachments={attachments}
            contextHint={{
              ledgerScope: 'local',
              entryKind: 'bill',
              knownParties: localParties.map(p => p.name),
              currency
            }}
            matchedPartyLabel={activeParty?.name}
            onAttachmentOnly={att => {
              setAttachments(prev => (prev.some(a => a.id === att.id) ? prev : [...prev, att]));
            }}
            onApplyExtracted={(data: ExtractedBillData, attachment) => {
              if (attachment) {
                setAttachments(prev => (prev.some(a => a.id === attachment.id) ? prev : [...prev, attachment]));
              }
              if (data.billNo) setBillNo(data.billNo);
              if (data.billDate) setBillDate(data.billDate);
              if (data.notes) setNotes(data.notes);
              if (data.direction === 'give' || data.direction === 'take') {
                setEntryType(data.direction);
              }
              if (data.partyName && (!party || editingBill)) {
                const matched = matchPartyByExtractedName(data.partyName, localParties);
                if (matched) {
                  setSelectedPartyId(matched.id);
                  setPreBalTouched(false);
                  setAdvanceBeforeTouched(false);
                  if (!data.direction) {
                    setEntryType(matched.type === 'supplier' || matched.type === 'cutter_maker' ? 'give' : 'take');
                  }
                }
              }
              if (data.items.length > 0) {
                const now = Date.now();
                setRows(
                  data.items.map((it, idx) => {
                    const hasQty = it.qty > 0;
                    const hasRate = it.rate > 0;
                    const hasAmt = it.amount > 0;
                    const resolvedQty = hasQty ? String(it.qty) : !hasRate && hasAmt ? '1' : '';
                    const resolvedRate = hasRate
                      ? String(it.rate)
                      : !hasQty && hasAmt
                        ? String(it.amount)
                        : hasQty && hasAmt
                          ? String(Number((it.amount / it.qty).toFixed(2)))
                          : '';
                    return {
                      id: `pbi-ai-${now}-${idx}`,
                      rowType: it.rowType === 'minus' ? 'minus' : 'plus',
                      description: it.article || '',
                      qty: resolvedQty,
                      unit: it.size || (billCategory === 'material_receipt' ? 'PCS' : 'Pairs'),
                      rate: resolvedRate,
                      discount: ''
                    };
                  })
                );
              } else if (data.totalAmount > 0) {
                setRandomAmountInput(String(data.totalAmount));
                setRows([
                  {
                    id: `pbi-ai-${Date.now()}`,
                    rowType: 'plus',
                    description: data.notes || 'Bill Item',
                    qty: '1',
                    unit: billCategory === 'material_receipt' ? 'PCS' : 'Pairs',
                    rate: String(data.totalAmount),
                    discount: ''
                  }
                ]);
              }
            }}
          />

          {editingBill && onConvertToRandomEntry && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 space-y-1.5">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-600 px-1">
                Entry Type Select Karen:
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPaperMode('paper_bill')}
                  className={`px-3 py-2 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                    paperMode === 'paper_bill'
                      ? 'bg-blue-700 text-white border-blue-800 shadow-xs'
                      : 'bg-white text-blue-800 border-blue-200 hover:bg-blue-50'
                  }`}
                >
                  Paper Bill (Full)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaperMode('random_entry');
                    if (!randomAmountInput && Math.abs(calc.netTotal) > 0) {
                      setRandomAmountInput(String(Math.abs(calc.netTotal)));
                    }
                  }}
                  className={`px-3 py-2 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                    paperMode === 'random_entry'
                      ? 'bg-[#16A34A] text-white border-emerald-700 shadow-xs'
                      : 'bg-white text-emerald-800 border-emerald-200 hover:bg-emerald-50'
                  }`}
                >
                  Random Entry (Sirf Ledger)
                </button>
              </div>
            </div>
          )}

          {paperMode === 'random_entry' && editingBill ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase text-slate-700">
                  Ledger Side:
                </span>
                <div className="grid grid-cols-2 gap-2 flex-1 min-w-[200px]">
                  <button
                    type="button"
                    onClick={() => setEntryType('give')}
                    className={`px-3 py-2 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                      entryType === 'give'
                        ? 'bg-[#16A34A] text-white border-[#16A34A] shadow-xs'
                        : 'bg-white text-[#16A34A] border-emerald-200 hover:bg-emerald-50'
                    }`}
                  >
                    You Gave
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryType('take')}
                    className={`px-3 py-2 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                      entryType === 'take'
                        ? 'bg-[#DC2626] text-white border-[#DC2626] shadow-xs'
                        : 'bg-white text-[#DC2626] border-rose-200 hover:bg-rose-50'
                    }`}
                  >
                    You Got
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Local Party *</label>
                  <select
                    value={selectedPartyId}
                    onChange={e => setSelectedPartyId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold text-xs"
                  >
                    {localParties.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount ({currency}) *</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={randomAmountInput}
                    onChange={e => setRandomAmountInput(e.target.value)}
                    onFocus={e => e.target.select()}
                    placeholder="Amount"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Date *</label>
                  <DateInputDMY
                    required
                    value={billDate}
                    onChange={setBillDate}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Bill / Slip No. (Optional)</label>
                  <input
                    type="text"
                    value={billNo}
                    onChange={e => setBillNo(e.target.value)}
                    placeholder="Optional reference"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Details / Description</label>
                <input
                  type="text"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="e.g. Cash / Material / Adjustment"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>
          ) : (
          <>
          {/* Ledger Entry Side & Bill Type Selector */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-black uppercase text-slate-700">
                Ledger Side:
              </span>
              <div className="grid grid-cols-2 gap-2 flex-1 min-w-[200px]">
                <button
                  type="button"
                  onClick={() => setEntryType('give')}
                  className={`px-3 py-2 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                    entryType === 'give'
                      ? 'bg-[#16A34A] text-white border-[#16A34A] shadow-xs'
                      : 'bg-white text-[#16A34A] border-emerald-200 hover:bg-emerald-50'
                  }`}
                >
                  You Gave
                </button>
                <button
                  type="button"
                  onClick={() => setEntryType('take')}
                  className={`px-3 py-2 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                    entryType === 'take'
                      ? 'bg-[#DC2626] text-white border-[#DC2626] shadow-xs'
                      : 'bg-white text-[#DC2626] border-rose-200 hover:bg-rose-50'
                  }`}
                >
                  You Got
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-black uppercase text-slate-700">
                Bill Type:
              </span>
              <div className="grid grid-cols-2 gap-2 flex-1 min-w-[220px]">
                <button
                  type="button"
                  onClick={() => setBillCategory('material_receipt')}
                  className={`px-3 py-2 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                    billCategory === 'material_receipt'
                      ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                      : 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50'
                  }`}
                >
                  Material Receipt
                </button>
                <button
                  type="button"
                  onClick={() => setBillCategory('gloves_pairs')}
                  className={`px-3 py-2 rounded-lg text-xs font-black border-2 transition cursor-pointer ${
                    billCategory === 'gloves_pairs'
                      ? 'bg-blue-700 text-white border-blue-800 shadow-xs'
                      : 'bg-white text-blue-800 border-blue-200 hover:bg-blue-50'
                  }`}
                >
                  Gloves / Pairs
                </button>
              </div>
            </div>
          </div>

          {/* Header Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Local Party *</label>
              {party && !editingBill ? (
                <input
                  type="text"
                  readOnly
                  value={party.name}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-100 font-black text-slate-900 text-xs"
                />
              ) : (
                <select
                  value={selectedPartyId}
                  onChange={e => {
                    setSelectedPartyId(e.target.value);
                    setPreBalTouched(false);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-900 text-xs"
                >
                  <option value="">-- Select Local Party --</option>
                  {localParties.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Invoice / Bill No. *</label>
              <input
                type="text"
                required
                value={billNo}
                onChange={e => setBillNo(e.target.value)}
                placeholder="LOC-001"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-slate-900 text-xs"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Bill Date *</label>
              <DateInputDMY
                required
                value={billDate}
                onChange={setBillDate}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 text-xs"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Remarks / Details</label>
              <input
                type="text"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Optional note..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 text-xs"
              />
            </div>
          </div>

          {/* Items Table */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="font-black uppercase text-[11px] text-slate-700">
                Bill Items (Product Description / Qty &amp; Unit / Rate / Gross / Discount / Total)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAddRow('plus')}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] cursor-pointer shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add Item Row</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddRow('minus')}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black text-[11px] cursor-pointer shadow-2xs"
                >
                  <Minus className="w-3.5 h-3.5" />
                  <span>- Minus Item Row</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddAdvanceRow}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-black text-[11px] cursor-pointer shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Advance Row</span>
                </button>
              </div>
            </div>
            <DragScrollDiv className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-[10px] uppercase text-slate-600">
                  <tr>
                    <th className="py-2 px-2.5 w-20">Type</th>
                    <th className="py-2 px-2.5">Product Description *</th>
                    <th className="py-2 px-2.5 w-24">Qty *</th>
                    <th className="py-2 px-2.5 w-24">Unit</th>
                    <th className="py-2 px-2.5 w-24">Rate *</th>
                    <th className="py-2 px-2.5 w-24 text-right">Gross Total</th>
                    <th className="py-2 px-2.5 w-24">Discount</th>
                    <th className="py-2 px-2.5 w-28 text-right">Total</th>
                    <th className="py-2 px-2 w-10 text-center">Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calc.computedRows.map((row, idx) => {
                    const isMinus = row.rowType === 'minus';
                    return (
                      <tr key={row.id} className={isMinus ? 'bg-rose-50/75' : 'bg-emerald-50/40'}>
                        <td className="py-2 px-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setRows(prev =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, rowType: r.rowType === 'minus' ? 'plus' : 'minus' } : r
                                )
                              )
                            }
                            title={isMinus ? 'Click to switch to + Plus' : 'Click to switch to - Minus'}
                            className={`inline-flex items-center px-2 py-1 rounded-md text-[10px] font-black uppercase border cursor-pointer transition whitespace-nowrap ${
                              isMinus
                                ? 'bg-rose-600 text-white border-rose-700 hover:bg-rose-700'
                                : 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                            }`}
                          >
                            {isMinus ? '[- Minus]' : '[+ Plus]'}
                          </button>
                        </td>
                        <td className="py-2 px-2.5">
                          <input
                            type="text"
                            value={row.description}
                            onChange={e => {
                              const v = e.target.value;
                              setRows(prev => prev.map((r, i) => (i === idx ? { ...r, description: v } : r)));
                            }}
                            placeholder={isMinus ? 'e.g. Returned Goods / Deduction' : 'e.g. 4 Way Black'}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={row.qty}
                            onChange={e => {
                              const v = e.target.value;
                              setRows(prev => prev.map((r, i) => (i === idx ? { ...r, qty: v } : r)));
                            }}
                            onFocus={e => e.target.select()}
                            placeholder="0"
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <input
                            type="text"
                            list="paper-bill-units"
                            value={row.unit}
                            onChange={e => {
                              const v = e.target.value;
                              setRows(prev => prev.map((r, i) => (i === idx ? { ...r, unit: v } : r)));
                            }}
                            placeholder="Pairs"
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                          />
                        </td>
                        <td className="py-2 px-2.5">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={row.rate}
                            onChange={e => {
                              const v = e.target.value;
                              setRows(prev => prev.map((r, i) => (i === idx ? { ...r, rate: v } : r)));
                            }}
                            onFocus={e => e.target.select()}
                            placeholder="0"
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right"
                          />
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-700 whitespace-nowrap">
                          {formatCurrency(row.gross, currency)}
                        </td>
                        <td className="py-2 px-2.5">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={row.discount}
                            onChange={e => {
                              const v = e.target.value;
                              setRows(prev => prev.map((r, i) => (i === idx ? { ...r, discount: v } : r)));
                            }}
                            onFocus={e => e.target.select()}
                            placeholder="0"
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-right"
                          />
                        </td>
                        <td
                          className={`py-2 px-2.5 text-right font-mono font-black whitespace-nowrap ${
                            isMinus ? 'text-rose-700' : 'text-slate-900'
                          }`}
                        >
                          {isMinus ? `- ${formatCurrency(row.total, currency)}` : formatCurrency(row.total, currency)}
                        </td>
                        <td className="py-2 px-2 text-center">
                          {rows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setRows(prev => prev.filter((_, i) => i !== idx))}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="Remove row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DragScrollDiv>
            <datalist id="paper-bill-units">
              <option value="Pairs" />
              <option value="YARD" />
              <option value="KG" />
              <option value="PCS" />
              <option value="DZN" />
              <option value="ROLL" />
            </datalist>
          </div>

          {/* BLUE Advance Rows Section */}
          {advanceRows.length > 0 && (
            <div className="rounded-xl border-2 border-blue-300 bg-blue-50/70 overflow-hidden">
              <div className="px-4 py-2 bg-blue-700 text-white font-black text-[11px] uppercase flex items-center justify-between">
                <span>Advance Rows (Deducted From Bill Total)</span>
                <span className="font-mono">- {formatCurrency(calc.advanceRowsTotal, currency)}</span>
              </div>
              <div className="p-3 space-y-2">
                {advanceRows.map((ar, idx) => (
                  <div
                    key={ar.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white border border-blue-200 rounded-lg p-2"
                  >
                    <div className="sm:col-span-2">
                      <span className="inline-block px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-300 text-[10px] font-black uppercase">
                        ADVANCE -
                      </span>
                    </div>
                    <div className="sm:col-span-6">
                      <input
                        type="text"
                        value={ar.description}
                        onChange={e => {
                          const v = e.target.value;
                          setAdvanceRows(prev => prev.map((x, i) => (i === idx ? { ...x, description: v } : x)));
                        }}
                        placeholder="Advance description (e.g. Cash Advance Taken) *"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white font-semibold text-xs"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={ar.amount}
                        onChange={e => {
                          const v = e.target.value;
                          setAdvanceRows(prev => prev.map((x, i) => (i === idx ? { ...x, amount: v } : x)));
                          setAdvanceInput('');
                        }}
                        placeholder="Amount *"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white font-mono font-bold text-right text-blue-800 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-1 text-right">
                      <button
                        type="button"
                        onClick={() => setAdvanceRows(prev => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-blue-600 hover:text-rose-700 cursor-pointer"
                        title="Delete Advance Row"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Advance Balance Tracking Card — hidden when zero unless opened */}
          {(calc.advanceBefore > 0 || calc.advance > 0 || advanceRows.length > 0 || openedOptional.advTrack) && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-blue-800 mb-1">
                  Total Advance Previously ({currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={advanceBeforeInput}
                  onChange={e => {
                    setAdvanceBeforeTouched(true);
                    setAdvanceBeforeInput(e.target.value);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white font-mono font-bold text-xs text-slate-900"
                />
              </div>
              <div>
                <span className="block text-[10px] font-black uppercase text-blue-800 mb-1">
                  Advance Deducted In This Bill
                </span>
                <div className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-white font-mono font-black text-xs text-blue-700">
                  - {formatCurrency(calc.advance, currency)}
                </div>
              </div>
              <div>
                <span className="block text-[10px] font-black uppercase text-blue-800 mb-1">
                  Remaining Advance Balance
                </span>
                <div className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-white font-mono font-black text-xs text-slate-900">
                  {formatSigned(calc.advanceAfter, currency)}
                </div>
              </div>
            </div>
          )}

          {/* Compact Bill Summary Box — hides zero lines; Total Amount & FINAL BALANCE always visible */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
              <div className="font-black text-[11px] uppercase text-slate-700">
                Add Optional Summary Fields
              </div>
              <div className="flex flex-wrap gap-1.5">
                {!(calc.others > 0 || openedOptional.others) && (
                  <button
                    type="button"
                    onClick={() => setOpenedOptional(p => ({ ...p, others: true }))}
                    className="rounded-md border border-slate-300 bg-white hover:bg-blue-50 hover:border-blue-400 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    + Others (+)
                  </button>
                )}
                {!(calc.specialDisc > 0 || openedOptional.specialDisc) && (
                  <button
                    type="button"
                    onClick={() => setOpenedOptional(p => ({ ...p, specialDisc: true }))}
                    className="rounded-md border border-slate-300 bg-white hover:bg-blue-50 hover:border-blue-400 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    + Special Disc (-)
                  </button>
                )}
                {!(calc.advance > 0 || advanceRows.length > 0 || openedOptional.advance) && (
                  <button
                    type="button"
                    onClick={() => setOpenedOptional(p => ({ ...p, advance: true }))}
                    className="rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 text-[11px] font-bold text-blue-700 cursor-pointer"
                  >
                    + Advance (-)
                  </button>
                )}
                {!(calc.expense > 0 || openedOptional.expense) && (
                  <button
                    type="button"
                    onClick={() => setOpenedOptional(p => ({ ...p, expense: true }))}
                    className="rounded-md border border-slate-300 bg-white hover:bg-blue-50 hover:border-blue-400 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    + Expense (-)
                  </button>
                )}
                {!(calc.cashExpense > 0 || openedOptional.cashExpense) && (
                  <button
                    type="button"
                    onClick={() => setOpenedOptional(p => ({ ...p, cashExpense: true }))}
                    className="rounded-md border border-slate-300 bg-white hover:bg-blue-50 hover:border-blue-400 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    + Cash Expense (-)
                  </button>
                )}
                {!(calc.paid > 0 || openedOptional.paid) && (
                  <button
                    type="button"
                    onClick={() => setOpenedOptional(p => ({ ...p, paid: true }))}
                    className="rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 cursor-pointer"
                  >
                    + Paid Amount
                  </button>
                )}
                {!(Math.abs(calc.preBalance) >= 0.005 || openedOptional.preBalance) && (
                  <button
                    type="button"
                    onClick={() => setOpenedOptional(p => ({ ...p, preBalance: true }))}
                    className="rounded-md border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    + Previous Balance
                  </button>
                )}
              </div>

              {(calc.advance > 0 || advanceRows.length > 0 || openedOptional.advance || advanceNote) && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-0.5">Advance Note</label>
                  <input
                    type="text"
                    value={advanceNote}
                    onChange={e => setAdvanceNote(e.target.value)}
                    placeholder="e.g. Advance 10,000 received"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  />
                </div>
              )}
              {(calc.expense > 0 || openedOptional.expense || expenseNote) && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-0.5">Expense Note</label>
                  <input
                    type="text"
                    value={expenseNote}
                    onChange={e => setExpenseNote(e.target.value)}
                    placeholder="e.g. Freight / Loading expense"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  />
                </div>
              )}
              {(calc.cashExpense > 0 || openedOptional.cashExpense || cashExpenseNote) && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-0.5">Cash Expense Note</label>
                  <input
                    type="text"
                    value={cashExpenseNote}
                    onChange={e => setCashExpenseNote(e.target.value)}
                    placeholder="e.g. Cash paid / received"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  />
                </div>
              )}
            </div>

            <div className="lg:col-span-7 rounded-xl border-2 border-slate-800 overflow-hidden bg-white">
              <div className="px-3.5 py-2 bg-slate-800 text-white font-black text-[11px] uppercase flex items-center justify-between">
                <span>Bill Summary</span>
                {calc.totalMinus > 0 && (
                  <span className="text-[10px] font-mono text-rose-300">
                    Plus {formatCurrency(calc.totalPlus, currency)} - Minus {formatCurrency(calc.totalMinus, currency)}
                  </span>
                )}
              </div>
              <div className="divide-y divide-slate-200 text-xs">
                {calc.totalPlus > 0 && calc.totalMinus > 0 && (
                  <div className="px-3.5 py-1.5 flex items-center justify-between bg-emerald-50/40">
                    <span className="font-bold text-slate-700">Total Plus Amount</span>
                    <span className="font-mono font-bold text-slate-900">
                      {formatCurrency(calc.totalPlus, currency)}
                    </span>
                  </div>
                )}
                {calc.totalMinus > 0 && (
                  <div className="px-3.5 py-1.5 flex items-center justify-between bg-rose-50/40">
                    <span className="font-bold text-rose-700">Total Minus Amount</span>
                    <span className="font-mono font-bold text-rose-700">
                      - {formatCurrency(calc.totalMinus, currency)}
                    </span>
                  </div>
                )}
                <div className="px-3.5 py-2 flex items-center justify-between bg-slate-50">
                  <span className="font-black text-slate-900">Total Amount</span>
                  <span className={`font-mono font-black ${calc.subTotal < 0 ? 'text-rose-700' : 'text-slate-950'}`}>
                    {formatSigned(calc.subTotal, currency)}
                  </span>
                </div>
                {(calc.others > 0 || openedOptional.others) && (
                  <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                    <span className="font-semibold text-slate-700">Others (+)</span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={othersInput}
                      onChange={e => setOthersInput(e.target.value)}
                      onBlur={() => {
                        if (!(Number(othersInput) > 0)) setOpenedOptional(p => ({ ...p, others: false }));
                      }}
                      placeholder="0"
                      className="w-32 px-2.5 py-1 rounded-lg border border-slate-300 font-mono font-bold text-right"
                    />
                  </div>
                )}
                {(calc.specialDisc > 0 || openedOptional.specialDisc) && (
                  <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                    <span className="font-semibold text-slate-700">Special Disc (-)</span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={specialDiscInput}
                      onChange={e => setSpecialDiscInput(e.target.value)}
                      onBlur={() => {
                        if (!(Number(specialDiscInput) > 0)) setOpenedOptional(p => ({ ...p, specialDisc: false }));
                      }}
                      placeholder="0"
                      className="w-32 px-2.5 py-1 rounded-lg border border-slate-300 font-mono font-bold text-right"
                    />
                  </div>
                )}
                {(calc.advance > 0 || advanceRows.length > 0 || openedOptional.advance) && (
                  <div className="px-3.5 py-2 flex items-center justify-between gap-3 bg-blue-50/50">
                    <span className="font-bold text-blue-800">Advance (Deducted)</span>
                    {advanceRows.length > 0 ? (
                      <span className="font-mono font-black text-blue-700">
                        - {formatCurrency(calc.advance, currency)}
                      </span>
                    ) : (
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={advanceInput}
                        onChange={e => setAdvanceInput(e.target.value)}
                        onBlur={() => {
                          if (!(Number(advanceInput) > 0)) setOpenedOptional(p => ({ ...p, advance: false }));
                        }}
                        placeholder="0"
                        className="w-32 px-2.5 py-1 rounded-lg border border-blue-300 font-mono font-bold text-right text-blue-800"
                      />
                    )}
                  </div>
                )}
                {calc.advance > 0 && (
                  <div className="px-3.5 py-2 flex items-center justify-between bg-slate-100">
                    <span className="font-black text-slate-900">Balance / Remaining</span>
                    <span className="font-mono font-black text-sm text-blue-800">
                      {formatSigned(calc.billBalanceRemaining, currency)}
                    </span>
                  </div>
                )}
                {(Math.abs(calc.preBalance) >= 0.005 || openedOptional.preBalance) && (
                  <div className="px-3.5 py-2 flex items-center justify-between gap-3 bg-slate-50">
                    <div>
                      <span className="font-bold text-slate-700">Previous Balance</span>
                      <button
                        type="button"
                        onClick={() => {
                          setPreBalTouched(false);
                          setPreBalInput(String(autoPreBalance));
                        }}
                        className="ml-2 text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        (Auto: {formatSigned(autoPreBalance, currency)})
                      </button>
                    </div>
                    <input
                      type="number"
                      step="any"
                      value={preBalInput}
                      onChange={e => {
                        setPreBalTouched(true);
                        setPreBalInput(e.target.value);
                      }}
                      onBlur={() => {
                        if (Math.abs(Number(preBalInput) || 0) < 0.005) setOpenedOptional(p => ({ ...p, preBalance: false }));
                      }}
                      className={`w-32 px-2.5 py-1 rounded-lg border border-slate-300 font-mono font-black text-right ${
                        calc.preBalance < 0
                          ? 'text-[#16A34A]'
                          : calc.preBalance > 0
                            ? 'text-[#DC2626]'
                            : 'text-slate-700'
                      }`}
                    />
                  </div>
                )}
                {(calc.expense > 0 || openedOptional.expense) && (
                  <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                    <span className="font-bold text-slate-700">Expense (-)</span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={expenseInput}
                      onChange={e => setExpenseInput(e.target.value)}
                      onBlur={() => {
                        if (!(Number(expenseInput) > 0)) setOpenedOptional(p => ({ ...p, expense: false }));
                      }}
                      placeholder="0"
                      className="w-32 px-2.5 py-1 rounded-lg border border-slate-300 font-mono font-bold text-right"
                    />
                  </div>
                )}
                {(calc.cashExpense > 0 || openedOptional.cashExpense) && (
                  <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                    <span className="font-bold text-slate-700">Cash Expense (-)</span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={cashExpenseInput}
                      onChange={e => setCashExpenseInput(e.target.value)}
                      onBlur={() => {
                        if (!(Number(cashExpenseInput) > 0)) setOpenedOptional(p => ({ ...p, cashExpense: false }));
                      }}
                      placeholder="0"
                      className="w-32 px-2.5 py-1 rounded-lg border border-slate-300 font-mono font-bold text-right"
                    />
                  </div>
                )}
                {(calc.paid > 0 || openedOptional.paid) && (
                  <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                    <span className="font-bold text-slate-700">Paid Amount (-)</span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={paidInput}
                      onChange={e => setPaidInput(e.target.value)}
                      onBlur={() => {
                        if (!(Number(paidInput) > 0)) setOpenedOptional(p => ({ ...p, paid: false }));
                      }}
                      placeholder="0"
                      className="w-32 px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50/40 font-mono font-bold text-right text-emerald-800"
                    />
                  </div>
                )}
                <div
                  className={`px-3.5 py-2.5 border-t-2 ${
                    calc.balanceStatus === 'give'
                      ? 'bg-emerald-50 border-emerald-300 text-[#16A34A]'
                      : calc.balanceStatus === 'get'
                        ? 'bg-rose-50 border-rose-300 text-[#DC2626]'
                        : 'bg-slate-100 border-slate-300 text-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-xs uppercase">Final Balance</span>
                    <span className="font-mono font-black text-base">
                      {formatSigned(calc.balance, currency)}
                    </span>
                  </div>
                  <div className="text-[11px] font-black mt-0.5">{calc.balanceLabel}</div>
                </div>
              </div>
            </div>
          </div>
          </>
          )}

          <BillAttachmentsField
            attachments={attachments}
            onChange={setAttachments}
            disabled={isSaving}
          />

          {!editingBill && paperMode !== 'random_entry' && (
            <AdvanceAdjustmentSection
              selectedPartyName={activeParty?.name}
              billAmount={Math.max(0, calc.subTotal)}
              value={advLedgerAdj}
              onChange={setAdvLedgerAdj}
              currency={currency}
              disabled={isSaving}
            />
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>
              {isSaving
                ? 'Saving...'
                : paperMode === 'random_entry' && editingBill
                  ? 'Save as Random Entry'
                  : editingBill
                    ? 'Update Local Bill'
                    : 'Save Local Bill'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
