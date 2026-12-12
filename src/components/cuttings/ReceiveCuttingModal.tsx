import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Plus,
  Scissors,
  Trash2,
  X
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { CustomerOrder } from '../../types/factory';
import { formatDate, getTodayKarachiDate } from '../../utils/factoryFormatters';
import { buildSameEntryMessage, useSubmitLock } from '../../utils/formHelpers';
import { DuplicateConfirmModal } from '../common/DuplicateConfirmModal';
import { getCutterAdvanceSummary } from '../../utils/advanceLedger';

interface ReceiveCuttingModalProps {
  isOpen: boolean;
  onClose: () => void;
  preselectedOrderId?: string | null;
}

const getOrderArticleBreakdown = (ord?: CustomerOrder): Array<{ article: string; size: string; orderQty: number }> => {
  if (!ord) return [];
  const rows: Array<{ article: string; size: string; orderQty: number }> = [];
  (ord.items || []).forEach(item => {
    const title = (item.title || item.gloveType || item.article || '').trim();
    const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
    if ((title.includes('Size Matrix') || title.includes('/ Matrix')) && origQty <= 0) return;
    if (!title) return;
    if (item.customSizes && item.customSizes.length > 0) {
      item.customSizes.forEach(cs => {
        rows.push({
          article: title,
          size: cs.size || 'Standard',
          orderQty: Number(cs.quantity) || 0
        });
      });
    } else if (origQty > 0) {
      rows.push({
        article: title,
        size: 'Standard',
        orderQty: origQty
      });
    }
  });
  if (rows.length === 0 && (ord.cuttingArticleSizes || []).length > 0) {
    (ord.cuttingArticleSizes || []).forEach(cs => {
      if ((cs.article || '').trim()) {
        rows.push({
          article: cs.article.trim(),
          size: cs.size || 'Standard',
          orderQty: Number((cs as any).orderedQty) || 0
        });
      }
    });
  }
  if (rows.length === 0 && (ord.article || '').trim()) {
    rows.push({
      article: ord.article!.trim(),
      size: 'Standard',
      orderQty: Number(ord.originalTotalPairs || ord.totalPairs || ord.totalQty || 0)
    });
  }
  return rows;
};

const getOrderRequiredArticles = (ord?: CustomerOrder): string[] => {
  if (!ord) return [];
  const seen = new Map<string, string>();
  const addArt = (val?: string) => {
    const cleaned = (val || '').trim();
    if (!cleaned || cleaned.includes('Size Matrix') || cleaned.includes('/ Matrix')) return;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) seen.set(key, cleaned);
  };
  (ord.items || []).forEach(item => {
    const origQty = Number(item.originalQty) || Number(item.totalPairs) || Number(item.qty) || 0;
    const title = (item.title || item.gloveType || item.article || '').trim();
    if ((title.includes('Size Matrix') || title.includes('/ Matrix')) && origQty <= 0) return;
    addArt(item.title);
    addArt(item.gloveType);
    addArt(item.article);
  });
  (ord.cuttingArticleSizes || []).forEach(cs => addArt(cs.article));
  addArt(ord.article);
  return [...seen.values()];
};

