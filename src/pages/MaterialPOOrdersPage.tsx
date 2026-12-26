import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  MoreVertical,
  PackageCheck,
  PackageOpen,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  X
} from 'lucide-react';
import {
  collection,
  db,
  doc,
  increment,
  onSnapshot,
  writeBatch
} from '../firebase';
import { useFactory } from '../context/FactoryContext';
import {
  MaterialPOCategory,
  MaterialPOItem,
  MaterialPOReceipt,
  MaterialPOReceiptItem,
  MaterialPOStatus,
  MaterialPOUnit,
  MaterialPurchaseOrder,
  PartyTransaction,
  RawMaterialStock
} from '../types/factory';
import {
  formatCurrency,
  formatDate,
  getTodayKarachiDate,
  safeStringCompare,
  toPlainDateYMD
} from '../utils/factoryFormatters';
import {
  buildPendingMaterialGroups,
  computeItemPendingQty,
  computePOFormTotals,
  createEmptyMaterialPOItem,
  getMaterialPOStatusBadgeClass,
  getMaterialPOStatusLabel,
  getNextMaterialPONumber,
  isPODueThisWeek,
  isPOOverdue,
  MATERIAL_PO_CATEGORIES,
  MATERIAL_PO_UNITS,
  recalculateMaterialPO,
  roundMoney
} from '../utils/materialPoCalculations';
import { openMaterialPOPdf, openPendingMaterialReportPdf } from '../utils/materialPoPdf';
import { SearchablePartyDropdown } from '../components/common/SearchablePartyDropdown';
import { DateInputDMY } from '../components/common/DateInputDMY';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { PrivateKeyDeleteModal } from '../components/common/PrivateKeyDeleteModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';

type FilterTab = 'ALL' | 'Pending' | 'Partially Received' | 'Completed' | 'Cancelled';

const MATERIAL_SUGGESTIONS = [
  'Leather, goat, black, 0.8mm',
  'Leather, cowhide split, natural',
  'Leather, sheep nappa, soft',
  'Thread, black, No. 40',
  'Thread, yellow kevlar, No. 20',
  'Needle No. 18',
  'Needle No. 16',
  'Cotton fleece lining fabric',
  'Thinsulate lining',
  'Foam sheet 3mm',
  'Elastic wrist band',
  'Velcro hook & loop 1 inch',
  'Poly packing bags',
  'Woven brand label / tag',
  'Master export carton',
  'Sewing machine oil',
  'Sewing machine spare part'
];

