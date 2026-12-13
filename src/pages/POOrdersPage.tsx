import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightCircle,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit2,
  ExternalLink,
  FileImage,
  FileText,
  Layers,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
  Eye,
  AlertCircle
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { POStatus, PurchaseOrder, PurchaseOrderSizeRow } from '../types/factory';
import { formatCurrency, formatDate, getTodayKarachiDate, isOrderClosedStatus, toPlainDateYMD } from '../utils/factoryFormatters';
import { useSubmitLock } from '../utils/formHelpers';
import { AdminDeleteCodeModal } from '../components/common/AdminDeleteCodeModal';
import { SearchablePartyDropdown } from '../components/common/SearchablePartyDropdown';
import { normalizePartyName } from '../utils/partySimilarity';
import { openPdfUrlInViewer } from '../utils/pdfViewerBus';
import { DragScrollDiv } from '../hooks/useDragToScroll';

const PO_FORM_STATUS_OPTIONS: POStatus[] = [
  'Pending',
  'Approved',
  'In Progress',
  'Completed',
  'Cancelled'
];

const getNextAutoPONumber = (existingPOs: PurchaseOrder[]): string => {
  let maxNum = 0;
  existingPOs.forEach(po => {
    const match = String(po.poNo || '').match(/po[-\s]*(\d+)/i) || String(po.poNo || '').match(/(\d+)$/);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  });
  const nextNum = Math.max(existingPOs.length, maxNum) + 1;
  return `PO-${String(nextNum).padStart(3, '0')}`;
};