export const ReceiveCuttingModal: React.FC<ReceiveCuttingModalProps> = ({
  isOpen,
  onClose,
  preselectedOrderId
}) => {
  const {
    cutters,
    orders,
    articlesMaster,
    cuttingEntries = [],
    cuttingTransactions = [],
    extraCuttingTransfers = [],
    deletedProductsList = [],
    deletedCuttingIdsList = [],
    createArticleMaster,
    addCutter,
    saveCuttingTransaction,
    showToast,
    advanceParties = [],
    advanceEntries = []
  } = useFactory();

  const activeCutters = useMemo(
    () => Array.from(new Map(cutters.filter(Boolean).map(c => [c.id, c])).values()).filter(c => c.isActive !== false),
    [cutters]
  );

  const [selectedCutterId, setSelectedCutterId] = useState('');
  const [formDate, setFormDate] = useState(getTodayKarachiDate);
  const [formOrderId, setFormOrderId] = useState('');
  const [formArticle, setFormArticle] = useState('');
  const [articleSearch, setArticleSearch] = useState('');
  const [isArticlePickerOpen, setIsArticlePickerOpen] = useState(false);
  const [formBillNo, setFormBillNo] = useState('');
  const [formFactoryNotes, setFormFactoryNotes] = useState('');
  const [deductFromAdvance, setDeductFromAdvance] = useState(false);
  const [advanceDeductAmount, setAdvanceDeductAmount] = useState('');
  const [sizeRows, setSizeRows] = useState<Array<{ id: string; size: string; qty: string; average: string; rate: string }>>([
    { id: '1', size: '', qty: '', average: '', rate: '' }
  ]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { isLocked: isSaveLocked, runWithLock: runSaveWithLock } = useSubmitLock(2000);
  const [allowExtraCuttingForCompleted, setAllowExtraCuttingForCompleted] = useState(false);
  const [completedOrderAlert, setCompletedOrderAlert] = useState<{ order: CustomerOrder; triggeredOnSubmit?: boolean } | null>(null);
  const [confirmedWrongArticle, setConfirmedWrongArticle] = useState<{
    article: string;
    orderId: string;
    orderArticles: string[];
  } | null>(null);
  const [wrongArticleConfirm, setWrongArticleConfirm] = useState<{
    article: string;
    orderId: string;
    orderNo: string;
    requiredArticles: string[];
    qtyPreview: number;
    mode: 'select' | 'submit';
    forceExtraCutting?: boolean;
  } | null>(null);
  const [duplicateCuttingPrompt, setDuplicateCuttingPrompt] = useState<{
    message: string;
    onConfirmAdd: () => void;
  } | null>(null);

  const [isAddCutterOpen, setIsAddCutterOpen] = useState(false);
  const [newCutterName, setNewCutterName] = useState('');
  const [newCutterPhone, setNewCutterPhone] = useState('');
  const [newCutterRate, setNewCutterRate] = useState('');
  const [newCutterAddress, setNewCutterAddress] = useState('');
  const [newCutterError, setNewCutterError] = useState('');
  const [isSavingNewCutter, setIsSavingNewCutter] = useState(false);

  const articlePickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFormDate(getTodayKarachiDate());
    const defaultCutter = activeCutters[0];
    setSelectedCutterId(defaultCutter?.id || '');
    setFormOrderId(preselectedOrderId || '');
    const ord = preselectedOrderId ? orders.find(o => o.id === preselectedOrderId) : undefined;
    const reqArts = getOrderRequiredArticles(ord);
    setFormArticle('');
    setArticleSearch('');
    setFormBillNo('');
    setFormFactoryNotes(defaultCutter?.name ? `${defaultCutter.name} Unit` : '');
    setSizeRows([
      {
        id: '1',
        size: '',
        qty: '',
        average: '',
        rate: defaultCutter?.perPairRate ? String(defaultCutter.perPairRate) : ''
      }
    ]);
    setAllowExtraCuttingForCompleted(false);
    setCompletedOrderAlert(null);
    setConfirmedWrongArticle(null);
    setWrongArticleConfirm(null);
    setIsArticlePickerOpen(false);
    setIsAddCutterOpen(false);
    setNewCutterError('');
    void reqArts;
  }, [isOpen, preselectedOrderId]);

  useEffect(() => {
    if (!isArticlePickerOpen) return;
    const closeOnClick = (e: MouseEvent) => {
      if (e.target instanceof Node && !articlePickerRef.current?.contains(e.target)) {
        setIsArticlePickerOpen(false);
      }
    };
    document.addEventListener('mousedown', closeOnClick);
    return () => document.removeEventListener('mousedown', closeOnClick);
  }, [isArticlePickerOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isAddCutterOpen) setIsAddCutterOpen(false);
        else if (wrongArticleConfirm) setWrongArticleConfirm(null);
        else if (completedOrderAlert) setCompletedOrderAlert(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isAddCutterOpen, wrongArticleConfirm, completedOrderAlert, onClose]);

  const handleSaveInlineNewCutter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingNewCutter) return;
    const trimmedName = newCutterName.trim();
    if (!trimmedName) {
      setNewCutterError('Cutter Name is required');
      return;
    }
    const isDuplicate = cutters.some(
      c => (c.name || '').trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (isDuplicate) {
      setNewCutterError('This cutter already exists');
      showToast('This cutter already exists', 'error');
      return;
    }

    setNewCutterError('');
    setIsSavingNewCutter(true);
    try {
      const rateNum = Number(newCutterRate) || 0;
      const created = await addCutter({
        name: trimmedName,
        khataName: `${trimmedName} Ledger`,
        phone: newCutterPhone.trim(),
        address: newCutterAddress.trim(),
        perPairRate: rateNum,
        cutterType: 'cutting_man'
      });
      setSelectedCutterId(created.id);
      setFormFactoryNotes(`${created.name} Unit`);
      if (rateNum > 0) {
        setSizeRows(prev => prev.map(r => (r.rate ? r : { ...r, rate: String(rateNum) })));
      }
      setIsAddCutterOpen(false);
      setNewCutterName('');
      setNewCutterPhone('');
      setNewCutterRate('');
      setNewCutterAddress('');
    } catch (err: any) {
      setNewCutterError(err?.message || 'Could not save new cutter.');
      showToast(err?.message || 'Could not save new cutter.', 'error');
    } finally {
      setIsSavingNewCutter(false);
    }
  };

  const selectedCutter = useMemo(
    () => activeCutters.find(c => c.id === selectedCutterId) || cutters.find(c => c.id === selectedCutterId),
    [activeCutters, cutters, selectedCutterId]
  );

  const selectedOrder = useMemo(
    () => (formOrderId ? orders.find(o => o.id === formOrderId) : undefined),
    [orders, formOrderId]
  );

  const orderArticleBreakdown = useMemo(
    () => getOrderArticleBreakdown(selectedOrder),
    [selectedOrder]
  );

  const orderRequiredArticles = useMemo(
    () => getOrderRequiredArticles(selectedOrder),
    [selectedOrder]
  );

  const isOrderCompletedCheck = useMemo(() => {
    if (!selectedOrder) return false;
    const statusNorm = (selectedOrder.status || '').trim().toLowerCase();
    if (statusNorm === 'completed' || statusNorm === 'complete' || statusNorm === 'closed') return true;
    const totalOrderQty =
      orderArticleBreakdown.reduce((sum, b) => sum + b.orderQty, 0) ||
      Number(selectedOrder.originalTotalPairs || selectedOrder.totalPairs || selectedOrder.totalQty || 0);
    if (totalOrderQty <= 0) return false;

    const deletedIds = new Set([...deletedCuttingIdsList, ...cuttingEntries.filter(e => e.isDeleted).map(e => e.id)]);
    const receivedById = new Map<string, number>();
    const custNorm = (selectedOrder.customerName || '').trim().toLowerCase();
    cuttingEntries.forEach(entry => {
      if (entry.isDeleted || entry.isDirectStock || deletedIds.has(entry.id)) return;
      const entryCustNorm = (entry.customerName || '').trim().toLowerCase();
      const matches =
        entry.orderId === selectedOrder.id ||
        (!entry.orderId && Boolean(selectedOrder.orderNo && entry.orderNo === selectedOrder.orderNo && (!entryCustNorm || entryCustNorm === custNorm)));
      if (!matches || (entry.type !== 'RECEIVE' && entry.type !== 'RETURN')) return;
      const q = Math.abs(Number(entry.pairs ?? entry.totalQty ?? entry.quantity ?? 0));
      if (q > 0) receivedById.set(entry.id, entry.type === 'RETURN' ? -q : q);
    });
    cuttingTransactions.forEach(tx => {
      if (tx.isDeleted || tx.isDirectStock || deletedIds.has(tx.id) || receivedById.has(tx.id)) return;
      const txCustNorm = (tx.customerName || '').trim().toLowerCase();
      const matches =
        tx.orderId === selectedOrder.id ||
        (!tx.orderId && Boolean(selectedOrder.orderNo && tx.orderNo === selectedOrder.orderNo && (!txCustNorm || txCustNorm === custNorm)));
      if (!matches || tx.type !== 'RECEIVE') return;
      const q = Math.abs(Number(tx.totalQty ?? tx.qty ?? 0));
      if (q > 0) receivedById.set(tx.id, q);
    });
    let rawReceived = 0;
    receivedById.forEach(v => { rawReceived += v; });
    const transferredOut = extraCuttingTransfers
      .filter(t => t.sourceOrderId === selectedOrder.id || (!t.sourceOrderId && selectedOrder.orderNo && t.sourceOrderNo === selectedOrder.orderNo))
      .reduce((sum, t) => sum + (Number((t as any).qty ?? (t as any).transferQty) || 0), 0);
    const netReceived = Math.max(0, rawReceived - transferredOut);
    return netReceived >= totalOrderQty;
  }, [selectedOrder, orderArticleBreakdown, cuttingEntries, cuttingTransactions, extraCuttingTransfers, deletedCuttingIdsList]);

  const allArticleOptions = useMemo(() => {
    const deletedIds = new Set(deletedCuttingIdsList);
    const options = new Map<string, { id: string; articleName: string; articleCode?: string }>();
    const addName = (name?: string, id?: string, code?: string) => {
      const cleaned = (name || '').trim();
      if (!cleaned || cleaned.includes('Size Matrix') || cleaned.includes('/ Matrix')) return;
      const key = cleaned.toLowerCase();
      if (!options.has(key)) options.set(key, { id: id || key, articleName: cleaned, articleCode: code });
    };
    articlesMaster.forEach(a => addName(a.articleName, a.id, a.articleCode));
    orders.forEach(ord => {
      addName(ord.article);
      (ord.items || []).forEach(it => {
        addName(it.title);
        addName(it.gloveType);
        addName(it.article);
      });
    });
    cuttingEntries.forEach(e => {
      if (e.isDeleted || deletedIds.has(e.id)) return;
      addName(e.articleTitle);
      addName(e.article);
    });
    cuttingTransactions.forEach(t => {
      if (t.isDeleted || deletedIds.has(t.id)) return;
      addName(t.articleTitle);
      addName(t.article);
    });
    return [...options.values()].sort((a, b) => a.articleName.localeCompare(b.articleName));
  }, [articlesMaster, orders, cuttingEntries, cuttingTransactions, deletedCuttingIdsList]);

  const { orderArticleOptions, otherArticleOptions } = useMemo(() => {
    const query = articleSearch.trim().toLowerCase();
    const reqSet = new Set(orderRequiredArticles.map(a => a.trim().toLowerCase()));
    const inOrder: typeof allArticleOptions = [];
    const outside: typeof allArticleOptions = [];

    orderRequiredArticles.forEach(reqName => {
      if (!query || reqName.toLowerCase().includes(query)) {
        const master = allArticleOptions.find(a => a.articleName.trim().toLowerCase() === reqName.trim().toLowerCase());
        inOrder.push(master || { id: `req-${reqName}`, articleName: reqName });
      }
    });

    allArticleOptions.forEach(opt => {
      const key = opt.articleName.trim().toLowerCase();
      if (reqSet.has(key)) return;
      if (!query || key.includes(query) || (opt.articleCode || '').toLowerCase().includes(query)) {
        outside.push(opt);
      }
    });

    return { orderArticleOptions: inOrder, otherArticleOptions: outside };
  }, [allArticleOptions, orderRequiredArticles, articleSearch]);

  if (!isOpen) return null;

  const totalEnteredPairs = sizeRows.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);

  const handleOrderChange = (nextOrderId: string) => {
    setFormOrderId(nextOrderId);
    setFormArticle('');
    setArticleSearch('');
    setConfirmedWrongArticle(null);
    setWrongArticleConfirm(null);
    setAllowExtraCuttingForCompleted(false);
    setCompletedOrderAlert(null);
    setIsArticlePickerOpen(false);
  };

  const applySelectedArticle = (articleName: string) => {
    setFormArticle(articleName);
    setArticleSearch('');
    setIsArticlePickerOpen(false);
    const master = articlesMaster.find(a => a.articleName.trim().toLowerCase() === articleName.trim().toLowerCase());
    const matchedOrderRow = orderArticleBreakdown.find(b => b.article.trim().toLowerCase() === articleName.trim().toLowerCase());
    if (matchedOrderRow) {
      setSizeRows(prev => prev.map((r, i) => i === 0 ? { ...r, size: matchedOrderRow.size || r.size } : r));
    } else if (master?.sizes?.[0]) {
      setSizeRows(prev => prev.map((r, i) => i === 0 ? { ...r, size: master.sizes[0].sizeName } : r));
    }
  };

  const handleArticlePick = (articleName: string) => {
    if (selectedOrder && orderRequiredArticles.length > 0) {
      const isMatch = orderRequiredArticles.some(a => a.trim().toLowerCase() === articleName.trim().toLowerCase());
      const alreadyConfirmed =
        confirmedWrongArticle &&
        confirmedWrongArticle.orderId === selectedOrder.id &&
        confirmedWrongArticle.article.trim().toLowerCase() === articleName.trim().toLowerCase();

      if (!isMatch && !alreadyConfirmed) {
        setIsArticlePickerOpen(false);
        setWrongArticleConfirm({
          article: articleName,
          orderId: selectedOrder.id,
          orderNo: selectedOrder.orderNo,
          requiredArticles: orderRequiredArticles,
          qtyPreview: totalEnteredPairs,
          mode: 'select',
          forceExtraCutting: allowExtraCuttingForCompleted
        });
        return;
      }
    }
    applySelectedArticle(articleName);
  };

  const executeSave = async (options?: {
    bypassCompletedCheck?: boolean;
    bypassWrongArticleCheck?: boolean;
    bypassDuplicateCheck?: boolean;
  }) => {
    if (isSubmitting || isSaveLocked) return;
    if (!selectedCutter) {
      showToast('Please select a Cutting Master / Cutter first.', 'error');
      return;
    }
    if (!selectedOrder) {
      showToast('Please select a Customer Order.', 'error');
      return;
    }
    const finalArticle = (formArticle || articleSearch).trim();
    if (!finalArticle) {
      showToast('Please select or enter an Article.', 'error');
      return;
    }

    const rowsToSave = sizeRows
      .filter(r => (Number(r.qty) || 0) > 0)
      .map(r => ({
        size: r.size.trim() || 'Standard',
        qty: Number(r.qty) || 0,
        average: r.average.trim(),
        rate: Number(r.rate) > 0 ? Number(r.rate) : (selectedCutter.perPairRate || 0)
      }));

    if (rowsToSave.length === 0) {
      showToast('Please enter a valid pair quantity.', 'error');
      return;
    }

    const cutterAdv = getCutterAdvanceSummary(selectedCutter, advanceParties, advanceEntries);
    const parsedAdvDeduct = deductFromAdvance ? Math.max(0, Number(advanceDeductAmount) || 0) : 0;
    if (deductFromAdvance) {
      if (!cutterAdv.party || cutterAdv.balance <= 0) {
        showToast("This cutter's Advance Balance is Rs. 0 — cannot deduct.", 'error');
        return;
      }
      if (parsedAdvDeduct <= 0) {
        showToast('Please enter a deduct amount.', 'error');
        return;
      }
      if (parsedAdvDeduct > cutterAdv.balance + 0.01) {
        showToast(`Advance balance is Rs. ${cutterAdv.balance.toLocaleString()} — cannot deduct more than available balance.`, 'error');
        return;
      }
    }

    if (isOrderCompletedCheck && !allowExtraCuttingForCompleted && !options?.bypassCompletedCheck) {
      setCompletedOrderAlert({ order: selectedOrder, triggeredOnSubmit: true });
      return;
    }

    const isMismatch =
      orderRequiredArticles.length > 0 &&
      !orderRequiredArticles.some(a => a.trim().toLowerCase() === finalArticle.trim().toLowerCase());

    const alreadyConfirmed =
      Boolean(options?.bypassWrongArticleCheck) ||
      (confirmedWrongArticle &&
        confirmedWrongArticle.orderId === selectedOrder.id &&
        confirmedWrongArticle.article.trim().toLowerCase() === finalArticle.trim().toLowerCase());

    if (isMismatch && !alreadyConfirmed) {
      setWrongArticleConfirm({
        article: finalArticle,
        orderId: selectedOrder.id,
        orderNo: selectedOrder.orderNo,
        requiredArticles: orderRequiredArticles,
        qtyPreview: rowsToSave.reduce((s, r) => s + r.qty, 0),
        mode: 'submit',
        forceExtraCutting: Boolean(options?.bypassCompletedCheck || allowExtraCuttingForCompleted)
      });
      return;
    }

    if (!options?.bypassDuplicateCheck) {
      const targetDate = (formDate || '').slice(0, 10);
      const targetCutterId = selectedCutter.id;
      const targetArt = finalArticle.toLowerCase();
      const targetOrderNo = (selectedOrder.orderNo || '').trim().toLowerCase();
      const matchedDup = rowsToSave.find(r =>
        cuttingEntries.some(e =>
          !e.isDeleted &&
          e.type === 'RECEIVE' &&
          (e.date || '').slice(0, 10) === targetDate &&
          e.cutterId === targetCutterId &&
          (e.article || e.articleTitle || '').trim().toLowerCase() === targetArt &&
          (e.size || e.sizeName || 'Standard').trim().toLowerCase() === r.size.toLowerCase() &&
          Math.abs(Math.abs(Number(e.pairs ?? (e as any).totalQty ?? (e as any).qty ?? 0)) - r.qty) < 0.01 &&
          (e.orderId === selectedOrder.id || (targetOrderNo && (e.orderNo || '').trim().toLowerCase() === targetOrderNo))
        )
      );
      if (matchedDup) {
        setDuplicateCuttingPrompt({
          message: buildSameEntryMessage({
            date: formDate,
            actor: selectedCutter.name || selectedCutter.khataName,
            article: finalArticle,
            size: matchedDup.size,
            qty: matchedDup.qty
          }),
          onConfirmAdd: () => {
            setDuplicateCuttingPrompt(null);
            void executeSave({ ...options, bypassDuplicateCheck: true });
          }
        });
        return;
      }
    }


    await runSaveWithLock(async () => {
      setIsSubmitting(true);
    try {
      const normArt = finalArticle.toLowerCase();
      const isDeleted = (deletedProductsList || []).some(d => d.name === normArt);
      const existsInMaster = articlesMaster.some(a => a.articleName.trim().toLowerCase() === normArt);
      if (!existsInMaster && !isDeleted) {
        try {
          await createArticleMaster({
            articleName: finalArticle,
            sizes: rowsToSave.map(r => ({ sizeName: r.size, pairs: r.qty }))
          });
        } catch (err) {
          console.warn('Auto-save article master skipped:', err);
        }
      }

      const useExtra = Boolean(isOrderCompletedCheck && (allowExtraCuttingForCompleted || options?.bypassCompletedCheck));

      for (let rIdx = 0; rIdx < rowsToSave.length; rIdx++) {
        const r = rowsToSave[rIdx];
        const totalBalance = r.qty * r.rate;
        await saveCuttingTransaction({
          cutterId: selectedCutter.id,
          cutterName: (selectedCutter.name || selectedCutter.khataName || 'Cutting Master').trim(),
          cutterType: selectedCutter.cutterType || 'cutting_man',
          type: 'RECEIVE',
          date: formDate,
          qty: r.qty,
          totalQty: r.qty,
          rate: r.rate,
          article: finalArticle,
          articleTitle: finalArticle,
          orderId: selectedOrder.id,
          orderNo: selectedOrder.orderNo,
          customerName: selectedOrder.customerName,
          size: r.size,
          sizeName: r.size,
          average: r.average,
          totalBalance,
          customerOrder: `${selectedOrder.customerName} - ${selectedOrder.orderNo}`,
          billNo: formBillNo.trim(),
          factoryName: formFactoryNotes.trim(),
          addToStock: true,
          isExtraCutting: useExtra,
          extraCuttingQty: useExtra ? r.qty : 0,
          isDirectStock: false,
          isMismatch,
          mismatchConfirmed: isMismatch,
          orderArticlesAtTime: isMismatch ? orderRequiredArticles : [],
          mismatchNote: isMismatch
            ? `User confirmed adding mismatch cutting (${finalArticle}, ${r.qty} Pairs) to Order ${selectedOrder.orderNo}`
            : '',
          notes: formFactoryNotes.trim(),
          ...(rIdx === 0 && parsedAdvDeduct > 0 && cutterAdv.party
            ? { advanceDeductAmount: parsedAdvDeduct, advancePartyId: cutterAdv.party.id }
            : {})
        });
      }

      setDeductFromAdvance(false);
      setAdvanceDeductAmount('');
      showToast(
        isMismatch
          ? `Mismatch Cutting (${finalArticle}) added to Order ${selectedOrder.orderNo} & Stock.`
          : `Cutting Received saved to Order ${selectedOrder.orderNo} & Stock.`
      );
      onClose();
    } catch (err) {
      console.error('Receive cutting save error:', err);
      showToast(err instanceof Error ? err.message : 'Unable to save cutting entry.', 'error');
    } finally {
      setIsSubmitting(false);
    }
    });
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        onClick={e => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          onClick={e => e.stopPropagation()}
          className="bg-white rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden my-auto max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="px-5 py-4 bg-emerald-600 text-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <Scissors className="w-5 h-5" />
              <div>
                <h3 className="font-black text-base sm:text-lg">Receive Cutting</h3>
                <p className="text-xs text-emerald-100">Auto-updates Order Cutting Received, Cutter Ledger & Stock</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/20 text-white transition cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form
            onSubmit={e => {
              e.preventDefault();
              void executeSave();
            }}
            className="flex-1 flex flex-col min-h-0 overflow-hidden"
          >
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              {/* 1. Date & Cutter */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    <span>1. Date *</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={e => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    2. Cutting Master / Cutter *
                  </label>
                  <select
                    required
                    value={selectedCutterId}
                    onChange={e => {
                      const nextId = e.target.value;
                      if (nextId === '__ADD_NEW_CUTTER__') {
                        setNewCutterName('');
                        setNewCutterPhone('');
                        setNewCutterRate('');
                        setNewCutterAddress('');
                        setNewCutterError('');
                        setIsAddCutterOpen(true);
                        return;
                      }
                      setSelectedCutterId(nextId);
                      setDeductFromAdvance(false);
                      setAdvanceDeductAmount('');
                      const c = activeCutters.find(item => item.id === nextId);
                      if (c) {
                        setFormFactoryNotes(`${c.name} Unit`);
                        if (c.perPairRate) {
                          setSizeRows(prev => prev.map(r => r.rate ? r : { ...r, rate: String(c.perPairRate) }));
                        }
                      }
                    }}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white font-semibold"
                  >
                    <option value="__ADD_NEW_CUTTER__" className="font-bold text-emerald-700">
                      + Add New Cutter
                    </option>
                    <option value="">-- Select Cutter --</option>
                    {activeCutters.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.cutterType === 'cutting_maker' ? 'Cutting Maker' : 'Cutting Man'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 3. Customer Order */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  3. Select Customer Order (PO) *
                </label>
                <select
                  required
                  value={formOrderId}
                  onChange={e => handleOrderChange(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  <option value="">-- Select Customer Order --</option>
                  {orders.map(ord => (
                    <option key={ord.id} value={ord.id}>
                      {ord.customerName} - {ord.orderNo} ({formatDate(ord.orderDate)})
                    </option>
                  ))}
                </select>

                {/* GREEN AUTO-ANALYZED ORDER ARTICLES BOX */}
                {selectedOrder && orderArticleBreakdown.length > 0 && (
                  <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-950 space-y-1">
                    <p className="font-black text-emerald-900">Articles in this Order:</p>
                    <ul className="space-y-0.5 font-bold text-emerald-800">
                      {orderArticleBreakdown.map((b, idx) => (
                        <li key={`${b.article}-${b.size}-${idx}`}>
                          • {b.article} - Size {b.size} - Order {b.orderQty.toLocaleString()}
                        </li>
                      ))}
                    </ul>
                    <p className="text-[11px] font-semibold text-emerald-700 pt-0.5">
                      No other articles exist in this Order.
                    </p>
                  </div>
                )}

                {isOrderCompletedCheck && !allowExtraCuttingForCompleted && (
                  <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 flex items-center justify-between gap-2">
                    <span className="font-bold">This Order is completed. Press &quot;Add Anyway&quot; for extra cutting.</span>
                    <button
                      type="button"
                      onClick={() => setAllowExtraCuttingForCompleted(true)}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer whitespace-nowrap"
                    >
                      Add Anyway
                    </button>
                  </div>
                )}
              </div>

              {/* 4. Article Picker split into 2 sections */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  4. Article *
                </label>
                <div className="relative" ref={articlePickerRef}>
                  <div className="flex items-center gap-2">
                    <input
                      type="search"
                      role="combobox"
                      aria-expanded={isArticlePickerOpen}
                      placeholder="Select Article (Order articles shown first)"
                      value={articleSearch || formArticle}
                      onFocus={() => setIsArticlePickerOpen(true)}
                      onChange={e => {
                        const val = e.target.value;
                        setArticleSearch(val);
                        setFormArticle(val);
                        setConfirmedWrongArticle(null);
                        setIsArticlePickerOpen(true);
                      }}
                      className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-semibold"
                    />
                    {(formArticle || articleSearch) && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormArticle('');
                          setArticleSearch('');
                          setConfirmedWrongArticle(null);
                          setIsArticlePickerOpen(true);
                        }}
                        className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 cursor-pointer"
                        title="Clear article"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {isArticlePickerOpen && (
                    <div className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                      {selectedOrder && orderArticleOptions.length > 0 && (
                        <>
                          <div className="px-3 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-50 rounded-md mb-0.5">
                            Order Articles
                          </div>
                          {orderArticleOptions.map(article => (
                            <button
                              key={`order-art-${article.articleName}`}
                              type="button"
                              onClick={() => handleArticlePick(article.articleName)}
                              className="block w-full rounded-lg px-3 py-2 text-left text-xs font-bold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
                            >
                              ✓ {article.articleName} {article.articleCode ? `(${article.articleCode})` : ''}
                            </button>
                          ))}
                        </>
                      )}

                      {otherArticleOptions.length > 0 && (
                        <>
                          <div className="px-3 py-1 text-[10px] font-black uppercase tracking-wider text-amber-800 bg-amber-50 rounded-md mt-1 mb-0.5">
                            {selectedOrder ? 'Other Articles — Not Part of This Order' : 'All Articles'}
                          </div>
                          {otherArticleOptions.map(article => (
                            <button
                              key={`other-art-${article.id}-${article.articleName}`}
                              type="button"
                              onClick={() => handleArticlePick(article.articleName)}
                              className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-amber-50 hover:text-amber-900 cursor-pointer"
                            >
                              {article.articleName} {article.articleCode ? `(${article.articleCode})` : ''}
                            </button>
                          ))}
                        </>
                      )}

                      {orderArticleOptions.length === 0 && otherArticleOptions.length === 0 && (
                        <p className="px-3 py-2 text-xs text-slate-500">Type to enter a custom article.</p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* 5. Size Rows */}
              <div className="rounded-xl bg-[#f0f6ff] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                    5. Size / Qty / Rate
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSizeRows(prev => [
                        ...prev,
                        { id: `sz-${Math.random().toString(36).slice(2, 9)}`, size: '', qty: '', average: '', rate: selectedCutter?.perPairRate ? String(selectedCutter.perPairRate) : '' }
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Size</span>
                  </button>
                </div>

                {sizeRows.map((row, idx) => (
                  <div key={row.id} className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-white p-2.5 rounded-xl border border-slate-200">
                    <div>
                      <label className="block text-[10px] font-bold text-blue-700 mb-0.5">QTY (PAIRS) *</label>
                      <input
                        type="number"
                        min="1"
                        required
                        placeholder="Qty"
                        value={row.qty}
                        onFocus={e => e.target.select()}
                        onChange={e => setSizeRows(prev => prev.map((r, i) => i === idx ? { ...r, qty: e.target.value } : r))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-blue-700 mb-0.5">SIZE</label>
                      <input
                        type="text"
                        placeholder="e.g. 10, Standard"
                        value={row.size}
                        onChange={e => setSizeRows(prev => prev.map((r, i) => i === idx ? { ...r, size: e.target.value } : r))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-blue-700 mb-0.5">RATE</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="Rate"
                        value={row.rate}
                        onFocus={e => e.target.select()}
                        onChange={e => setSizeRows(prev => prev.map((r, i) => i === idx ? { ...r, rate: e.target.value } : r))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono"
                      />
                    </div>
                    <div className="flex items-end justify-between gap-2">
                      <div className="flex-1">
                        <label className="block text-[10px] font-bold text-blue-700 mb-0.5">AVG</label>
                        <input
                          type="text"
                          placeholder="Avg"
                          value={row.average}
                          onChange={e => setSizeRows(prev => prev.map((r, i) => i === idx ? { ...r, average: e.target.value } : r))}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                        />
                      </div>
                      {sizeRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setSizeRows(prev => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* 6. Bill No & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Bill No</label>
                  <input
                    type="text"
                    placeholder="Bill No"
                    value={formBillNo}
                    onChange={e => setFormBillNo(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Factory / Notes</label>
                  <input
                    type="text"
                    placeholder="Notes"
                    value={formFactoryNotes}
                    onChange={e => setFormFactoryNotes(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                  />
                </div>
              </div>

              {/* Advance Ledger Deduction (Strictly for selected Cutter) */}
              {selectedCutter && (() => {
                const cutterAdv = getCutterAdvanceSummary(selectedCutter, advanceParties, advanceEntries);
                const maxDeduct = Math.max(0, cutterAdv.balance);
                return (
                  <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-black text-orange-950">
                        Advance Balance: <span className={`font-mono ${maxDeduct > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>Rs. {maxDeduct.toLocaleString()}</span>
                      </span>
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={deductFromAdvance}
                          disabled={maxDeduct <= 0}
                          onChange={e => {
                            const checked = e.target.checked;
                            setDeductFromAdvance(checked);
                            if (checked && !advanceDeductAmount && maxDeduct > 0) {
                              const lotTotalPreview = sizeRows.reduce(
                                (sum, r) => sum + ((Number(r.qty) || 0) * (Number(r.rate) || (selectedCutter.perPairRate || 0))),
                                0
                              );
                              const suggested = lotTotalPreview > 0 ? Math.min(maxDeduct, lotTotalPreview) : maxDeduct;
                              setAdvanceDeductAmount(String(suggested));
                            }
                            if (!checked) setAdvanceDeductAmount('');
                          }}
                          className="h-4 w-4 rounded border-orange-400 text-orange-600 focus:ring-orange-500 cursor-pointer disabled:opacity-50"
                        />
                        <span>Deduct from Advance</span>
                      </label>
                    </div>
                    {deductFromAdvance && (
                      <div>
                        <label className="block text-[11px] font-bold text-orange-900 mb-1">
                          Deduct Amount (Max Rs. {maxDeduct.toLocaleString()})
                        </label>
                        <input
                          type="number"
                          min="0"
                          max={maxDeduct}
                          step="any"
                          placeholder="Enter deduct amount"
                          value={advanceDeductAmount}
                          onFocus={e => e.target.select()}
                          onChange={e => setAdvanceDeductAmount(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-orange-300 bg-white font-mono font-bold text-rose-700"
                        />
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex items-center gap-2 p-2.5 bg-emerald-50 rounded-xl text-xs border border-emerald-200 text-emerald-800 font-bold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Auto updates Cutting Received, Cutter Ledger & Stock Management.</span>
              </div>
            </div>

            <div className="shrink-0 p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 border border-slate-300 cursor-pointer flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
              <button
                type="submit"
                disabled={isSubmitting || isSaveLocked}
                className="px-5 py-2 rounded-xl text-xs sm:text-sm font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
              >
                <Check className="w-4 h-4" />
                <span>{isSubmitting || isSaveLocked ? 'Saving...' : 'Save Cutting Receive'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Completed Order Alert */}
      {completedOrderAlert && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Order Already Completed</h3>
                <p className="text-xs font-semibold text-slate-500">
                  {completedOrderAlert.order.orderNo} · {completedOrderAlert.order.customerName}
                </p>
              </div>
            </div>
            <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-900">
              This Order is already completed. Adding cutting will mark it as Extra Cutting.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCompletedOrderAlert(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                NO - Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setAllowExtraCuttingForCompleted(true);
                  setCompletedOrderAlert(null);
                  void executeSave({ bypassCompletedCheck: true });
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-xs font-black text-white cursor-pointer"
              >
                Add Anyway (Extra)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Wrong Article Confirmation Popup */}
      {wrongArticleConfirm && (
        <div className="fixed inset-0 z-[125] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-orange-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">
                  This Article Is Not Part of This Order!
                </h3>
                <p className="text-xs font-semibold text-slate-500">
                  Order #{wrongArticleConfirm.orderNo}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-orange-200 bg-orange-50 p-3.5 text-sm font-bold text-orange-950 leading-relaxed">
              This Order only requires {wrongArticleConfirm.requiredArticles.join(', ')}. You are adding {wrongArticleConfirm.article}, which is not part of this Order. Do you still want to add it?
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700">
              Order Articles: <span className="text-emerald-700">{wrongArticleConfirm.requiredArticles.join(', ')}</span> | You Are Adding:{' '}
              <span className="text-orange-700">
                {wrongArticleConfirm.article}{wrongArticleConfirm.qtyPreview > 0 ? ` - ${wrongArticleConfirm.qtyPreview} Pairs` : ''}
              </span>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setWrongArticleConfirm(null);
                  setFormArticle('');
                  setArticleSearch('');
                  setConfirmedWrongArticle(null);
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-100 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                NO - Do Not Add
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = wrongArticleConfirm;
                  setWrongArticleConfirm(null);
                  setConfirmedWrongArticle({
                    article: pending.article,
                    orderId: pending.orderId,
                    orderArticles: pending.requiredArticles
                  });
                  applySelectedArticle(pending.article);
                  if (pending.mode === 'submit') {
                    void executeSave({
                      bypassCompletedCheck: Boolean(pending.forceExtraCutting),
                      bypassWrongArticleCheck: true
                    });
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-orange-600 text-xs font-black text-white hover:bg-orange-700 shadow-sm cursor-pointer"
              >
                YES / OK - Add Anyway
              </button>
            </div>
          </div>
        </div>
      )}
      <DuplicateConfirmModal
        isOpen={Boolean(duplicateCuttingPrompt)}
        title="Duplicate Entry Warning"
        message={duplicateCuttingPrompt?.message || ''}
        confirmLabel="Yes, Add Again"
        cancelLabel="No, Cancel"
        isBusy={isSubmitting || isSaveLocked}
        onCancelNo={() => setDuplicateCuttingPrompt(null)}
        onConfirmYes={() => duplicateCuttingPrompt?.onConfirmAdd()}
      />

      {/* Inline Add New Cutter Popup */}
      {isAddCutterOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingNewCutter) setIsAddCutterOpen(false);
          }}
          className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={handleSaveInlineNewCutter}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="px-5 py-3.5 bg-emerald-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4" />
                <h3 className="font-black text-sm sm:text-base">Add New Cutter</h3>
              </div>
              <button
                type="button"
                disabled={isSavingNewCutter}
                onClick={() => setIsAddCutterOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              {newCutterError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-black text-rose-700">
                  {newCutterError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Cutter Name *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newCutterName}
                  onChange={e => {
                    setNewCutterName(e.target.value);
                    if (newCutterError) setNewCutterError('');
                  }}
                  placeholder="Enter cutter full name"
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={newCutterPhone}
                    onChange={e => setNewCutterPhone(e.target.value)}
                    placeholder="03XX-XXXXXXX"
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Rate / Per Pair Rate
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={newCutterRate}
                    onChange={e => setNewCutterRate(e.target.value)}
                    placeholder="e.g. 25"
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-emerald-600 focus:outline-none font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Address <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  type="text"
                  value={newCutterAddress}
                  onChange={e => setNewCutterAddress(e.target.value)}
                  placeholder="Enter address or unit location"
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSavingNewCutter}
                onClick={() => setIsAddCutterOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingNewCutter}
                className="px-5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSavingNewCutter ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