const formatQty = (qty: number): string =>
  Number(qty || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export const MaterialPOOrdersPage: React.FC = () => {
  const {
    parties = [],
    rawMaterials = [],
    activeCompanyId = 'company-a',
    settings,
    canDeleteRecords,
    showToast
  } = useFactory();

  const today = getTodayKarachiDate();
  const currency = settings?.currency || 'Rs.';

  const [purchaseOrders, setPurchaseOrders] = useState<MaterialPurchaseOrder[]>([]);
  const [receipts, setReceipts] = useState<MaterialPOReceipt[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);

  // Navigation state: list | detail (New/Edit PO opens as a popup modal)
  const [activeView, setActiveView] = useState<'list' | 'detail'>('list');
  const [selectedPoId, setSelectedPoId] = useState<string | null>(null);
  const [editingPoId, setEditingPoId] = useState<string | null>(null);
  const [isPOFormModalOpen, setIsPOFormModalOpen] = useState(false);

  // List filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilterTab>('ALL');

  // Form state
  const [poNo, setPoNo] = useState('');
  const [supplierScope, setSupplierScope] = useState<'local' | 'export'>('local');
  const [supplierId, setSupplierId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [poDate, setPoDate] = useState(today);
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(today);
  const [formItems, setFormItems] = useState<MaterialPOItem[]>([createEmptyMaterialPOItem()]);
  const [discount, setDiscount] = useState('0');
  const [deliveryCharges, setDeliveryCharges] = useState('0');
  const [advancePaid, setAdvancePaid] = useState('0');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [isSavingPO, setIsSavingPO] = useState(false);

  // Receive Material modal state
  const [isReceiveModalOpen, setIsReceiveModalOpen] = useState(false);
  const [receiveDate, setReceiveDate] = useState(today);
  const [receiveBillNo, setReceiveBillNo] = useState('');
  const [receiveRemarks, setReceiveRemarks] = useState('');
  const [receiveInputs, setReceiveInputs] = useState<Record<string, { receiveQty: string; rejectedQty: string }>>({});
  const [receiveError, setReceiveError] = useState('');
  const [isSavingReceive, setIsSavingReceive] = useState(false);

  // Cancel / Close Short / Delete modals
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [isCloseShortModalOpen, setIsCloseShortModalOpen] = useState(false);
  const [closeShortReason, setCloseShortReason] = useState('');
  const [receiptPendingDelete, setReceiptPendingDelete] = useState<MaterialPOReceipt | null>(null);
  const [poPendingDelete, setPoPendingDelete] = useState<MaterialPurchaseOrder | null>(null);
  const [isPendingReportOpen, setIsPendingReportOpen] = useState(false);
  const [openCardMenuPoId, setOpenCardMenuPoId] = useState<string | null>(null);

  // Real-time Firestore subscriptions
  useEffect(() => {
    if (!db) {
      setIsLoadingData(false);
      return;
    }
    const unsubPO = onSnapshot(
      collection(db, 'material_purchase_orders'),
      snapshot => {
        const list = snapshot.docs
          .map(d => ({ ...(d.data() as MaterialPurchaseOrder), id: d.id }))
          .filter(po => (po.companyId || 'company-a') === activeCompanyId)
          .sort(
            (a, b) =>
              safeStringCompare(b.poDate || '', a.poDate || '') ||
              safeStringCompare(b.createdAt || '', a.createdAt || '') ||
              safeStringCompare(b.poNo || '', a.poNo || '')
          );
        setPurchaseOrders(list);
        setIsLoadingData(false);
      },
      err => {
        console.error('Error loading material_purchase_orders:', err);
        setIsLoadingData(false);
        showToast('Failed to load PO Orders from database.', 'error');
      }
    );

    const unsubReceipts = onSnapshot(
      collection(db, 'material_po_receipts'),
      snapshot => {
        const list = snapshot.docs
          .map(d => ({ ...(d.data() as MaterialPOReceipt), id: d.id }))
          .filter(r => (r.companyId || 'company-a') === activeCompanyId)
          .sort(
            (a, b) =>
              safeStringCompare(b.receivedDate || '', a.receivedDate || '') ||
              safeStringCompare(b.createdAt || '', a.createdAt || '')
          );
        setReceipts(list);
      },
      err => {
        console.error('Error loading material_po_receipts:', err);
      }
    );

    return () => {
      unsubPO();
      unsubReceipts();
    };
  }, [activeCompanyId, showToast]);

  // Close Create/Edit PO popup on Escape key
  useEffect(() => {
    if (!isPOFormModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSavingPO) {
        setIsPOFormModalOpen(false);
        setEditingPoId(null);
        setFormError('');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPOFormModalOpen, isSavingPO]);

  // Close PO card three-dot menu on outside click or Escape
  useEffect(() => {
    if (!openCardMenuPoId) return;
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest('[data-po-card-menu]')) {
        setOpenCardMenuPoId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenCardMenuPoId(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openCardMenuPoId]);

  // Enriched snapshots combining every PO with live receipt totals
  const enrichedPOs = useMemo(() => {
    return purchaseOrders.map(po => {
      const poReceipts = receipts.filter(r => r.poId === po.id);
      const snap = recalculateMaterialPO(po, poReceipts);
      return { po, poReceipts, snap };
    });
  }, [purchaseOrders, receipts]);

  const selectedEntry = useMemo(
    () => (selectedPoId ? enrichedPOs.find(e => e.po.id === selectedPoId) || null : null),
    [enrichedPOs, selectedPoId]
  );

  // Summary metrics at top of list screen
  const summaryStats = useMemo(() => {
    let pendingCount = 0;
    let totalPendingAmount = 0;
    let dueThisWeekCount = 0;

    for (const { po, snap } of enrichedPOs) {
      if (snap.status === 'Pending' || snap.status === 'Partially Received') {
        pendingCount += 1;
        totalPendingAmount += snap.pendingValue;
        if (isPODueThisWeek(po.expectedDeliveryDate, today) || isPOOverdue(po.expectedDeliveryDate, today)) {
          dueThisWeekCount += 1;
        }
      }
    }

    return {
      pendingCount,
      totalPendingAmount: roundMoney(totalPendingAmount),
      dueThisWeekCount
    };
  }, [enrichedPOs, today]);

  const statusCounts = useMemo(() => {
    const counts: Record<FilterTab, number> = {
      ALL: enrichedPOs.length,
      Pending: 0,
      'Partially Received': 0,
      Completed: 0,
      Cancelled: 0
    };
    for (const { snap } of enrichedPOs) {
      if (snap.status === 'Pending') counts.Pending += 1;
      else if (snap.status === 'Partially Received') counts['Partially Received'] += 1;
      else if (snap.status === 'Completed') counts.Completed += 1;
      else if (snap.status === 'Cancelled') counts.Cancelled += 1;
    }
    return counts;
  }, [enrichedPOs]);

  const filteredPOs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedPOs.filter(({ po, snap }) => {
      if (statusFilter !== 'ALL' && snap.status !== statusFilter) return false;
      if (!q) return true;
      const itemsText = (po.items || []).map(it => `${it.name} ${it.category}`).join(' ').toLowerCase();
      return (
        (po.poNo || '').toLowerCase().includes(q) ||
        (po.supplierName || '').toLowerCase().includes(q) ||
        itemsText.includes(q)
      );
    });
  }, [enrichedPOs, searchQuery, statusFilter]);

  const pendingMaterialGroups = useMemo(
    () => buildPendingMaterialGroups(purchaseOrders, receipts),
    [purchaseOrders, receipts]
  );

  const itemSuggestions = useMemo(() => {
    const set = new Set<string>(MATERIAL_SUGGESTIONS);
    rawMaterials.forEach(rm => {
      if (rm.material?.trim()) set.add(rm.material.trim());
    });
    purchaseOrders.forEach(po => {
      (po.items || []).forEach(it => {
        if (it.name?.trim()) set.add(it.name.trim());
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rawMaterials, purchaseOrders]);

  const formTotals = useMemo(
    () => computePOFormTotals(formItems, Number(discount) || 0, Number(deliveryCharges) || 0, Number(advancePaid) || 0),
    [formItems, discount, deliveryCharges, advancePaid]
  );

  const handleClosePOFormModal = () => {
    if (isSavingPO) return;
    setIsPOFormModalOpen(false);
    setEditingPoId(null);
    setFormError('');
  };

  const handleOpenNewPO = () => {
    setEditingPoId(null);
    setPoNo(getNextMaterialPONumber(purchaseOrders));
    setSupplierScope('local');
    setSupplierId('');
    setSupplierName('');
    setPoDate(getTodayKarachiDate());
    setExpectedDeliveryDate(getTodayKarachiDate());
    setFormItems([createEmptyMaterialPOItem()]);
    setDiscount('0');
    setDeliveryCharges('0');
    setAdvancePaid('0');
    setNotes('');
    setFormError('');
    setIsPOFormModalOpen(true);
  };

  const handleOpenEditPO = (po: MaterialPurchaseOrder, poReceipts: MaterialPOReceipt[]) => {
    const snap = recalculateMaterialPO(po, poReceipts);
    setEditingPoId(po.id);
    setPoNo(po.poNo);
    const matchedParty = po.supplierId ? parties.find(p => p.id === po.supplierId) : undefined;
    setSupplierScope(po.supplierScope || matchedParty?.ledgerScope || 'local');
    setSupplierId(po.supplierId || '');
    setSupplierName(po.supplierName || '');
    setPoDate(toPlainDateYMD(po.poDate) || today);
    setExpectedDeliveryDate(toPlainDateYMD(po.expectedDeliveryDate) || today);
    setFormItems(snap.items.length > 0 ? snap.items.map(it => ({ ...it })) : [createEmptyMaterialPOItem()]);
    setDiscount(String(po.discount || 0));
    setDeliveryCharges(String(po.deliveryCharges || 0));
    setAdvancePaid(String(po.advancePaid || 0));
    setNotes(po.notes || '');
    setFormError('');
    setIsPOFormModalOpen(true);
  };

  const handleItemChange = (
    idx: number,
    field: keyof Pick<MaterialPOItem, 'category' | 'name' | 'unit' | 'qtyOrdered' | 'rate'>,
    rawVal: string
  ) => {
    setFormError('');
    setFormItems(prev =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (field === 'category') return { ...row, category: rawVal as MaterialPOCategory };
        if (field === 'unit') return { ...row, unit: rawVal as MaterialPOUnit };
        if (field === 'name') return { ...row, name: rawVal };
        const num = Math.max(0, Number(rawVal) || 0);
        const qtyOrdered = field === 'qtyOrdered' ? num : row.qtyOrdered;
        const rate = field === 'rate' ? num : row.rate;
        return {
          ...row,
          qtyOrdered,
          rate,
          amount: roundMoney(qtyOrdered * rate)
        };
      })
    );
  };

  const handleSavePO = async (targetMode: 'Draft' | 'Confirm') => {
    if (isSavingPO) return;
    setFormError('');

    const cleanPoNo = poNo.trim();
    const cleanSupplierName = supplierName.trim();
    if (!cleanPoNo) {
      setFormError('PO Number is required.');
      return;
    }
    if (!cleanSupplierName) {
      setFormError('Please select a supplier (or add a new supplier).');
      return;
    }
    if (!poDate) {
      setFormError('PO Date is required.');
      return;
    }

    const validItems = formItems.filter(it => it.name.trim() || it.qtyOrdered > 0 || it.rate > 0);
    if (validItems.length === 0) {
      setFormError('Please add at least one item row.');
      return;
    }

    for (let i = 0; i < validItems.length; i++) {
      const it = validItems[i];
      if (!it.name.trim()) {
        setFormError(`Item row ${i + 1}: Item name and specification is required.`);
        return;
      }
      if (!(Number(it.qtyOrdered) > 0)) {
        setFormError(`Item row ${i + 1} (${it.name}): Quantity must be greater than 0.`);
        return;
      }
      if (it.qtyOrdered < (it.qtyReceived || 0)) {
        setFormError(
          `Item row ${i + 1} (${it.name}): Ordered quantity cannot be less than already received (${formatQty(it.qtyReceived)}).`
        );
        return;
      }
      if (Number(it.rate) < 0) {
        setFormError(`Item row ${i + 1} (${it.name}): Rate cannot be negative.`);
        return;
      }
    }

    const dup = purchaseOrders.find(
      p => p.id !== editingPoId && p.poNo.trim().toLowerCase() === cleanPoNo.toLowerCase()
    );
    if (dup) {
      setFormError(`PO Number "${cleanPoNo}" already exists.`);
      return;
    }

    setIsSavingPO(true);
    try {
      const now = new Date().toISOString();
      const poId = editingPoId || `mpo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const existingPo = editingPoId ? purchaseOrders.find(p => p.id === editingPoId) : undefined;
      const existingReceipts = receipts.filter(r => r.poId === poId);

      // Resolve supplier party ID if user matched by name
      let resolvedSupplierId = supplierId;
      let resolvedScope: 'local' | 'export' = supplierScope;
      if (!resolvedSupplierId) {
        const matched = parties.find(
          p => (p.name || '').trim().toLowerCase() === cleanSupplierName.toLowerCase()
        );
        if (matched) {
          resolvedSupplierId = matched.id;
          resolvedScope = matched.ledgerScope === 'export' ? 'export' : 'local';
        }
      } else {
        const matched = parties.find(p => p.id === resolvedSupplierId);
        if (matched?.ledgerScope) resolvedScope = matched.ledgerScope;
      }

      const cleanedItems: MaterialPOItem[] = validItems.map(it => ({
        ...it,
        name: it.name.trim(),
        qtyOrdered: roundMoney(it.qtyOrdered),
        qtyReceived: roundMoney(it.qtyReceived || 0),
        qtyRejected: roundMoney(it.qtyRejected || 0),
        qtyCancelledShort: roundMoney(it.qtyCancelledShort || 0),
        rate: roundMoney(it.rate),
        amount: roundMoney(it.qtyOrdered * it.rate)
      }));

      const nextStatusDraftOrPending: MaterialPOStatus =
        targetMode === 'Draft'
          ? existingReceipts.length > 0
            ? 'Partially Received'
            : 'Draft'
          : existingPo?.status === 'Cancelled'
            ? 'Cancelled'
            : 'Pending';

      const basePO: MaterialPurchaseOrder = {
        id: poId,
        companyId: activeCompanyId,
        poNo: cleanPoNo,
        supplierId: resolvedSupplierId,
        supplierName: cleanSupplierName,
        supplierScope: resolvedScope,
        poDate,
        expectedDeliveryDate: expectedDeliveryDate || poDate,
        items: cleanedItems,
        subtotal: formTotals.subtotal,
        discount: formTotals.discount,
        deliveryCharges: formTotals.deliveryCharges,
        grandTotal: formTotals.grandTotal,
        advancePaid: formTotals.advancePaid,
        receivedValue: 0,
        pendingValue: 0,
        notes: notes.trim(),
        status: nextStatusDraftOrPending,
        isClosedShort: existingPo?.isClosedShort || false,
        ...(existingPo?.closeShortReason ? { closeShortReason: existingPo.closeShortReason } : {}),
        ...(existingPo?.cancelReason ? { cancelReason: existingPo.cancelReason } : {}),
        createdAt: existingPo?.createdAt || now,
        updatedAt: now
      };

      const recalculated = recalculateMaterialPO(basePO, existingReceipts);
      const poToSave: MaterialPurchaseOrder = {
        ...basePO,
        items: recalculated.items,
        subtotal: recalculated.subtotal,
        grandTotal: recalculated.grandTotal,
        receivedValue: recalculated.receivedValue,
        pendingValue: recalculated.pendingValue,
        status: recalculated.status
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'material_purchase_orders', poId), poToSave);

      // Sync advance payment deterministically to supplier ledger (never creates duplicates)
      const advTxId = `ptx-mpo-adv-${poId}`;
      const oldPostedAdvance =
        existingPo && existingPo.status !== 'Draft' && existingPo.supplierId
          ? roundMoney(Number(existingPo.advancePaid) || 0)
          : 0;
      const newPostedAdvance =
        poToSave.status !== 'Draft' && poToSave.supplierId
          ? roundMoney(Number(poToSave.advancePaid) || 0)
          : 0;

      const oldSupplierId = existingPo?.supplierId || '';
      const newSupplierId = poToSave.supplierId || '';

      if (oldSupplierId && oldSupplierId !== newSupplierId && oldPostedAdvance > 0) {
        batch.update(doc(db, 'parties', oldSupplierId), {
          currentBalance: increment(-oldPostedAdvance),
          updatedAt: now
        });
      }
      if (newSupplierId && oldSupplierId !== newSupplierId && newPostedAdvance > 0) {
        batch.update(doc(db, 'parties', newSupplierId), {
          currentBalance: increment(newPostedAdvance),
          updatedAt: now
        });
      } else if (newSupplierId && oldSupplierId === newSupplierId) {
        const deltaAdv = roundMoney(newPostedAdvance - oldPostedAdvance);
        if (Math.abs(deltaAdv) >= 0.01) {
          batch.update(doc(db, 'parties', newSupplierId), {
            currentBalance: increment(deltaAdv),
            updatedAt: now
          });
        }
      }

      if (newPostedAdvance > 0 && newSupplierId) {
        const advTx: PartyTransaction = {
          id: advTxId,
          companyId: activeCompanyId,
          partyId: newSupplierId,
          partyName: poToSave.supplierName,
          type: 'debit', // Payment given to supplier
          amount: newPostedAdvance,
          date: poToSave.poDate,
          description: `PO Advance Paid — ${poToSave.poNo}`,
          referenceType: 'cash_payment',
          referenceId: poId,
          ledgerScope: resolvedScope,
          billNo: poToSave.poNo,
          entryKind: 'random_entry',
          signRuleVersion: 2,
          createdAt: now
        };
        batch.set(doc(db, 'party_transactions', advTxId), advTx);
      } else {
        batch.delete(doc(db, 'party_transactions', advTxId));
      }

      await batch.commit();
      showToast(
        editingPoId
          ? `Updated ${poToSave.poNo}`
          : targetMode === 'Draft'
            ? `Saved ${poToSave.poNo} as Draft`
            : `Confirmed ${poToSave.poNo}`
      );
      setEditingPoId(null);
      setIsPOFormModalOpen(false);
    } catch (err: any) {
      console.error('Error saving Material PO:', err);
      setFormError(err?.message || 'Could not save Purchase Order.');
      showToast(err?.message || 'Could not save Purchase Order.', 'error');
    } finally {
      setIsSavingPO(false);
    }
  };

  const handleOpenReceiveModal = (po: MaterialPurchaseOrder, poReceipts: MaterialPOReceipt[]) => {
    const snap = recalculateMaterialPO(po, poReceipts);
    const initial: Record<string, { receiveQty: string; rejectedQty: string }> = {};
    snap.items.forEach(it => {
      initial[it.id] = { receiveQty: '', rejectedQty: '' };
    });
    setReceiveDate(getTodayKarachiDate());
    setReceiveBillNo('');
    setReceiveRemarks('');
    setReceiveInputs(initial);
    setReceiveError('');
    setIsReceiveModalOpen(true);
  };

  const handleConfirmReceive = async () => {
    if (!selectedEntry || isSavingReceive) return;
    setReceiveError('');
    const { po, poReceipts, snap } = selectedEntry;

    if (!receiveDate) {
      setReceiveError('Received date is required.');
      return;
    }

    const receiptItems: MaterialPOReceiptItem[] = [];
    for (const item of snap.items) {
      const pendingQty = computeItemPendingQty(item);
      const raw = receiveInputs[item.id] || { receiveQty: '', rejectedQty: '' };
      const recQty = Math.max(0, roundMoney(Number(raw.receiveQty) || 0));
      const rejQty = Math.max(0, roundMoney(Number(raw.rejectedQty) || 0));

      if (recQty > pendingQty + 0.0001) {
        setReceiveError(
          `${item.name}: Cannot receive ${formatQty(recQty)} ${item.unit}. Maximum pending is ${formatQty(pendingQty)} ${item.unit}.`
        );
        return;
      }
      if (recQty <= 0 && rejQty <= 0) continue;

      const acceptedValue = roundMoney(recQty * item.rate);
      receiptItems.push({
        itemId: item.id,
        category: item.category,
        name: item.name,
        unit: item.unit,
        receivedQty: recQty,
        rejectedQty: rejQty,
        rate: item.rate,
        acceptedValue
      });
    }

    if (receiptItems.length === 0) {
      setReceiveError('Enter a received or rejected quantity for at least one item.');
      return;
    }

    setIsSavingReceive(true);
    try {
      const now = new Date().toISOString();
      const receiptId = `mpor-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const ledgerTxId = `ptx-mpo-rcv-${receiptId}`;

      const totalAcceptedQty = roundMoney(receiptItems.reduce((s, it) => s + it.receivedQty, 0));
      const totalRejectedQty = roundMoney(receiptItems.reduce((s, it) => s + it.rejectedQty, 0));
      const totalReceivedValue = roundMoney(receiptItems.reduce((s, it) => s + it.acceptedValue, 0));

      // Aggregate accepted stock additions by normalized material name
      const stockDeltaByMat = new Map<string, { qty: number; name: string; unit: string; rate: number; rawId: string; isNew: boolean }>();
      for (const rItem of receiptItems) {
        if (rItem.receivedQty <= 0) continue;
        const normName = rItem.name.trim().toLowerCase();
        let entry = stockDeltaByMat.get(normName);
        if (!entry) {
          const existingRm = rawMaterials.find(
            rm =>
              (rm.material || '').trim().toLowerCase() === normName &&
              (!rm.companyId || rm.companyId === activeCompanyId)
          );
          const rawId = existingRm ? existingRm.id : `raw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          entry = {
            qty: 0,
            name: existingRm?.material || rItem.name,
            unit: existingRm?.unit || rItem.unit,
            rate: rItem.rate,
            rawId,
            isNew: !existingRm
          };
          stockDeltaByMat.set(normName, entry);
        }
        entry.qty = roundMoney(entry.qty + rItem.receivedQty);
        entry.rate = rItem.rate;
        rItem.rawMaterialId = entry.rawId;
      }

      const newReceipt: MaterialPOReceipt = {
        id: receiptId,
        companyId: activeCompanyId,
        poId: po.id,
        poNo: po.poNo,
        supplierId: po.supplierId,
        supplierName: po.supplierName,
        receivedDate: receiveDate,
        billNo: receiveBillNo.trim(),
        remarks: receiveRemarks.trim(),
        items: receiptItems,
        totalAcceptedQty,
        totalRejectedQty,
        totalReceivedValue,
        ledgerTxId,
        createdAt: now
      };

      const updatedReceipts = [newReceipt, ...poReceipts];
      const nextSnap = recalculateMaterialPO({ ...po, status: po.status === 'Draft' ? 'Pending' : po.status }, updatedReceipts);

      const batch = writeBatch(db);
      batch.set(doc(db, 'material_po_receipts', receiptId), newReceipt);

      // Update Raw Material Stock (ONLY accepted receivedQty, NEVER rejectedQty)
      for (const stockEntry of stockDeltaByMat.values()) {
        if (stockEntry.qty <= 0) continue;
        if (stockEntry.isNew) {
          const newRm: RawMaterialStock = {
            id: stockEntry.rawId,
            companyId: activeCompanyId,
            material: stockEntry.name,
            unit: stockEntry.unit,
            currentStock: stockEntry.qty,
            lastPurchaseRate: stockEntry.rate,
            updatedAt: now
          };
          batch.set(doc(db, 'raw_materials', stockEntry.rawId), newRm);
        } else {
          batch.update(doc(db, 'raw_materials', stockEntry.rawId), {
            currentStock: increment(stockEntry.qty),
            lastPurchaseRate: stockEntry.rate,
            updatedAt: now
          });
        }
      }

      // Post ONLY actual received value to Supplier Ledger as payable (credit)
      if (po.supplierId && totalReceivedValue > 0) {
        const itemsSummary = receiptItems
          .filter(it => it.receivedQty > 0)
          .map(it => `${formatQty(it.receivedQty)} ${it.unit} ${it.name}`)
          .join(', ');
        const matchedSup = parties.find(p => p.id === po.supplierId);
        const ledgerScope: 'local' | 'export' = po.supplierScope || matchedSup?.ledgerScope || 'local';
        const ptx: PartyTransaction = {
          id: ledgerTxId,
          companyId: activeCompanyId,
          partyId: po.supplierId,
          partyName: po.supplierName,
          type: 'credit', // We owe supplier for received material
          amount: totalReceivedValue,
          date: receiveDate,
          description: `PO Received (${po.poNo}${receiveBillNo.trim() ? ` • Bill: ${receiveBillNo.trim()}` : ''}): ${itemsSummary}`,
          referenceType: 'purchase',
          referenceId: po.id,
          ledgerScope,
          billNo: receiveBillNo.trim() || po.poNo,
          entryKind: 'random_entry',
          signRuleVersion: 2,
          createdAt: now
        };
        batch.set(doc(db, 'party_transactions', ledgerTxId), ptx);
        batch.update(doc(db, 'parties', po.supplierId), {
          currentBalance: increment(-totalReceivedValue),
          updatedAt: now
        });
      }

      // If PO was still Draft with advance, post its advance to supplier ledger on first receipt
      if (po.status === 'Draft' && po.supplierId && (Number(po.advancePaid) || 0) > 0) {
        const advTxId = `ptx-mpo-adv-${po.id}`;
        const advAmt = roundMoney(Number(po.advancePaid) || 0);
        const matchedSup = parties.find(p => p.id === po.supplierId);
        const ledgerScope: 'local' | 'export' = po.supplierScope || matchedSup?.ledgerScope || 'local';
        const advTx: PartyTransaction = {
          id: advTxId,
          companyId: activeCompanyId,
          partyId: po.supplierId,
          partyName: po.supplierName,
          type: 'debit',
          amount: advAmt,
          date: po.poDate,
          description: `PO Advance Paid — ${po.poNo}`,
          referenceType: 'cash_payment',
          referenceId: po.id,
          ledgerScope,
          billNo: po.poNo,
          entryKind: 'random_entry',
          signRuleVersion: 2,
          createdAt: now
        };
        batch.set(doc(db, 'party_transactions', advTxId), advTx);
        batch.update(doc(db, 'parties', po.supplierId), {
          currentBalance: increment(advAmt),
          updatedAt: now
        });
      }

      batch.update(doc(db, 'material_purchase_orders', po.id), {
        items: nextSnap.items,
        subtotal: nextSnap.subtotal,
        grandTotal: nextSnap.grandTotal,
        receivedValue: nextSnap.receivedValue,
        pendingValue: nextSnap.pendingValue,
        status: nextSnap.status,
        updatedAt: now
      });

      await batch.commit();
      setIsReceiveModalOpen(false);
      showToast(
        totalReceivedValue > 0
          ? `Received material (${formatCurrency(totalReceivedValue, currency)}) added to stock & supplier ledger.`
          : `Recorded ${formatQty(totalRejectedQty)} rejected/returned units (not stocked or billed).`
      );
    } catch (err: any) {
      console.error('Error receiving PO material:', err);
      setReceiveError(err?.message || 'Failed to record receiving entry.');
      showToast(err?.message || 'Failed to record receiving entry.', 'error');
    } finally {
      setIsSavingReceive(false);
    }
  };

  const handleConfirmDeleteReceipt = async () => {
    if (!receiptPendingDelete || !selectedEntry) return;
    const target = receiptPendingDelete;
    const { po, poReceipts } = selectedEntry;
    setReceiptPendingDelete(null);

    try {
      const now = new Date().toISOString();
      const remainingReceipts = poReceipts.filter(r => r.id !== target.id);
      const nextSnap = recalculateMaterialPO(po, remainingReceipts);

      const batch = writeBatch(db);
      batch.delete(doc(db, 'material_po_receipts', target.id));

      // Reverse raw material stock (ONLY receivedQty that was stocked)
      for (const rItem of target.items || []) {
        if (!(rItem.receivedQty > 0)) continue;
        const normName = rItem.name.trim().toLowerCase();
        const existingRm =
          (rItem.rawMaterialId ? rawMaterials.find(rm => rm.id === rItem.rawMaterialId) : undefined) ||
          rawMaterials.find(
            rm =>
              (rm.material || '').trim().toLowerCase() === normName &&
              (!rm.companyId || rm.companyId === activeCompanyId)
          );
        if (existingRm) {
          batch.update(doc(db, 'raw_materials', existingRm.id), {
            currentStock: Math.max(0, roundMoney((existingRm.currentStock || 0) - rItem.receivedQty)),
            updatedAt: now
          });
        }
      }

      // Reverse supplier ledger entry
      if (target.ledgerTxId) {
        batch.delete(doc(db, 'party_transactions', target.ledgerTxId));
      }
      if (target.supplierId && target.totalReceivedValue > 0) {
        batch.update(doc(db, 'parties', target.supplierId), {
          currentBalance: increment(target.totalReceivedValue),
          updatedAt: now
        });
      }

      batch.update(doc(db, 'material_purchase_orders', po.id), {
        items: nextSnap.items,
        receivedValue: nextSnap.receivedValue,
        pendingValue: nextSnap.pendingValue,
        status: nextSnap.status,
        updatedAt: now
      });

      await batch.commit();
      showToast('Receiving entry deleted. Stock and supplier ledger reversed.');
    } catch (err: any) {
      console.error('Error deleting receiving entry:', err);
      showToast(err?.message || 'Failed to delete receiving entry.', 'error');
    }
  };

  const handleConfirmCloseShort = async () => {
    if (!selectedEntry) return;
    if (!closeShortReason.trim()) {
      showToast('Please enter a reason to close this PO short.', 'error');
      return;
    }
    const { po, poReceipts, snap } = selectedEntry;
    try {
      const now = new Date().toISOString();
      const updatedItems = snap.items.map(it => {
        const remaining = computeItemPendingQty(it);
        return {
          ...it,
          qtyCancelledShort: roundMoney((it.qtyCancelledShort || 0) + remaining)
        };
      });
      const nextSnap = recalculateMaterialPO(
        { ...po, items: updatedItems, isClosedShort: true, closeShortReason: closeShortReason.trim() },
        poReceipts
      );
      const batch = writeBatch(db);
      batch.update(doc(db, 'material_purchase_orders', po.id), {
        items: nextSnap.items,
        pendingValue: 0,
        status: nextSnap.status,
        isClosedShort: true,
        closeShortReason: closeShortReason.trim(),
        updatedAt: now
      });
      await batch.commit();
      setIsCloseShortModalOpen(false);
      setCloseShortReason('');
      showToast(`${po.poNo} closed short. Remaining pending quantity marked cancelled.`);
    } catch (err: any) {
      console.error('Error closing PO short:', err);
      showToast(err?.message || 'Failed to close PO short.', 'error');
    }
  };

  const handleConfirmCancelPO = async () => {
    if (!selectedEntry) return;
    if (!cancelReason.trim()) {
      showToast('Please enter a cancellation reason.', 'error');
      return;
    }
    const { po } = selectedEntry;
    try {
      const now = new Date().toISOString();
      const batch = writeBatch(db);
      batch.update(doc(db, 'material_purchase_orders', po.id), {
        status: 'Cancelled',
        cancelReason: cancelReason.trim(),
        pendingValue: 0,
        updatedAt: now
      });
      await batch.commit();
      setIsCancelModalOpen(false);
      setCancelReason('');
      showToast(`${po.poNo} cancelled.`);
    } catch (err: any) {
      console.error('Error cancelling PO:', err);
      showToast(err?.message || 'Failed to cancel PO.', 'error');
    }
  };

  const handleConfirmDeletePO = async () => {
    if (!poPendingDelete) return;
    if (!canDeleteRecords) {
      showToast('You do not have permission to delete PO orders.', 'error');
      return;
    }
    const target = poPendingDelete;
    const poReceipts = receipts.filter(r => r.poId === target.id);
    try {
      const now = new Date().toISOString();
      const batch = writeBatch(db);
      batch.delete(doc(db, 'material_purchase_orders', target.id));

      // Aggregate stock deductions and supplier balance deltas so each doc gets one atomic update
      const stockDeductionsById = new Map<string, number>();
      const partyBalanceDeltaById = new Map<string, number>();

      for (const receipt of poReceipts) {
        batch.delete(doc(db, 'material_po_receipts', receipt.id));

        for (const rItem of receipt.items || []) {
          if (!(rItem.receivedQty > 0)) continue;
          const normName = (rItem.name || '').trim().toLowerCase();
          const existingRm =
            (rItem.rawMaterialId ? rawMaterials.find(rm => rm.id === rItem.rawMaterialId) : undefined) ||
            rawMaterials.find(
              rm =>
                (rm.material || '').trim().toLowerCase() === normName &&
                (!rm.companyId || rm.companyId === activeCompanyId)
            );
          if (existingRm) {
            stockDeductionsById.set(
              existingRm.id,
              roundMoney((stockDeductionsById.get(existingRm.id) || 0) + rItem.receivedQty)
            );
          }
        }

        const rcvTxId = receipt.ledgerTxId || `ptx-mpo-rcv-${receipt.id}`;
        batch.delete(doc(db, 'party_transactions', rcvTxId));
        if (receipt.supplierId && receipt.totalReceivedValue > 0) {
          partyBalanceDeltaById.set(
            receipt.supplierId,
            roundMoney((partyBalanceDeltaById.get(receipt.supplierId) || 0) + receipt.totalReceivedValue)
          );
        }
      }

      if (target.status !== 'Draft' && target.supplierId && (Number(target.advancePaid) || 0) > 0) {
        batch.delete(doc(db, 'party_transactions', `ptx-mpo-adv-${target.id}`));
        partyBalanceDeltaById.set(
          target.supplierId,
          roundMoney((partyBalanceDeltaById.get(target.supplierId) || 0) - roundMoney(Number(target.advancePaid) || 0))
        );
      }

      for (const [rmId, deductQty] of stockDeductionsById.entries()) {
        const existingRm = rawMaterials.find(rm => rm.id === rmId);
        if (existingRm) {
          batch.update(doc(db, 'raw_materials', rmId), {
            currentStock: Math.max(0, roundMoney((existingRm.currentStock || 0) - deductQty)),
            updatedAt: now
          });
        }
      }

      for (const [supId, netDelta] of partyBalanceDeltaById.entries()) {
        if (Math.abs(netDelta) >= 0.01 && parties.some(p => p.id === supId)) {
          batch.update(doc(db, 'parties', supId), {
            currentBalance: increment(netDelta),
            updatedAt: now
          });
        }
      }

      await batch.commit();
      showToast(
        poReceipts.length > 0
          ? `Deleted ${target.poNo} and reversed its stock and supplier ledger entries.`
          : `Deleted ${target.poNo}`
      );
      if (selectedPoId === target.id) {
        setSelectedPoId(null);
        setActiveView('list');
      }
    } catch (err: any) {
      console.error('Error deleting PO:', err);
      showToast(err?.message || 'Failed to delete PO.', 'error');
      throw err;
    }
  };

  const renderDeletePOModal = () => {
    if (!poPendingDelete) return null;
    const targetReceipts = receipts.filter(r => r.poId === poPendingDelete.id);
    const hasReceivedMaterial = targetReceipts.length > 0;
    const hasAdvancePaid =
      poPendingDelete.status !== 'Draft' && (Number(poPendingDelete.advancePaid) || 0) > 0;

    const deleteMessage = hasReceivedMaterial
      ? `Material has been received against this PO. Deleting it will also remove its supplier ledger and stock entries. Are you sure you want to delete ${poPendingDelete.poNo}? This cannot be undone.`
      : hasAdvancePaid
        ? `Are you sure you want to delete ${poPendingDelete.poNo}? This cannot be undone. Any recorded advance payment will also be reversed from the supplier ledger.`
        : `Are you sure you want to delete ${poPendingDelete.poNo}? This cannot be undone.`;

    return (
      <PrivateKeyDeleteModal
        isOpen={Boolean(poPendingDelete)}
        title={`Delete ${poPendingDelete.poNo}`}
        itemLabel={poPendingDelete.supplierName}
        description={deleteMessage}
        inputLabel="Enter Delete Key"
        placeholder="Enter Delete Key..."
        confirmButtonLabel="Delete"
        wrongKeyMessage="Wrong key. PO not deleted."
        onConfirm={handleConfirmDeletePO}
        onClose={() => setPoPendingDelete(null)}
      />
    );
  };

  // =========================================================================
  // POPUP MODAL: CREATE / EDIT PO (matches CreateCustomerOrderModal style)
  // =========================================================================
  const getItemPlaceholder = (category: MaterialPOCategory): string => {
    switch (category) {
      case 'Leather':
        return 'e.g. Leather, goat, black, 0.8mm';
      case 'Thread':
        return 'e.g. Thread, black, No. 40';
      case 'Needle':
        return 'e.g. Needle No. 18';
      case 'Lining':
        return 'e.g. Polar fleece lining, grey';
      case 'Foam':
        return 'e.g. EVA foam sheet, 3mm';
      case 'Elastic':
        return 'e.g. Elastic tape, 1 inch, white';
      case 'Velcro':
        return 'e.g. Velcro hook & loop, 25mm, black';
      case 'Packing':
        return 'e.g. Poly bags / export carton 5-ply';
      case 'Label / Tag':
        return 'e.g. Woven brand label / care tag';
      case 'Machine Part':
        return 'e.g. Sewing machine bobbin / belt / oil';
      case 'Other':
      default:
        return 'Type any custom item name & specification...';
    }
  };

  const renderPOFormModal = () => {
    if (!isPOFormModalOpen) return null;
    const existingEditing = editingPoId ? enrichedPOs.find(e => e.po.id === editingPoId) : null;
    const hasReceivedAny = Boolean(existingEditing && existingEditing.snap.totalReceivedQty > 0);

    return (
      <div
        onClick={e => {
          if (e.target === e.currentTarget) handleClosePOFormModal();
        }}
        className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
      >
        <div
          onClick={e => e.stopPropagation()}
          className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl overflow-hidden flex flex-col max-h-[95vh] my-auto animate-in fade-in zoom-in-95 duration-150"
        >
          {/* Fixed Blue Header (same style as Create Customer Order modal) */}
          <div className="px-5 sm:px-6 py-4 bg-blue-600 text-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-base sm:text-lg leading-tight truncate">
                  {editingPoId ? 'Edit Purchase Order (PO)' : 'Create New Purchase Order (PO)'}
                </h3>
                <p className="text-xs text-blue-100 truncate">
                  {editingPoId
                    ? `${poNo} — Update supplier details, material items, rates & advance`
                    : 'Order leather, thread, needles, lining, foam, packing & other factory materials'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClosePOFormModal}
              disabled={isSavingPO}
              className="p-1.5 rounded-lg hover:bg-white/20 text-white transition cursor-pointer shrink-0 disabled:opacity-50"
              title="Close (Esc)"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Form Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
            {formError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {/* Top Metadata & Supplier */}
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    PO Number <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={poNo}
                    onChange={e => setPoNo(e.target.value)}
                    placeholder="PO-001"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    PO Date <span className="text-rose-500">*</span>
                  </label>
                  <DateInputDMY
                    value={poDate}
                    onChange={setPoDate}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Expected Delivery Date
                  </label>
                  <DateInputDMY
                    value={expectedDeliveryDate}
                    onChange={setExpectedDeliveryDate}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Supplier Ledger Type</label>
                  <div className="flex items-center gap-1 rounded-xl bg-white border border-slate-200 p-1">
                    <button
                      type="button"
                      onClick={() => setSupplierScope('local')}
                      className={`flex-1 py-2 rounded-lg text-xs font-bold cursor-pointer transition ${
                        supplierScope === 'local' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Local
                    </button>
                    <button
                      type="button"
                      onClick={() => setSupplierScope('export')}
                      className={`flex-1 py-2 rounded-lg text-xs font-bold cursor-pointer transition ${
                        supplierScope === 'export' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Export
                    </button>
                  </div>
                </div>
              </div>

              <div className="max-w-xl relative z-20">
                <SearchablePartyDropdown
                  label="Supplier / Vendor"
                  required
                  ledgerFilter="all"
                  defaultCreateScope={supplierScope}
                  defaultCreateCategory="supplier"
                  allowCreateNew={true}
                  value={supplierName}
                  placeholder="Search supplier or click + Add New..."
                  onChangeName={name => {
                    setSupplierName(name);
                    setSupplierId('');
                    if (formError) setFormError('');
                  }}
                  onClearSelection={() => {
                    setSupplierName('');
                    setSupplierId('');
                  }}
                  onSelectParty={res => {
                    setSupplierName(res.name);
                    setSupplierId(res.partyId || '');
                    if (res.ledgerScope === 'local' || res.ledgerScope === 'export') {
                      setSupplierScope(res.ledgerScope);
                    }
                    if (formError) setFormError('');
                  }}
                />
              </div>
            </div>

            {/* Items Table */}
            <div className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50/40">
              <div className="px-4 py-3 bg-slate-100/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <PackageOpen className="w-4 h-4 text-blue-600" />
                  <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                    Order Items ({formItems.length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setFormItems(prev => [...prev, createEmptyMaterialPOItem()])}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Item Row</span>
                </button>
              </div>

              <DragScrollDiv className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-white text-[11px] font-black uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-3 w-36">Category</th>
                      <th className="py-2.5 px-3">Item Name &amp; Specification *</th>
                      <th className="py-2.5 px-3 w-36">Unit</th>
                      <th className="py-2.5 px-3 w-24 text-right">Qty *</th>
                      <th className="py-2.5 px-3 w-28 text-right">Rate (Rs.) *</th>
                      <th className="py-2.5 px-3 w-32 text-right">Amount</th>
                      <th className="py-2.5 px-2 w-12 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {formItems.map((row, idx) => {
                      const rowAmount = roundMoney((Number(row.qtyOrdered) || 0) * (Number(row.rate) || 0));
                      const isLockedRow = (row.qtyReceived || 0) > 0;
                      return (
                        <tr key={row.id}>
                          <td className="p-2">
                            <select
                              value={row.category}
                              onChange={e => handleItemChange(idx, 'category', e.target.value)}
                              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-900 bg-white focus:outline-none focus:border-blue-500"
                            >
                              {MATERIAL_PO_CATEGORIES.map(cat => (
                                <option key={cat} value={cat}>{cat}</option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              list="material-po-suggestions"
                              value={row.name}
                              onChange={e => handleItemChange(idx, 'name', e.target.value)}
                              placeholder={getItemPlaceholder(row.category)}
                              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-blue-500"
                            />
                            {isLockedRow && (
                              <span className="text-[10px] font-bold text-blue-700 mt-0.5 block">
                                Already received: {formatQty(row.qtyReceived)} {row.unit}
                              </span>
                            )}
                          </td>
                          <td className="p-2">
                            <select
                              value={row.unit}
                              onChange={e => handleItemChange(idx, 'unit', e.target.value)}
                              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-900 bg-white focus:outline-none focus:border-blue-500"
                            >
                              {MATERIAL_PO_UNITS.map(u => (
                                <option key={u} value={u}>{u}</option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={row.qtyReceived || 0}
                              step="any"
                              value={row.qtyOrdered || ''}
                              onChange={e => handleItemChange(idx, 'qtyOrdered', e.target.value)}
                              placeholder="0"
                              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-mono font-bold text-right text-slate-900 focus:outline-none focus:border-blue-500"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={row.rate || ''}
                              onChange={e => handleItemChange(idx, 'rate', e.target.value)}
                              placeholder="0"
                              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-mono font-bold text-right text-slate-900 focus:outline-none focus:border-blue-500"
                            />
                          </td>
                          <td className="p-2 text-right font-mono font-black text-xs text-slate-900 whitespace-nowrap">
                            {formatCurrency(rowAmount, currency)}
                          </td>
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              disabled={formItems.length <= 1 || isLockedRow}
                              onClick={() => setFormItems(prev => prev.filter((_, i) => i !== idx))}
                              title={isLockedRow ? 'Cannot remove item with received material' : 'Remove item row'}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-30 cursor-pointer"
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
              <datalist id="material-po-suggestions">
                {itemSuggestions.map(s => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            {/* Totals & Notes */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Advance Payment Given (Rs.) — Optional
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={advancePaid}
                    onChange={e => setAdvancePaid(e.target.value)}
                    placeholder="0"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-500"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    When PO is confirmed, this advance posts once to the supplier ledger as payment given (no duplicates on edit).
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Notes / Instructions</label>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    placeholder="Quality requirements, packing instructions, delivery contact..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-800 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-bold text-slate-600">Subtotal</span>
                  <span className="font-mono font-black text-slate-900">{formatCurrency(formTotals.subtotal, currency)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <label className="font-bold text-slate-600">Discount (Rs.)</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={discount}
                    onChange={e => setDiscount(e.target.value)}
                    className="w-32 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-right font-mono font-bold text-sm"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <label className="font-bold text-slate-600">Delivery / Transport Charges (Rs.)</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={deliveryCharges}
                    onChange={e => setDeliveryCharges(e.target.value)}
                    className="w-32 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-right font-mono font-bold text-sm"
                  />
                </div>
                <div className="pt-2.5 border-t border-slate-300 flex items-center justify-between">
                  <span className="text-sm font-black uppercase text-slate-900">Grand Total</span>
                  <span className="text-xl font-black font-mono text-blue-700">
                    {formatCurrency(formTotals.grandTotal, currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="font-bold text-slate-500">Advance Paid</span>
                  <span className="font-mono font-bold text-emerald-700">
                    {formatCurrency(formTotals.advancePaid, currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-500">Remaining PO Balance</span>
                  <span className="font-mono font-black text-slate-800">
                    {formatCurrency(formTotals.balance, currency)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Fixed Bottom Action Footer */}
          <div className="shrink-0 px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-white space-y-2.5">
            {formError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              disabled={isSavingPO}
              onClick={handleClosePOFormModal}
              className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-bold text-slate-700 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              {!hasReceivedAny && (
                <button
                  type="button"
                  disabled={isSavingPO}
                  onClick={() => void handleSavePO('Draft')}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-xs sm:text-sm font-bold text-slate-800 cursor-pointer disabled:opacity-50"
                >
                  Save as Draft
                </button>
              )}
              <button
                type="button"
                disabled={isSavingPO}
                onClick={() => void handleSavePO('Confirm')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-black shadow-md shadow-blue-600/20 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isSavingPO ? 'Saving...' : editingPoId ? 'Update / Confirm PO' : 'Save / Confirm PO'}</span>
              </button>
            </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // =========================================================================
  // VIEW 3: PO DETAIL SCREEN
  // =========================================================================
  if (activeView === 'detail' && selectedEntry) {
    const { po, poReceipts, snap } = selectedEntry;
    const supplierParty = po.supplierId ? parties.find(p => p.id === po.supplierId) : undefined;
    const canReceive = snap.status !== 'Cancelled' && snap.status !== 'Completed' && snap.totalPendingQty > 0.0001;
    const canCloseShort = (snap.status === 'Pending' || snap.status === 'Partially Received') && snap.totalPendingQty > 0.0001;
    const canCancel = snap.status !== 'Cancelled' && snap.status !== 'Completed';
    const payable = snap.payableForPO;

    return (
      <div className="space-y-5 pb-12">
        {/* Header Card */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedPoId(null);
                  setActiveView('list');
                }}
                className="p-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer shrink-0"
                title="Back to PO Orders"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-black font-mono text-slate-900">{po.poNo}</h1>
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${getMaterialPOStatusBadgeClass(snap.status)}`}>
                    {getMaterialPOStatusLabel(snap.status)}
                  </span>
                  {po.isClosedShort && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                      Closed Short
                    </span>
                  )}
                </div>
                <p className="text-sm font-bold text-slate-800 mt-1">{po.supplierName}</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 mt-1">
                  <span>PO Date: <strong className="text-slate-800">{formatDate(po.poDate)}</strong></span>
                  <span>Expected Delivery: <strong className="text-slate-800">{po.expectedDeliveryDate ? formatDate(po.expectedDeliveryDate) : '-'}</strong></span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {snap.status !== 'Cancelled' && (
                <button
                  type="button"
                  onClick={() => handleOpenEditPO(po, poReceipts)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit PO</span>
                </button>
              )}
              {canReceive && (
                <button
                  type="button"
                  onClick={() => handleOpenReceiveModal(po, poReceipts)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-sm cursor-pointer"
                >
                  <PackageCheck className="w-4 h-4" />
                  <span>Receive Material</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  openMaterialPOPdf(
                    {
                      ...po,
                      items: snap.items,
                      subtotal: snap.subtotal,
                      grandTotal: snap.grandTotal,
                      receivedValue: snap.receivedValue,
                      pendingValue: snap.pendingValue,
                      status: snap.status
                    },
                    supplierParty,
                    settings
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-bold text-blue-700 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / PDF</span>
              </button>
              {canCloseShort && (
                <button
                  type="button"
                  onClick={() => {
                    setCloseShortReason('');
                    setIsCloseShortModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-bold text-amber-800 cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Close PO Short</span>
                </button>
              )}
              {canCancel && (
                <button
                  type="button"
                  onClick={() => {
                    setCancelReason('');
                    setIsCancelModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Cancel PO</span>
                </button>
              )}
              {canDeleteRecords && snap.totalReceivedQty <= 0 && (
                <button
                  type="button"
                  onClick={() => setPoPendingDelete(po)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-xs font-bold text-rose-600 cursor-pointer"
                  title="Delete PO (only allowed before any material is received)"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </div>
          </div>

          {po.cancelReason && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800">
              Cancellation Reason: {po.cancelReason}
            </div>
          )}
          {po.closeShortReason && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-900">
              Closed Short Reason: {po.closeShortReason}
            </div>
          )}

          {/* Summary Totals Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">PO Total</span>
              <span className="text-base font-black font-mono text-slate-900">
                {formatCurrency(snap.grandTotal, currency)}
              </span>
            </div>
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
              <span className="text-[10px] font-bold uppercase text-emerald-700 block">Received Value</span>
              <span className="text-base font-black font-mono text-emerald-800">
                {formatCurrency(snap.receivedValue, currency)}
              </span>
            </div>
            <div className="rounded-xl bg-orange-50 border border-orange-200 p-3">
              <span className="text-[10px] font-bold uppercase text-orange-700 block">Pending Value</span>
              <span className="text-base font-black font-mono text-orange-800">
                {formatCurrency(snap.pendingValue, currency)}
              </span>
            </div>
            <div className="rounded-xl bg-blue-50 border border-blue-200 p-3">
              <span className="text-[10px] font-bold uppercase text-blue-700 block">Advance Paid</span>
              <span className="text-base font-black font-mono text-blue-800">
                {formatCurrency(po.advancePaid || 0, currency)}
              </span>
            </div>
            <div className={`rounded-xl border p-3 ${
              payable > 0.005
                ? 'bg-green-50 border-green-200'
                : payable < -0.005
                  ? 'bg-red-50 border-red-200'
                  : 'bg-slate-50 border-slate-200'
            }`}>
              <span className="text-[10px] font-bold uppercase text-slate-600 block">
                Supplier Payable (This PO)
              </span>
              <span className={`text-base font-black font-mono ${
                payable > 0.005 ? 'text-[#16A34A]' : payable < -0.005 ? 'text-[#DC2626]' : 'text-slate-600'
              }`}>
                {formatCurrency(Math.abs(payable), currency)}
              </span>
              <span className={`text-[10px] font-bold block ${
                payable > 0.005 ? 'text-[#16A34A]' : payable < -0.005 ? 'text-[#DC2626]' : 'text-slate-500'
              }`}>
                {payable > 0.005 ? 'You Will Give' : payable < -0.005 ? 'Advance Remaining' : 'Settled'}
              </span>
            </div>
          </div>

          {po.notes && (
            <p className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3.5 py-2 border border-slate-200">
              <strong className="text-slate-800">Notes:</strong> {po.notes}
            </p>
          )}
        </div>

        {/* Items Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100">
            <h2 className="text-sm sm:text-base font-black text-slate-900">PO Items Breakdown</h2>
          </div>
          <DragScrollDiv className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 px-3 text-center w-10">#</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Item &amp; Specification</th>
                  <th className="py-3 px-3 text-center">Unit</th>
                  <th className="py-3 px-3 text-right">Ordered</th>
                  <th className="py-3 px-3 text-right">Received</th>
                  <th className="py-3 px-3 text-right">Rejected</th>
                  <th className="py-3 px-3 text-right">Pending</th>
                  <th className="py-3 px-3 text-right">Rate</th>
                  <th className="py-3 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {snap.items.map((item, idx) => {
                  const pendingQty = computeItemPendingQty(item);
                  return (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-3 px-3 text-center font-mono">{idx + 1}</td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                          {item.category}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900">
                        {item.name}
                        {item.qtyCancelledShort > 0 && (
                          <span className="block text-[10px] font-bold text-amber-700">
                            Closed short: {formatQty(item.qtyCancelledShort)} {item.unit} cancelled
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center">{item.unit}</td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">{formatQty(item.qtyOrdered)}</td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700">{formatQty(item.qtyReceived)}</td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-rose-600">{item.qtyRejected > 0 ? formatQty(item.qtyRejected) : '-'}</td>
                      <td className="py-3 px-3 text-right font-mono font-black text-orange-600">{formatQty(pendingQty)}</td>
                      <td className="py-3 px-3 text-right font-mono">{formatCurrency(item.rate, currency)}</td>
                      <td className="py-3 px-3 text-right font-mono font-black text-slate-900">{formatCurrency(item.amount, currency)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-50 border-t border-slate-200 text-xs font-black">
                <tr>
                  <td colSpan={9} className="py-2 px-3 text-right text-slate-600">Subtotal</td>
                  <td className="py-2 px-3 text-right font-mono text-slate-900">{formatCurrency(snap.subtotal, currency)}</td>
                </tr>
                {po.discount > 0 && (
                  <tr>
                    <td colSpan={9} className="py-1.5 px-3 text-right text-rose-600">Discount</td>
                    <td className="py-1.5 px-3 text-right font-mono text-rose-600">- {formatCurrency(po.discount, currency)}</td>
                  </tr>
                )}
                {po.deliveryCharges > 0 && (
                  <tr>
                    <td colSpan={9} className="py-1.5 px-3 text-right text-slate-600">Delivery / Transport Charges</td>
                    <td className="py-1.5 px-3 text-right font-mono text-slate-900">{formatCurrency(po.deliveryCharges, currency)}</td>
                  </tr>
                )}
                <tr className="border-t border-slate-300 bg-blue-50/70">
                  <td colSpan={9} className="py-2.5 px-3 text-right text-blue-900 uppercase">Grand Total</td>
                  <td className="py-2.5 px-3 text-right font-mono text-sm text-blue-900">{formatCurrency(snap.grandTotal, currency)}</td>
                </tr>
              </tfoot>
            </table>
          </DragScrollDiv>
        </div>

        {/* Receiving History */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900">
                Receiving History ({poReceipts.length})
              </h2>
              <p className="text-xs text-slate-500">
                Deleting a wrong receiving entry reverses stock and supplier ledger automatically.
              </p>
            </div>
          </div>
          {poReceipts.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-xs font-semibold">
              No material received yet for this PO.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {poReceipts.map(receipt => (
                <div key={receipt.id} className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-black text-slate-900">
                        {formatDate(receipt.receivedDate)}
                      </span>
                      {receipt.billNo && (
                        <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800 font-mono font-bold text-[11px]">
                          Bill: {receipt.billNo}
                        </span>
                      )}
                      <span className="font-mono font-black text-emerald-700">
                        +{formatCurrency(receipt.totalReceivedValue, currency)}
                      </span>
                      {receipt.totalRejectedQty > 0 && (
                        <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 font-bold text-[10px]">
                          Rejected: {formatQty(receipt.totalRejectedQty)} (not billed/stocked)
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs text-slate-700">
                      {receipt.items.map((ri, i) => (
                        <span key={`${receipt.id}-${i}`} className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1 text-[11px]">
                          <strong>{ri.name}:</strong>{' '}
                          <span className="text-emerald-700 font-bold">{formatQty(ri.receivedQty)} {ri.unit} received</span>
                          {ri.rejectedQty > 0 && (
                            <span className="text-rose-600 font-bold"> · {formatQty(ri.rejectedQty)} rejected</span>
                          )}
                        </span>
                      ))}
                    </div>
                    {receipt.remarks && (
                      <p className="text-xs text-slate-500 italic">{receipt.remarks}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setReceiptPendingDelete(receipt)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Receive Material Modal */}
        {isReceiveModalOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isSavingReceive) setIsReceiveModalOpen(false);
            }}
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
            >
              <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between">
                <div>
                  <h3 className="text-base font-black">Receive Material — {po.poNo}</h3>
                  <p className="text-xs text-emerald-100">{po.supplierName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsReceiveModalOpen(false)}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
                {receiveError && (
                  <div className="flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{receiveError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Received Date *</label>
                    <DateInputDMY
                      value={receiveDate}
                      onChange={setReceiveDate}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Supplier Bill / Invoice No.</label>
                    <input
                      type="text"
                      value={receiveBillNo}
                      onChange={e => setReceiveBillNo(e.target.value)}
                      placeholder="e.g. INV-1024"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Remarks</label>
                    <input
                      type="text"
                      value={receiveRemarks}
                      onChange={e => setReceiveRemarks(e.target.value)}
                      placeholder="Delivery note / truck no."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                </div>

                <DragScrollDiv className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500">
                      <tr>
                        <th className="py-2.5 px-3">Item</th>
                        <th className="py-2.5 px-2 text-right">Pending</th>
                        <th className="py-2.5 px-2 text-right w-28">Receive Today</th>
                        <th className="py-2.5 px-2 text-right w-28">Rejected / Damaged</th>
                        <th className="py-2.5 px-3 text-right">Billed Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {snap.items.map(it => {
                        const pendingQty = computeItemPendingQty(it);
                        if (pendingQty <= 0.0001) return null;
                        const vals = receiveInputs[it.id] || { receiveQty: '', rejectedQty: '' };
                        const recNum = Math.max(0, Number(vals.receiveQty) || 0);
                        return (
                          <tr key={it.id}>
                            <td className="p-2.5">
                              <div className="font-bold text-slate-900">{it.name}</div>
                              <div className="text-[10px] text-slate-500">
                                {it.category} · Rate: {formatCurrency(it.rate, currency)} / {it.unit}
                              </div>
                            </td>
                            <td className="p-2 text-right font-mono font-black text-orange-600 whitespace-nowrap">
                              {formatQty(pendingQty)} {it.unit}
                            </td>
                            <td className="p-2">
                              <input
                                type="number"
                                min={0}
                                max={pendingQty}
                                step="any"
                                value={vals.receiveQty}
                                onChange={e => {
                                  setReceiveError('');
                                  setReceiveInputs(prev => ({
                                    ...prev,
                                    [it.id]: { ...vals, receiveQty: e.target.value }
                                  }));
                                }}
                                placeholder="0"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 text-right font-mono font-bold text-xs focus:outline-none focus:border-emerald-600"
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={vals.rejectedQty}
                                onChange={e => {
                                  setReceiveError('');
                                  setReceiveInputs(prev => ({
                                    ...prev,
                                    [it.id]: { ...vals, rejectedQty: e.target.value }
                                  }));
                                }}
                                placeholder="0"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-rose-200 text-right font-mono font-bold text-xs focus:outline-none focus:border-rose-500"
                              />
                            </td>
                            <td className="p-2.5 text-right font-mono font-black text-emerald-700 whitespace-nowrap">
                              {formatCurrency(roundMoney(recNum * it.rate), currency)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </DragScrollDiv>
                <p className="text-[11px] text-slate-500">
                  Rejected / damaged quantities are recorded for reference only — they are <strong>not</strong> added to stock and <strong>not</strong> billed to the supplier ledger.
                </p>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-bold text-slate-700">
                  Total Adding to Stock &amp; Supplier Ledger:{' '}
                  <span className="font-mono font-black text-emerald-700 text-sm">
                    {formatCurrency(
                      snap.items.reduce((sum, it) => {
                        const rec = Math.max(0, Number(receiveInputs[it.id]?.receiveQty) || 0);
                        return sum + rec * it.rate;
                      }, 0),
                      currency
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isSavingReceive}
                    onClick={() => setIsReceiveModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isSavingReceive}
                    onClick={() => void handleConfirmReceive()}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isSavingReceive ? 'Saving...' : 'Confirm Receive'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Close Short Modal */}
        {isCloseShortModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-5 space-y-4">
              <h3 className="text-base font-black text-slate-900">Close PO Short — {po.poNo}</h3>
              <p className="text-xs text-slate-600">
                Remaining pending quantities will be marked cancelled. Existing received stock and ledger entries stay untouched.
              </p>
              <textarea
                rows={3}
                value={closeShortReason}
                onChange={e => setCloseShortReason(e.target.value)}
                placeholder="Reason (e.g., supplier out of stock for remaining cones)..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCloseShortModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmCloseShort()}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer"
                >
                  Confirm Close Short
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Cancel PO Modal */}
        {isCancelModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-5 space-y-4">
              <h3 className="text-base font-black text-rose-700">Cancel PO — {po.poNo}</h3>
              <p className="text-xs text-slate-600">
                Enter a reason to cancel this Purchase Order. Any already-received material entries remain recorded for audit.
              </p>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                placeholder="Cancellation reason..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCancelModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmCancelPO()}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer"
                >
                  Confirm Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        <ActionConfirmModal
          isOpen={Boolean(receiptPendingDelete)}
          mode="confirm"
          title="Delete Receiving Entry"
          message="This will remove the receiving entry, subtract the accepted quantity from material stock, and reverse the supplier ledger payable."
          confirmText="Delete & Reverse"
          onConfirm={handleConfirmDeleteReceipt}
          onClose={() => setReceiptPendingDelete(null)}
        />

        {renderDeletePOModal()}

        {renderPOFormModal()}
      </div>
    );
  }

  // =========================================================================
  // VIEW 1: PO ORDERS LIST SCREEN
  // =========================================================================
  return (
    <div className="space-y-5 pb-12">
      {/* Summary Header */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-orange-200 bg-orange-50/80 p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-orange-800 block">Total Pending POs</span>
          <span className="text-2xl font-black font-mono text-orange-700 mt-1 block">{summaryStats.pendingCount}</span>
          <span className="text-[11px] text-orange-800/70">Pending &amp; Partially Received</span>
        </div>
        <div className="rounded-2xl border border-blue-200 bg-blue-50/80 p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 block">Total Pending Amount</span>
          <span className="text-2xl font-black font-mono text-blue-700 mt-1 block">
            {formatCurrency(summaryStats.totalPendingAmount, currency)}
          </span>
          <span className="text-[11px] text-blue-800/70">Value of items yet to arrive</span>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 block">POs Due This Week</span>
          <span className="text-2xl font-black font-mono text-amber-700 mt-1 block">{summaryStats.dueThisWeekCount}</span>
          <span className="text-[11px] text-amber-800/70">Due within 7 days or overdue</span>
        </div>
      </div>

      {/* Controls Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-blue-600" />
              <span>Supplier PO Orders</span>
            </h1>
            <p className="text-xs text-slate-500">
              Purchase orders for raw leather, thread, needles, lining, foam, packing &amp; materials
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPendingReportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-800 text-xs font-bold cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>Pending Material</span>
            </button>
            <button
              type="button"
              onClick={handleOpenNewPO}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-md shadow-blue-600/20 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New PO</span>
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="search"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search by PO number, supplier name, or item name..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {(['ALL', 'Pending', 'Partially Received', 'Completed', 'Cancelled'] as FilterTab[]).map(tab => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`rounded-full px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                statusFilter === tab
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab === 'ALL' ? 'All' : tab} ({statusCounts[tab]})
            </button>
          ))}
        </div>
      </div>

      {/* PO Cards Grid */}
      {isLoadingData ? (
        <div className="p-10 text-center text-sm font-semibold text-slate-500 bg-white rounded-2xl border border-slate-200">
          Loading PO Orders...
        </div>
      ) : filteredPOs.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 text-slate-400 space-y-2">
          <ClipboardList className="w-10 h-10 mx-auto opacity-30" />
          <p className="text-sm font-bold text-slate-600">No PO orders found</p>
          <p className="text-xs">Click &quot;+ New PO&quot; above to create your first supplier purchase order.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredPOs.map(({ po, snap }) => {
            const overdue =
              (snap.status === 'Pending' || snap.status === 'Partially Received') &&
              isPOOverdue(po.expectedDeliveryDate, today);
            return (
              <div
                key={po.id}
                onClick={() => {
                  setSelectedPoId(po.id);
                  setActiveView('detail');
                }}
                className={`relative bg-white rounded-2xl border border-slate-200 hover:border-blue-400 hover:shadow-md p-4 transition cursor-pointer flex flex-col justify-between gap-3 ${openCardMenuPoId === po.id ? 'z-20' : ''}`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-base text-slate-900">{po.poNo}</span>
                        {overdue && (
                          <span className="text-[10px] font-black text-rose-600 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5">
                            Overdue
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-blue-800 truncate">{po.supplierName}</h3>
                    </div>
                    <div className="flex items-start gap-1.5 shrink-0">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${getMaterialPOStatusBadgeClass(snap.status)}`}>
                        {getMaterialPOStatusLabel(snap.status)}
                      </span>
                      <div className="relative" data-po-card-menu>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setOpenCardMenuPoId(prev => (prev === po.id ? null : po.id));
                          }}
                          aria-label={`More actions for ${po.poNo}`}
                          title="Edit or Delete PO"
                          className="p-1 -mt-0.5 -mr-1 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                        {openCardMenuPoId === po.id && (
                          <div
                            onClick={e => e.stopPropagation()}
                            className="absolute right-0 top-full mt-1 w-36 bg-white rounded-xl border border-slate-200 shadow-lg py-1 z-30"
                          >
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setOpenCardMenuPoId(null);
                                handleOpenEditPO(po, receipts.filter(r => r.poId === po.id));
                              }}
                              className="w-full px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5 text-blue-600" />
                              <span>Edit PO</span>
                            </button>
                            {canDeleteRecords && (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  setOpenCardMenuPoId(null);
                                  setPoPendingDelete(po);
                                }}
                                className="w-full px-3 py-2 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete PO</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      PO: <strong className="text-slate-700">{formatDate(po.poDate)}</strong>
                    </span>
                    <span>
                      Due: <strong className={overdue ? 'text-rose-600' : 'text-slate-700'}>
                        {po.expectedDeliveryDate ? formatDate(po.expectedDeliveryDate) : '-'}
                      </strong>
                    </span>
                    <span>
                      Items: <strong className="text-slate-700">{(po.items || []).length}</strong>
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-xs">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Total</span>
                    <span className="font-mono font-black text-slate-900">{formatCurrency(snap.grandTotal, currency)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-emerald-600 block">Received</span>
                    <span className="font-mono font-black text-emerald-700">{formatCurrency(snap.receivedValue, currency)}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-bold uppercase text-orange-600 block">Pending</span>
                    <span className="font-mono font-black text-orange-700">{formatCurrency(snap.pendingValue, currency)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pending Material Report Modal */}
      {isPendingReportOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setIsPendingReportOpen(false);
          }}
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 bg-blue-700 text-white flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-black">Pending Material Report</h3>
                <p className="text-xs text-blue-100">Grouped by supplier for follow-up</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openPendingMaterialReportPdf(pendingMaterialGroups, settings)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-xs font-black cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsPendingReportOpen(false)}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
              {pendingMaterialGroups.length === 0 ? (
                <div className="p-10 text-center text-slate-400 text-sm font-semibold">
                  No pending material items. All POs are completed!
                </div>
              ) : (
                pendingMaterialGroups.map(group => (
                  <div key={`${group.supplierId}-${group.supplierName}`} className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-4 py-2.5 bg-blue-50 border-b border-blue-100 flex items-center justify-between">
                      <span className="font-black text-sm text-blue-950">{group.supplierName}</span>
                      <span className="font-mono font-black text-xs text-orange-700">
                        Pending Value: {formatCurrency(group.totalPendingValue, currency)}
                      </span>
                    </div>
                    <DragScrollDiv className="overflow-x-auto">
                      <table className="w-full min-w-[600px] text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500">
                          <tr>
                            <th className="py-2 px-3">PO No.</th>
                            <th className="py-2 px-3">Category</th>
                            <th className="py-2 px-3">Item &amp; Spec</th>
                            <th className="py-2 px-3 text-right">Pending Qty</th>
                            <th className="py-2 px-3 text-center">Expected Date</th>
                            <th className="py-2 px-3 text-right">Pending Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {group.items.map((it, idx) => (
                            <tr key={`${it.poId}-${idx}`}>
                              <td className="py-2 px-3 font-mono font-bold text-blue-700">{it.poNo}</td>
                              <td className="py-2 px-3">{it.category}</td>
                              <td className="py-2 px-3 font-bold text-slate-900">{it.itemName}</td>
                              <td className="py-2 px-3 text-right font-mono font-black text-orange-600">
                                {formatQty(it.qtyPending)} {it.unit}
                              </td>
                              <td className="py-2 px-3 text-center font-mono">
                                {it.expectedDeliveryDate ? formatDate(it.expectedDeliveryDate) : '-'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-bold">
                                {formatCurrency(it.pendingValue, currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </DragScrollDiv>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {renderDeletePOModal()}

      {renderPOFormModal()}
    </div>
  );
};