const createEmptySizeRow = (): PurchaseOrderSizeRow => ({
  id: `posz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  size: '',
  quantity: 0,
  rate: 0,
  amount: 0
});

const compressImageFileToDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxDim = 1400;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.76);
        resolve(compressed);
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });

const getStatusBadgeClasses = (status: POStatus): string => {
  switch (status) {
    case 'Completed':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    case 'Converted to Order':
      return 'bg-blue-100 text-blue-800 border-blue-300';
    case 'Approved':
      return 'bg-indigo-100 text-indigo-800 border-indigo-300';
    case 'In Progress':
      return 'bg-amber-100 text-amber-800 border-amber-300';
    case 'Cancelled':
      return 'bg-rose-100 text-rose-800 border-rose-300';
    case 'Pending':
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300';
  }
};

export const POOrdersPage: React.FC = () => {
  const {
    purchaseOrders,
    orders,
    parties,
    cuttingEntries,
    cuttingTransactions,
    deliveryHistory,
    articlesMaster,
    getCompanyStats,
    getDistinctArticles,
    createPurchaseOrder,
    updatePurchaseOrder,
    deletePurchaseOrder,
    convertPOToCustomerOrder,
    setActiveModule,
    setSelectedOrderId,
    canDeleteRecords,
    showToast
  } = useFactory();

  const today = getTodayKarachiDate();
  const formRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { isLocked: isSubmitting, runWithLock } = useSubmitLock();

  const [isCreateFormOpen, setIsCreateFormOpen] = useState(false);
  const [editingPoId, setEditingPoId] = useState<string | null>(null);
  const [poScope, setPoScope] = useState<'export' | 'local'>('export');
  const [poNo, setPoNo] = useState<string>(() => getNextAutoPONumber(purchaseOrders));
  const [poNoEditedManually, setPoNoEditedManually] = useState(false);
  const [companyName, setCompanyName] = useState<string>('');
  const [customerId, setCustomerId] = useState<string>('');
  const [poDate, setPoDate] = useState<string>(today);
  const [deliveryDate, setDeliveryDate] = useState<string>('');
  const [article, setArticle] = useState<string>('');
  const [sizes, setSizes] = useState<PurchaseOrderSizeRow[]>([createEmptySizeRow()]);
  const [status, setStatus] = useState<POStatus>('Pending');
  const [remarks, setRemarks] = useState<string>('');
  const [attachmentUrl, setAttachmentUrl] = useState<string | undefined>(undefined);
  const [attachmentName, setAttachmentName] = useState<string | undefined>(undefined);
  const [attachmentType, setAttachmentType] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string>('');
  const [isUploadingFile, setIsUploadingFile] = useState(false);

  // History Filters & Modals
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | POStatus>('ALL');
  const [scopeFilter, setScopeFilter] = useState<'ALL' | 'export' | 'local'>('ALL');
  const [viewingPo, setViewingPo] = useState<PurchaseOrder | null>(null);
  const [poPendingDelete, setPoPendingDelete] = useState<PurchaseOrder | null>(null);
  const [convertingPoId, setConvertingPoId] = useState<string | null>(null);

  const isPoModalOpen = isCreateFormOpen || Boolean(editingPoId);

  useEffect(() => {
    if (!editingPoId && !poNoEditedManually) {
      setPoNo(getNextAutoPONumber(purchaseOrders));
    }
  }, [purchaseOrders, editingPoId, poNoEditedManually]);

  useEffect(() => {
    if (!isPoModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        resetForm();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isPoModalOpen, isSubmitting]);

  const companyOptions = useMemo(() => {
    const names = new Set<string>();
    getCompanyStats().forEach(c => {
      if (c.name && c.name.trim()) names.add(c.name.trim());
    });
    if (companyName && companyName.trim()) {
      names.add(companyName.trim());
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [getCompanyStats, companyName]);

  const articleSuggestions = useMemo(() => {
    const set = new Set<string>();
    (articlesMaster || []).forEach(a => {
      if (a.articleName?.trim()) set.add(a.articleName.trim());
    });
    getDistinctArticles().forEach(a => {
      if (a.articleName?.trim()) set.add(a.articleName.trim());
    });
    orders.forEach(o => {
      (o.items || []).forEach(itm => {
        const nm = (itm.title || itm.gloveType || itm.article || '').trim();
        if (nm) set.add(nm);
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [articlesMaster, getDistinctArticles, orders]);

  // Live effective status (ensuring Completed order ALWAYS displays PO as Completed immediately)
  const effectivePOStatusMap = useMemo(() => {
    const map = new Map<string, POStatus>();
    purchaseOrders.forEach(po => {
      if (po.status === 'Cancelled' || po.status === 'Completed') {
        map.set(po.id, po.status);
        return;
      }
      if (po.convertedOrderId) {
        const linkedOrd = orders.find(o => o.id === po.convertedOrderId);
        if (linkedOrd) {
          if (linkedOrd.status === 'Completed' || isOrderClosedStatus(linkedOrd.status)) {
            map.set(po.id, 'Completed');
            return;
          }
          const totalOrig = Number(linkedOrd.originalTotalPairs || linkedOrd.totalPairs || linkedOrd.totalQty || 0);
          if (totalOrig > 0) {
            const ordCustNorm = (linkedOrd.customerName || '').trim().toLowerCase();
            const entries = cuttingEntries.filter(e => !e.isDeleted && e.orderId === linkedOrd.id);
            let cutNet = 0;
            if (entries.length > 0) {
              const seenC = new Set<string>();
              entries.forEach(e => {
                if (seenC.has(e.id)) return;
                seenC.add(e.id);
                const q = Math.abs(Number(e.pairs ?? (e as any).totalQty ?? 0));
                cutNet += e.type === 'RETURN' ? -q : q;
              });
            } else {
              cuttingTransactions
                .filter(t => !t.isDeleted && t.orderId === linkedOrd.id)
                .forEach(t => {
                  const q = Math.abs(Number(t.totalQty ?? t.qty ?? 0));
                  cutNet += t.type === 'RETURN' ? -q : q;
                });
            }
            let delNet = 0;
            const seenD = new Set<string>();
            deliveryHistory.forEach(d => {
              if (d.article && d.article.includes(',')) return;
              const dCust = (d.customerName || d.partyName || '').trim().toLowerCase();
              const match =
                d.orderId === linkedOrd.id ||
                d.customerOrderId === linkedOrd.id ||
                (!d.orderId && !d.customerOrderId && Boolean(linkedOrd.orderNo && d.orderNo === linkedOrd.orderNo) && (!dCust || !ordCustNorm || dCust === ordCustNorm));
              if (!match) return;
              if (ordCustNorm && dCust && ordCustNorm !== dCust) return;
              const q = Math.abs(Number(d.quantity) || 0);
              const sig = `${d.gatePassNo || d.billNo || d.id}_${d.article || ''}_${d.size || ''}_${q}_${d.date || d.deliveryDate || ''}`;
              if (seenD.has(d.id) || seenD.has(sig)) return;
              seenD.add(d.id);
              seenD.add(sig);
              delNet += q;
            });
            if (cutNet >= totalOrig && delNet >= totalOrig) {
              map.set(po.id, 'Completed');
              return;
            }
          }
          map.set(po.id, 'Converted to Order');
          return;
        }
      }
      map.set(po.id, po.status);
    });
    return map;
  }, [purchaseOrders, orders, cuttingEntries, cuttingTransactions, deliveryHistory]);

  const formTotals = useMemo(() => {
    const totalPairs = sizes.reduce((acc, r) => acc + Math.max(0, Number(r.quantity) || 0), 0);
    const totalAmount = sizes.reduce(
      (acc, r) => acc + Math.max(0, Number(r.quantity) || 0) * Math.max(0, Number(r.rate) || 0),
      0
    );
    return {
      totalPairs,
      totalAmount: Number(totalAmount.toFixed(2))
    };
  }, [sizes]);

  const getPoLedgerScope = (po: PurchaseOrder): 'export' | 'local' => {
    if (po.ledgerScope === 'local' || po.ledgerScope === 'export') return po.ledgerScope;
    const matchedParty =
      (po.customerId ? parties.find(p => p.id === po.customerId) : undefined) ||
      parties.find(p => normalizePartyName(p.name) === normalizePartyName(po.companyName));
    return matchedParty?.ledgerScope === 'local' ? 'local' : 'export';
  };

  const resetForm = (nextList?: PurchaseOrder[], keepOpen = false) => {
    setEditingPoId(null);
    setPoScope(scopeFilter === 'local' ? 'local' : 'export');
    setPoNo(getNextAutoPONumber(nextList || purchaseOrders));
    setPoNoEditedManually(false);
    setCompanyName('');
    setCustomerId('');
    setPoDate(getTodayKarachiDate());
    setDeliveryDate('');
    setArticle('');
    setSizes([createEmptySizeRow()]);
    setStatus('Pending');
    setRemarks('');
    setAttachmentUrl(undefined);
    setAttachmentName(undefined);
    setAttachmentType(undefined);
    setFormError('');
    if (!keepOpen) {
      setIsCreateFormOpen(false);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleEditPO = (po: PurchaseOrder) => {
    setEditingPoId(po.id);
    setIsCreateFormOpen(true);
    setPoScope(getPoLedgerScope(po));
    setPoNo(po.poNo);
    setPoNoEditedManually(true);
    setCompanyName(po.companyName);
    setCustomerId(po.customerId || '');
    setPoDate(toPlainDateYMD(po.poDate) || getTodayKarachiDate());
    setDeliveryDate(toPlainDateYMD(po.deliveryDate));
    setArticle(po.article || '');
    setSizes(
      po.sizes && po.sizes.length > 0
        ? po.sizes.map(s => ({ ...s }))
        : [createEmptySizeRow()]
    );
    setStatus(po.status || 'Pending');
    setRemarks(po.remarks || '');
    setAttachmentUrl(po.attachmentUrl);
    setAttachmentName(po.attachmentName);
    setAttachmentType(po.attachmentType);
    setFormError('');
  };

  const handleSizeRowChange = (
    idx: number,
    field: 'size' | 'quantity' | 'rate',
    rawVal: string
  ) => {
    setFormError('');
    setSizes(prev =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (field === 'size') {
          return { ...row, size: rawVal };
        }
        const num = Math.max(0, Number(rawVal) || 0);
        const nextQty = field === 'quantity' ? num : row.quantity;
        const nextRate = field === 'rate' ? num : row.rate;
        return {
          ...row,
          quantity: nextQty,
          rate: nextRate,
          amount: Number((nextQty * nextRate).toFixed(2))
        };
      })
    );
  };

  const handleAddSizeRow = () => {
    setSizes(prev => [...prev, createEmptySizeRow()]);
  };

  const handleRemoveSizeRow = (idx: number) => {
    if (sizes.length <= 1) return;
    setSizes(prev => prev.filter((_, i) => i !== idx));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    setIsUploadingFile(true);
    try {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const isImage = file.type.startsWith('image/');
      if (!isPdf && !isImage) {
        setFormError('Please upload an Image (JPG/PNG) or PDF file.');
        return;
      }

      let dataUrl = '';
      if (isImage) {
        dataUrl = await compressImageFileToDataUrl(file);
      } else {
        if (file.size > 650 * 1024) {
          setFormError('PDF size must be 650 KB or smaller so it saves reliably.');
          return;
        }
        dataUrl = await readFileAsDataUrl(file);
      }

      if (dataUrl.length > 900 * 1024) {
        setFormError('Attachment is too large. Please upload a smaller image or PDF.');
        return;
      }

      setAttachmentUrl(dataUrl);
      setAttachmentName(file.name);
      setAttachmentType(isPdf ? 'application/pdf' : 'image/jpeg');
    } catch (err: any) {
      setFormError(err?.message || 'Failed to load attachment.');
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleSavePO = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanPoNo = poNo.trim();
    const cleanCompany = companyName.trim();
    const cleanArticle = article.trim();

    if (!cleanPoNo) {
      setFormError('PO Number is required.');
      return;
    }
    if (!cleanCompany) {
      setFormError('Please select a Customer.');
      return;
    }
    if (!poDate) {
      setFormError('PO Date is required.');
      return;
    }
    if (!deliveryDate) {
      setFormError('Delivery Date is required.');
      return;
    }
    if (!cleanArticle) {
      setFormError('Article is required.');
      return;
    }

    const validRows = sizes.filter(
      r => r.size.trim().length > 0 || Number(r.quantity) > 0 || Number(r.rate) > 0
    );
    if (validRows.length === 0) {
      setFormError('Please enter at least one Size, Pairs, and Rate.');
      return;
    }

    for (let i = 0; i < validRows.length; i++) {
      const r = validRows[i];
      if (!r.size.trim()) {
        setFormError(`Row ${i + 1}: Size is required.`);
        return;
      }
      if (!(Number(r.quantity) > 0)) {
        setFormError(`Row ${i + 1} (Size ${r.size}): Pairs must be greater than 0.`);
        return;
      }
      if (!(Number(r.rate) > 0)) {
        setFormError(`Row ${i + 1} (Size ${r.size}): Rate is mandatory and must be greater than 0.`);
        return;
      }
    }

    const duplicatePo = purchaseOrders.find(
      p => p.id !== editingPoId && p.poNo.trim().toLowerCase() === cleanPoNo.toLowerCase()
    );
    if (duplicatePo) {
      setFormError(`PO Number "${cleanPoNo}" already exists.`);
      return;
    }

    await runWithLock(async () => {
      try {
        if (editingPoId) {
          await updatePurchaseOrder(editingPoId, {
            poNo: cleanPoNo,
            companyName: cleanCompany,
            customerId: customerId || undefined,
            ledgerScope: poScope,
            poDate,
            deliveryDate,
            article: cleanArticle,
            sizes: validRows,
            status,
            remarks,
            attachmentUrl,
            attachmentName,
            attachmentType
          });
          resetForm();
        } else {
          const created = await createPurchaseOrder({
            poNo: cleanPoNo,
            companyName: cleanCompany,
            customerId: customerId || undefined,
            ledgerScope: poScope,
            poDate,
            deliveryDate,
            article: cleanArticle,
            sizes: validRows,
            status,
            remarks,
            attachmentUrl,
            attachmentName,
            attachmentType
          });
          resetForm([created, ...purchaseOrders]);
        }
      } catch (err: any) {
        setFormError(err?.message || 'Failed to save PO Order.');
        showToast(err?.message || 'Failed to save PO Order.', 'error');
      }
    });
  };

  const handleConvertToCustomerOrder = async (po: PurchaseOrder) => {
    if (convertingPoId) return;
    setConvertingPoId(po.id);
    try {
      const createdOrder = await convertPOToCustomerOrder(po.id);
      if (viewingPo?.id === po.id) {
        setViewingPo(prev =>
          prev
            ? {
                ...prev,
                status: 'Converted to Order',
                convertedOrderId: createdOrder.id,
                convertedOrderNo: createdOrder.orderNo
              }
            : null
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to convert PO to Customer Order.', 'error');
    } finally {
      setConvertingPoId(null);
    }
  };

  const handleOpenLinkedOrder = (orderId?: string) => {
    if (!orderId) return;
    const exists = orders.find(o => o.id === orderId);
    if (!exists) {
      showToast('Linked Customer Order was deleted.', 'error');
      return;
    }
    setSelectedOrderId(orderId);
    setActiveModule('order_detail');
  };

  const filteredPOs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return purchaseOrders.filter(po => {
      if (scopeFilter !== 'ALL' && getPoLedgerScope(po) !== scopeFilter) return false;
      const effStatus = effectivePOStatusMap.get(po.id) || po.status;
      if (statusFilter !== 'ALL' && effStatus !== statusFilter) return false;
      if (!q) return true;
      const hay = `${po.poNo} ${po.companyName} ${po.article} ${po.convertedOrderNo || ''} ${po.remarks || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [purchaseOrders, effectivePOStatusMap, statusFilter, scopeFilter, searchTerm, parties]);

  const summaryStats = useMemo(() => {
    let totalPOs = purchaseOrders.length;
    let pendingOrActive = 0;
    let convertedCount = 0;
    let completedCount = 0;
    let totalPairs = 0;
    let totalAmount = 0;
    purchaseOrders.forEach(po => {
      const st = effectivePOStatusMap.get(po.id) || po.status;
      if (st === 'Completed') completedCount += 1;
      else if (st === 'Converted to Order') convertedCount += 1;
      else if (st !== 'Cancelled') pendingOrActive += 1;
      if (st !== 'Cancelled') {
        totalPairs += Number(po.totalPairs) || 0;
        totalAmount += Number(po.totalAmount) || 0;
      }
    });
    return { totalPOs, pendingOrActive, convertedCount, completedCount, totalPairs, totalAmount };
  }, [purchaseOrders, effectivePOStatusMap]);

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveModule('orders')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Customer Orders</span>
            </button>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                <ClipboardList className="w-6 h-6 text-indigo-600 shrink-0" />
                <span>PO Orders - All PO Orders</span>
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Record customer purchase orders with size-wise rates & convert directly into Customer Orders
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 text-xs">
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Total POs</span>
              <span className="font-black text-slate-900 font-mono">{summaryStats.totalPOs}</span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-blue-50 border border-blue-200">
              <span className="text-[10px] font-bold uppercase text-blue-600 block">Converted / Active</span>
              <span className="font-black text-blue-900 font-mono">
                {summaryStats.convertedCount + summaryStats.pendingOrActive}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200">
              <span className="text-[10px] font-bold uppercase text-emerald-700 block">Completed</span>
              <span className="font-black text-emerald-900 font-mono">{summaryStats.completedCount}</span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-200">
              <span className="text-[10px] font-bold uppercase text-indigo-700 block">PO Value</span>
              <span className="font-black text-indigo-900 font-mono">
                {formatCurrency(summaryStats.totalAmount)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Always-visible Create New PO action button */}
      <div className="flex items-center justify-start">
        <button
          type="button"
          onClick={() => {
            resetForm(undefined, true);
            setIsCreateFormOpen(true);
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-black bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-500/25 transition active:scale-95 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>+ Create New PO</span>
        </button>
      </div>

      {/* PART A: Create / Edit PO Centered Modal Popup */}
      {isPoModalOpen && (
      <div
        onClick={e => {
          if (e.target === e.currentTarget && !isSubmitting) resetForm();
        }}
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
      >
        <div
          ref={formRef}
          onClick={e => e.stopPropagation()}
          className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl overflow-hidden my-auto max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black text-sm">
                {editingPoId ? <Edit2 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-black text-slate-900">
                  {editingPoId ? `Edit PO Order (${poNo})` : 'Create New PO'}
                </h2>
                <p className="text-[11px] text-slate-500">
                  Rate is mandatory for every size. Converting copies Article, Sizes, Pairs, Rate & Delivery Date.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => resetForm()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer disabled:opacity-50"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel / Close</span>
            </button>
          </div>

          <form onSubmit={handleSavePO} className="p-4 sm:p-6 space-y-5 overflow-y-auto flex-1">
          {formError && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Top Fields Grid */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
              PO Ledger Scope &amp; Party Details
            </span>
            <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  if (poScope !== 'export') {
                    setPoScope('export');
                    setCompanyName('');
                    setCustomerId('');
                  }
                }}
                className={`px-3 py-1 rounded-lg text-xs font-black transition cursor-pointer ${
                  poScope === 'export' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-white'
                }`}
              >
                Export Customer
              </button>
              <button
                type="button"
                onClick={() => {
                  if (poScope !== 'local') {
                    setPoScope('local');
                    setCompanyName('');
                    setCustomerId('');
                  }
                }}
                className={`px-3 py-1 rounded-lg text-xs font-black transition cursor-pointer ${
                  poScope === 'local' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:bg-white'
                }`}
              >
                Local Customer
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                PO Number <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={poNo}
                onChange={e => {
                  setPoNo(e.target.value);
                  setPoNoEditedManually(true);
                  if (formError) setFormError('');
                }}
                placeholder="PO-001"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 bg-white"
              />
            </div>

            <div>
              <SearchablePartyDropdown
                label="Select Customer"
                required
                ledgerFilter={poScope}
                defaultCreateScope={poScope}
                lockCreateScope={true}
                value={companyName}
                placeholder={poScope === 'export' ? 'Search Export Customer A–Z...' : 'Search Local Customer A–Z...'}
                onChangeName={val => {
                  setCompanyName(val);
                  setCustomerId('');
                  if (formError) setFormError('');
                }}
                onClearSelection={() => {
                  setCompanyName('');
                  setCustomerId('');
                }}
                onSelectParty={res => {
                  setCompanyName(res.name);
                  setCustomerId(res.partyId || '');
                  if (formError) setFormError('');
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Article <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                list="po-article-suggestions"
                value={article}
                onChange={e => {
                  setArticle(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="e.g. AB 1282, AB 1202"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 bg-white"
              />
              <datalist id="po-article-suggestions">
                {articleSuggestions.map(art => (
                  <option key={art} value={art} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                PO Date <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required
                value={poDate}
                onChange={e => setPoDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Delivery Date (Last Date) <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required
                value={deliveryDate}
                onChange={e => setDeliveryDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                PO Status
              </label>
              <select
                value={status}
                onChange={e => setStatus(e.target.value as POStatus)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 bg-white"
              >
                {editingPoId && status === 'Converted to Order' && (
                  <option value="Converted to Order">Converted to Order</option>
                )}
                {PO_FORM_STATUS_OPTIONS.map(st => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Size Wise Quantity Table */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50/40">
            <div className="px-4 py-3 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-600" />
                <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                  Size Wise Quantity & Rate Table *
                </span>
              </div>
              <button
                type="button"
                onClick={handleAddSizeRow}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Add Size</span>
              </button>
            </div>

            <DragScrollDiv className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-500 bg-white">
                    <th className="py-2.5 px-3">Size *</th>
                    <th className="py-2.5 px-3">Pairs *</th>
                    <th className="py-2.5 px-3">Rate (Mandatory) *</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3 text-center w-16">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {sizes.map((row, idx) => {
                    const lineAmount = Math.max(0, Number(row.quantity) || 0) * Math.max(0, Number(row.rate) || 0);
                    return (
                      <tr key={row.id || idx}>
                        <td className="p-2.5">
                          <input
                            type="text"
                            required
                            value={row.size}
                            onChange={e => handleSizeRowChange(idx, 'size', e.target.value)}
                            placeholder="e.g. 10, L, XL"
                            className="w-full min-w-[90px] px-3 py-2 rounded-lg border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                          />
                        </td>
                        <td className="p-2.5">
                          <input
                            type="number"
                            min={1}
                            required
                            value={row.quantity || ''}
                            onChange={e => handleSizeRowChange(idx, 'quantity', e.target.value)}
                            placeholder="0"
                            className="w-full min-w-[100px] px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                          />
                        </td>
                        <td className="p-2.5">
                          <input
                            type="number"
                            min={0.01}
                            step="any"
                            required
                            value={row.rate || ''}
                            onChange={e => handleSizeRowChange(idx, 'rate', e.target.value)}
                            placeholder="Rate / Pair"
                            className="w-full min-w-[110px] px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                          />
                        </td>
                        <td className="p-2.5 text-right font-mono font-black text-sm text-slate-800 whitespace-nowrap">
                          {formatCurrency(lineAmount)}
                        </td>
                        <td className="p-2.5 text-center">
                          <button
                            type="button"
                            disabled={sizes.length <= 1}
                            onClick={() => handleRemoveSizeRow(idx)}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            title="Remove Size Row"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DragScrollDiv>

            {/* Auto Totals Bar */}
            <div className="px-4 py-3 bg-indigo-50/70 border-t border-indigo-100 flex flex-wrap items-center justify-end gap-6 text-sm">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-2">
                  Total Pairs:
                </span>
                <span className="font-mono font-black text-blue-800 text-base">
                  {formTotals.totalPairs.toLocaleString()} Pairs
                </span>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-2">
                  Total Amount:
                </span>
                <span className="font-mono font-black text-emerald-700 text-base">
                  {formatCurrency(formTotals.totalAmount)}
                </span>
              </div>
            </div>
          </div>

          {/* Remarks & Attachment Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Remarks / Note (Optional)
              </label>
              <textarea
                rows={2}
                value={remarks}
                onChange={e => setRemarks(e.target.value)}
                placeholder="Any buyer specifications, packing instructions, or notes..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Upload PO Photo / PDF (Optional)
              </label>
              <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/70">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleFileUpload}
                  className="hidden"
                  id="po-attachment-input"
                />
                <label
                  htmlFor="po-attachment-input"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer shadow-2xs"
                >
                  <Upload className="w-3.5 h-3.5 text-indigo-600" />
                  <span>{isUploadingFile ? 'Loading...' : attachmentUrl ? 'Replace File' : 'Choose Photo / PDF'}</span>
                </label>

                {attachmentUrl ? (
                  <div className="flex items-center gap-2 bg-indigo-50 border border-indigo-200 px-3 py-1.5 rounded-lg text-xs font-bold text-indigo-900 max-w-full">
                    {attachmentType === 'application/pdf' ? (
                      <FileText className="w-4 h-4 text-rose-600 shrink-0" />
                    ) : (
                      <FileImage className="w-4 h-4 text-indigo-600 shrink-0" />
                    )}
                    <span className="truncate max-w-[180px]">{attachmentName || 'PO Attachment'}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachmentUrl(undefined);
                        setAttachmentName(undefined);
                        setAttachmentType(undefined);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="text-rose-600 hover:text-rose-800 cursor-pointer ml-1"
                      title="Remove Attachment"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] text-slate-500">
                    Customer PO scan photo or PDF (optional)
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Submit */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => resetForm()}
              className="px-4 py-2.5 rounded-xl text-xs font-bold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer disabled:opacity-50"
            >
              Cancel / Close
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isUploadingFile}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-black bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-500/25 transition active:scale-95 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSubmitting ? 'Saving...' : editingPoId ? 'Update PO Order' : 'Save PO Order'}</span>
            </button>
          </div>
        </form>
        </div>
      </div>
      )}

      {/* PART B: PO History Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-slate-900">PO History</h2>
            <p className="text-xs text-slate-500">
              All recorded POs ({filteredPOs.length} of {purchaseOrders.length})
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Search PO No, Customer, Article..."
                className="w-full sm:w-64 pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl shrink-0">
              <button
                type="button"
                onClick={() => setScopeFilter('ALL')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  scopeFilter === 'ALL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setScopeFilter('export')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  scopeFilter === 'export' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600'
                }`}
              >
                Export
              </button>
              <button
                type="button"
                onClick={() => setScopeFilter('local')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  scopeFilter === 'local' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600'
                }`}
              >
                Local
              </button>
            </div>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as 'ALL' | POStatus)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="ALL">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Approved">Approved</option>
              <option value="In Progress">In Progress</option>
              <option value="Converted to Order">Converted to Order</option>
              <option value="Completed">Completed</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {filteredPOs.length === 0 ? (
          <div className="py-14 text-center px-4">
            <ClipboardList className="w-10 h-10 text-slate-300 mx-auto mb-2.5" />
            <p className="text-sm font-bold text-slate-600">No PO Orders found</p>
            <p className="text-xs text-slate-400 mt-0.5">
              Create your first Purchase Order using the form above.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <DragScrollDiv className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-black uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">PO No</th>
                    <th className="py-3 px-4">Customer Name</th>
                    <th className="py-3 px-4">PO Date</th>
                    <th className="py-3 px-4">Delivery Date</th>
                    <th className="py-3 px-4">Article</th>
                    <th className="py-3 px-4 text-right">Total Pairs</th>
                    <th className="py-3 px-4 text-right">Total Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredPOs.map(po => {
                    const effectiveStatus = effectivePOStatusMap.get(po.id) || po.status;
                    const linkedOrderExists = Boolean(
                      po.convertedOrderId && orders.some(o => o.id === po.convertedOrderId)
                    );
                    const isConverted = Boolean(po.convertedOrderId && linkedOrderExists);

                    return (
                      <tr key={po.id} className="hover:bg-slate-50/80 transition">
                        <td className="py-3 px-4 font-mono font-black text-indigo-700 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span>{po.poNo}</span>
                            {po.attachmentUrl && (
                              <span title="Has PO attachment" className="text-slate-400">
                                <Paperclip className="w-3.5 h-3.5" />
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900">{po.companyName}</td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                          {formatDate(po.poDate)}
                        </td>
                        <td className="py-3 px-4 font-semibold text-blue-700 whitespace-nowrap">
                          {formatDate(po.deliveryDate)}
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-800">
                          <div>{po.article}</div>
                          <div className="text-[10px] font-medium text-slate-400">
                            {po.sizes.map(s => `${s.size}:${s.quantity}`).join(', ')}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                          {Number(po.totalPairs || 0).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-black text-emerald-700 whitespace-nowrap">
                          {formatCurrency(Number(po.totalAmount) || 0)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${getStatusBadgeClasses(
                                effectiveStatus
                              )}`}
                            >
                              {effectiveStatus}
                            </span>
                            {po.convertedOrderNo && (
                              <button
                                type="button"
                                onClick={() => handleOpenLinkedOrder(po.convertedOrderId)}
                                className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-blue-700 hover:underline cursor-pointer"
                                title="Open linked Customer Order"
                              >
                                <span>Order: {po.convertedOrderNo}</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => setViewingPo(po)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer"
                              title="View PO Details"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditPO(po)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-[11px] cursor-pointer"
                              title="Edit PO"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            {canDeleteRecords && (
                              <button
                                type="button"
                                onClick={() => setPoPendingDelete(po)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] cursor-pointer"
                                title="Delete PO"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            )}
                            {isConverted ? (
                              <button
                                type="button"
                                onClick={() => handleOpenLinkedOrder(po.convertedOrderId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
                                title="View Converted Customer Order"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>{po.convertedOrderNo}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={convertingPoId === po.id || effectiveStatus === 'Cancelled'}
                                onClick={() => handleConvertToCustomerOrder(po)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] shadow-2xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                title="Convert PO directly into a Customer Order"
                              >
                                <ArrowRightCircle className="w-3.5 h-3.5" />
                                <span>
                                  {convertingPoId === po.id ? 'Converting...' : 'Convert to Customer Order'}
                                </span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DragScrollDiv>

            {/* Mobile Card Layout */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredPOs.map(po => {
                const effectiveStatus = effectivePOStatusMap.get(po.id) || po.status;
                const linkedOrderExists = Boolean(
                  po.convertedOrderId && orders.some(o => o.id === po.convertedOrderId)
                );
                const isConverted = Boolean(po.convertedOrderId && linkedOrderExists);

                return (
                  <div key={po.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono font-black text-sm text-indigo-700">{po.poNo}</span>
                        <h3 className="font-bold text-slate-900 text-sm">{po.companyName}</h3>
                        <p className="text-xs font-semibold text-slate-600">{po.article}</p>
                      </div>
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getStatusBadgeClasses(
                          effectiveStatus
                        )}`}
                      >
                        {effectiveStatus}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold uppercase block">PO Date</span>
                        <span className="font-semibold text-slate-700">{formatDate(po.poDate)}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold uppercase block">Delivery</span>
                        <span className="font-semibold text-blue-700">{formatDate(po.deliveryDate)}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold uppercase block">Total Pairs</span>
                        <span className="font-mono font-black text-slate-900">
                          {Number(po.totalPairs || 0).toLocaleString()}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold uppercase block">Total Amount</span>
                        <span className="font-mono font-black text-emerald-700">
                          {formatCurrency(Number(po.totalAmount) || 0)}
                        </span>
                      </div>
                    </div>

                    {po.convertedOrderNo && (
                      <button
                        type="button"
                        onClick={() => handleOpenLinkedOrder(po.convertedOrderId)}
                        className="inline-flex items-center gap-1 text-xs font-mono font-bold text-blue-700"
                      >
                        <span>Linked Order: {po.convertedOrderNo}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setViewingPo(po)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-bold"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditPO(po)}
                        className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-xs font-bold"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setPoPendingDelete(po)}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold"
                      >
                        Delete
                      </button>
                      {isConverted ? (
                        <button
                          type="button"
                          onClick={() => handleOpenLinkedOrder(po.convertedOrderId)}
                          className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                        >
                          <span>{po.convertedOrderNo}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={convertingPoId === po.id || effectiveStatus === 'Cancelled'}
                          onClick={() => handleConvertToCustomerOrder(po)}
                          className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold disabled:opacity-45"
                        >
                          <ArrowRightCircle className="w-3.5 h-3.5" />
                          <span>{convertingPoId === po.id ? 'Converting...' : 'Convert to Order'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* View PO Detail Modal */}
      {viewingPo && (() => {
        const effStatus = effectivePOStatusMap.get(viewingPo.id) || viewingPo.status;
        const linkedExists = Boolean(
          viewingPo.convertedOrderId && orders.some(o => o.id === viewingPo.convertedOrderId)
        );
        return (
          <div
            onClick={() => setViewingPo(null)}
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="w-full max-w-2xl max-h-[90vh] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="px-5 py-4 border-b border-slate-100 bg-indigo-700 text-white flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-200 block">
                    Purchase Order Details
                  </span>
                  <h3 className="text-lg font-black font-mono">{viewingPo.poNo} — {viewingPo.companyName}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingPo(null)}
                  className="p-1.5 rounded-lg hover:bg-white/15 text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Article</span>
                    <span className="font-black text-slate-900 text-sm">{viewingPo.article}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">PO Date</span>
                    <span className="font-bold text-slate-800">{formatDate(viewingPo.poDate)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Delivery Date</span>
                    <span className="font-bold text-blue-700">{formatDate(viewingPo.deliveryDate)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Status</span>
                    <span
                      className={`inline-flex mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClasses(
                        effStatus
                      )}`}
                    >
                      {effStatus}
                    </span>
                  </div>
                </div>

                {viewingPo.convertedOrderNo && (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-blue-50 border border-blue-200">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-blue-600 block">
                        Linked Customer Order
                      </span>
                      <span className="font-mono font-black text-sm text-blue-900">
                        {viewingPo.convertedOrderNo}
                      </span>
                    </div>
                    {linkedExists && (
                      <button
                        type="button"
                        onClick={() => {
                          setViewingPo(null);
                          handleOpenLinkedOrder(viewingPo.convertedOrderId);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs cursor-pointer"
                      >
                        <span>Open Customer Order</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500">
                        <th className="py-2.5 px-3">Size</th>
                        <th className="py-2.5 px-3 text-right">Pairs</th>
                        <th className="py-2.5 px-3 text-right">Rate</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {viewingPo.sizes.map((s, idx) => (
                        <tr key={s.id || idx}>
                          <td className="py-2 px-3 font-bold text-slate-800">{s.size}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                            {Number(s.quantity).toLocaleString()}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-slate-700">
                            {formatCurrency(Number(s.rate))}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-black text-emerald-700">
                            {formatCurrency(Number(s.amount) || Number(s.quantity) * Number(s.rate))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 border-t border-slate-200 font-black">
                        <td className="py-2.5 px-3 text-slate-800">Total</td>
                        <td className="py-2.5 px-3 text-right font-mono text-blue-800">
                          {Number(viewingPo.totalPairs).toLocaleString()} Pairs
                        </td>
                        <td className="py-2.5 px-3" />
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-800">
                          {formatCurrency(Number(viewingPo.totalAmount))}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {viewingPo.remarks && (
                  <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-slate-700">
                    <span className="text-[10px] font-bold uppercase text-amber-700 block mb-0.5">
                      Remarks / Note
                    </span>
                    <p>{viewingPo.remarks}</p>
                  </div>
                )}

                {viewingPo.attachmentUrl && (
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-700 flex items-center gap-1.5">
                        <Paperclip className="w-4 h-4 text-indigo-600" />
                        <span>{viewingPo.attachmentName || 'Customer PO Document'}</span>
                      </span>
                      <a
                        href={viewingPo.attachmentUrl}
                        download={viewingPo.attachmentName || `${viewingPo.poNo}-document`}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </a>
                    </div>
                    {viewingPo.attachmentType === 'application/pdf' ? (
                      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs text-slate-600">
                          <p className="font-bold text-slate-900">PDF Document Ready</p>
                          <p className="text-[11px] text-slate-500">Click View PDF to open and inspect this PO PDF before downloading.</p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            openPdfUrlInViewer(
                              viewingPo.attachmentUrl!,
                              viewingPo.attachmentName || `${viewingPo.poNo}-document.pdf`,
                              { title: `Customer PO #${viewingPo.poNo}` }
                            )
                          }
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>View PDF</span>
                        </button>
                      </div>
                    ) : (
                      <img
                        src={viewingPo.attachmentUrl}
                        alt={viewingPo.attachmentName || 'PO Photo'}
                        className="max-h-80 w-auto mx-auto rounded-lg border border-slate-200 object-contain bg-white"
                      />
                    )}
                  </div>
                )}
              </div>

              <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
                {!linkedExists && effStatus !== 'Cancelled' && (
                  <button
                    type="button"
                    disabled={convertingPoId === viewingPo.id}
                    onClick={() => handleConvertToCustomerOrder(viewingPo)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                  >
                    <ArrowRightCircle className="w-4 h-4" />
                    <span>
                      {convertingPoId === viewingPo.id ? 'Converting...' : 'Convert to Customer Order'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewingPo(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Admin Delete Code Modal */}
      <AdminDeleteCodeModal
        isOpen={Boolean(poPendingDelete)}
        title="Delete PO Order"
        itemLabel={
          poPendingDelete
            ? `${poPendingDelete.poNo} (${poPendingDelete.companyName})`
            : undefined
        }
        description="This PO Order will be archived to the Recycle Bin. Any already-created Customer Order remains safe."
        requireReason
        onClose={() => setPoPendingDelete(null)}
        onConfirm={async reason => {
          if (!poPendingDelete) return;
          await deletePurchaseOrder(poPendingDelete.id, { reason });
          if (editingPoId === poPendingDelete.id) {
            resetForm(purchaseOrders.filter(p => p.id !== poPendingDelete.id));
          }
          setPoPendingDelete(null);
        }}
      />
    </div>
  );
};
