import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  BookOpen,
  Search,
  Plus,
  Trash2,
  Edit,
  X,
  MessageCircle,
  AlertCircle,
  ArrowLeft,
  Lock,
  Unlock,
  Globe2,
  Building2,
  FileText,
  Printer,
  Eye,
  EyeOff,
  CheckCircle2,
  Loader2,
  ArrowDownLeft
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate } from '../utils/factoryFormatters';
import { ExportBill, Party, PartyType } from '../types/factory';
import { PrivateKeyDeleteModal } from '../components/common/PrivateKeyDeleteModal';

const EXPORT_INACTIVITY_MS = 10 * 60 * 1000; // 10 minutes

export const KhataPage: React.FC = () => {
  const {
    parties,
    partyTransactions,
    exportBills = [],
    orders = [],
    addParty,
    updateParty,
    deleteParty,
    addExportBill,
    addExportPayment,
    settings,
    showToast
  } = useFactory();

  // Top-level Ledger Mode: Home (2 cards) -> Local Ledger -> Export Ledger (Protected)
  const [ledgerMode, setLedgerMode] = useState<'home' | 'local' | 'export'>('home');

  // Export Privacy Lock State
  const [isExportUnlocked, setIsExportUnlocked] = useState(false);
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [adminKeyInput, setAdminKeyInput] = useState('');
  const [showAdminKey, setShowAdminKey] = useState(false);
  const [keyError, setKeyError] = useState('');
  const lastActivityRef = useRef<number>(Date.now());

  // Local Ledger State
  const [activeTab, setActiveTab] = useState<'all' | 'customer' | 'supplier' | 'cutter_maker'>('all');
  const [search, setSearch] = useState('');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [selectedPartyForLedger, setSelectedPartyForLedger] = useState<Party | null>(null);
  const [partyToDelete, setPartyToDelete] = useState<Party | null>(null);

  // Local Party Form States
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [type, setType] = useState<PartyType>('customer');
  const [openingBalance, setOpeningBalance] = useState('0');

  // Export Ledger State
  const [exportTab, setExportTab] = useState<'party' | 'bill'>('party');
  const [exportSearch, setExportSearch] = useState('');
  const [selectedExportPartyId, setSelectedExportPartyId] = useState<string | null>(null);
  const [selectedBillDetail, setSelectedBillDetail] = useState<ExportBill | null>(null);

  // Export Bill Filters
  const [billFilterCompanyId, setBillFilterCompanyId] = useState('all');
  const [billFilterDateFrom, setBillFilterDateFrom] = useState('');
  const [billFilterDateTo, setBillFilterDateTo] = useState('');
  const [billFilterStatus, setBillFilterStatus] = useState<'all' | 'paid' | 'unpaid'>('all');

  // Export Add Company Modal
  const [isAddExportCompanyOpen, setIsAddExportCompanyOpen] = useState(false);
  const [expCompName, setExpCompName] = useState('');
  const [expCompPhone, setExpCompPhone] = useState('');
  const [expCompAddress, setExpCompAddress] = useState('');
  const [expCompOpening, setExpCompOpening] = useState('0');

  // Export Add Bill Modal
  const [isAddExportBillOpen, setIsAddExportBillOpen] = useState(false);
  const [billCompanyId, setBillCompanyId] = useState('');
  const [billNoInput, setBillNoInput] = useState('');
  const [billDateInput, setBillDateInput] = useState(new Date().toISOString().slice(0, 10));
  const [billOrderNoInput, setBillOrderNoInput] = useState('');
  const [billOrderIdInput, setBillOrderIdInput] = useState('');
  const [billPairsInput, setBillPairsInput] = useState('');
  const [billAmountInput, setBillAmountInput] = useState('');
  const [billDescInput, setBillDescInput] = useState('');
  const [billMarkPaid, setBillMarkPaid] = useState(false);
  const [isSavingExportBill, setIsSavingExportBill] = useState(false);

  // Export Add Payment Modal
  const [isAddExportPaymentOpen, setIsAddExportPaymentOpen] = useState(false);
  const [payCompanyId, setPayCompanyId] = useState('');
  const [payBillId, setPayBillId] = useState('');
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payDateInput, setPayDateInput] = useState(new Date().toISOString().slice(0, 10));
  const [payDescInput, setPayDescInput] = useState('');
  const [isSavingExportPayment, setIsSavingExportPayment] = useState(false);

  // Print Document Payload
  const [printDoc, setPrintDoc] = useState<
    | { kind: 'ledger'; party: Party }
    | { kind: 'bill'; bill: ExportBill }
    | null
  >(null);

  // Separate Local vs Export parties strictly (never mixed)
  const localParties = useMemo(
    () =>
      parties.filter(p =>
        p.ledgerScope ? p.ledgerScope === 'local' : p.type !== 'buyer'
      ),
    [parties]
  );

  const exportParties = useMemo(
    () =>
      parties.filter(p =>
        p.ledgerScope ? p.ledgerScope === 'export' : p.type === 'buyer'
      ),
    [parties]
  );

  // Auto-lock Export Ledger after 10 minutes of inactivity
  useEffect(() => {
    if (!isExportUnlocked) return;

    lastActivityRef.current = Date.now();
    const touch = () => {
      lastActivityRef.current = Date.now();
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach(ev => window.addEventListener(ev, touch, { passive: true }));

    const timer = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= EXPORT_INACTIVITY_MS) {
        setIsExportUnlocked(false);
        setSelectedExportPartyId(null);
        setSelectedBillDetail(null);
        setIsAddExportCompanyOpen(false);
        setIsAddExportBillOpen(false);
        setIsAddExportPaymentOpen(false);
        setLedgerMode(prev => (prev === 'export' ? 'home' : prev));
        showToast('Export Ledger auto-locked after 10 minutes of inactivity', 'error');
      }
    }, 10000);

    return () => {
      events.forEach(ev => window.removeEventListener(ev, touch));
      window.clearInterval(timer);
    };
  }, [isExportUnlocked, showToast]);

  // Close open modals on Escape key
  useEffect(() => {
    const hasModal =
      isAddOpen ||
      selectedPartyForLedger ||
      isKeyModalOpen ||
      selectedExportPartyId ||
      selectedBillDetail ||
      isAddExportCompanyOpen ||
      isAddExportBillOpen ||
      isAddExportPaymentOpen;
    if (!hasModal) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddOpen(false);
        setSelectedPartyForLedger(null);
        setIsKeyModalOpen(false);
        setSelectedExportPartyId(null);
        setSelectedBillDetail(null);
        setIsAddExportCompanyOpen(false);
        setIsAddExportBillOpen(false);
        setIsAddExportPaymentOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isAddOpen,
    selectedPartyForLedger,
    isKeyModalOpen,
    selectedExportPartyId,
    selectedBillDetail,
    isAddExportCompanyOpen,
    isAddExportBillOpen,
    isAddExportPaymentOpen
  ]);

  // Local Totals (Strictly Local Only)
  const localReceivable = localParties
    .filter(p => p.currentBalance > 0)
    .reduce((s, p) => s + p.currentBalance, 0);
  const localPayable = localParties
    .filter(p => p.currentBalance < 0)
    .reduce((s, p) => s + Math.abs(p.currentBalance), 0);
  const localNetBalance = localReceivable - localPayable;

  // Export Totals (Strictly Export Only — never mixed with Local)
  const exportMetrics = useMemo(() => {
    const exportPartyIds = new Set(exportParties.map(p => p.id));
    const exportTxs = partyTransactions.filter(
      t => t.ledgerScope === 'export' || exportPartyIds.has(t.partyId)
    );
    const totalBilled =
      exportBills.reduce((s, b) => s + (Number(b.billAmount) || 0), 0) +
      exportTxs
        .filter(t => t.type === 'debit' && t.referenceType !== 'export_bill')
        .reduce((s, t) => s + (Number(t.amount) || 0), 0) +
      exportParties.reduce((s, p) => s + Math.max(0, Number(p.openingBalance) || 0), 0);
    const totalReceived = exportTxs
      .filter(t => t.type === 'credit')
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const balanceDue = exportParties.reduce((s, p) => s + (Number(p.currentBalance) || 0), 0);
    return { totalBilled, totalReceived, balanceDue };
  }, [exportParties, exportBills, partyTransactions]);

  const filteredLocalParties = localParties.filter(p => {
    if (activeTab === 'customer' && p.type !== 'customer') return false;
    if (activeTab === 'supplier' && p.type !== 'supplier') return false;
    if (activeTab === 'cutter_maker' && p.type !== 'cutter_maker') return false;

    if (search.trim()) {
      const q = search.toLowerCase();
      return p.name.toLowerCase().includes(q) || p.phone.toLowerCase().includes(q);
    }
    return true;
  });

  // Export Companies enriched with Total Bill / Total Received / Balance Due
  const exportCompanyRows = useMemo(() => {
    const q = exportSearch.trim().toLowerCase();
    return exportParties
      .filter(p => {
        if (!q) return true;
        return p.name.toLowerCase().includes(q) || (p.phone || '').toLowerCase().includes(q);
      })
      .map(p => {
        const compBills = exportBills.filter(b => b.partyId === p.id);
        const compTxs = partyTransactions.filter(t => t.partyId === p.id);
        const totalBill =
          compBills.reduce((s, b) => s + (Number(b.billAmount) || 0), 0) +
          compTxs
            .filter(t => t.type === 'debit' && t.referenceType !== 'export_bill')
            .reduce((s, t) => s + (Number(t.amount) || 0), 0) +
          Math.max(0, Number(p.openingBalance) || 0);
        const totalReceived = compTxs
          .filter(t => t.type === 'credit')
          .reduce((s, t) => s + (Number(t.amount) || 0), 0);
        return {
          party: p,
          billCount: compBills.length,
          totalBill,
          totalReceived,
          balanceDue: Number(p.currentBalance) || 0
        };
      });
  }, [exportParties, exportBills, partyTransactions, exportSearch]);

  const selectedExportParty = useMemo(
    () => exportParties.find(p => p.id === selectedExportPartyId) || null,
    [exportParties, selectedExportPartyId]
  );

  // Chronological Ledger Statement with Running Balance for selected Export Company
  const selectedExportLedgerRows = useMemo(() => {
    if (!selectedExportParty) return [];
    const opening = Number(selectedExportParty.openingBalance) || 0;
    const txs = partyTransactions
      .filter(t => t.partyId === selectedExportParty.id)
      .slice()
      .sort((a, b) => (a.date || a.createdAt).localeCompare(b.date || b.createdAt) || a.createdAt.localeCompare(b.createdAt));

    let running = opening;
    const rows: Array<{
      id: string;
      date: string;
      billNo: string;
      description: string;
      billAmount: number;
      paymentReceived: number;
      balance: number;
      isOpening?: boolean;
    }> = [];

    if (opening !== 0) {
      rows.push({
        id: 'opening-balance',
        date: selectedExportParty.createdAt?.slice(0, 10) || '-',
        billNo: '-',
        description: 'Opening Balance',
        billAmount: opening > 0 ? opening : 0,
        paymentReceived: opening < 0 ? Math.abs(opening) : 0,
        balance: running,
        isOpening: true
      });
    }

    txs.forEach(t => {
      const amt = Number(t.amount) || 0;
      const isBill = t.type === 'debit';
      running += isBill ? amt : -amt;
      rows.push({
        id: t.id,
        date: t.date,
        billNo: t.billNo || '-',
        description: t.description,
        billAmount: isBill ? amt : 0,
        paymentReceived: isBill ? 0 : amt,
        balance: running
      });
    });

    return rows;
  }, [selectedExportParty, partyTransactions]);

  const filteredExportBills = useMemo(() => {
    const q = exportSearch.trim().toLowerCase();
    return exportBills
      .filter(b => {
        if (billFilterCompanyId !== 'all' && b.partyId !== billFilterCompanyId) return false;
        if (billFilterStatus !== 'all' && b.status !== billFilterStatus) return false;
        if (billFilterDateFrom && b.date < billFilterDateFrom) return false;
        if (billFilterDateTo && b.date > billFilterDateTo) return false;
        if (q) {
          return (
            b.billNo.toLowerCase().includes(q) ||
            b.companyName.toLowerCase().includes(q) ||
            (b.orderNo || '').toLowerCase().includes(q) ||
            (b.description || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .slice()
      .sort((a, b) => (b.date || b.createdAt).localeCompare(a.date || a.createdAt));
  }, [exportBills, billFilterCompanyId, billFilterStatus, billFilterDateFrom, billFilterDateTo, exportSearch]);

  // Export Card Click Handler (Enforces Admin Key Privacy Lock)
  const handleOpenExportLedger = () => {
    if (isExportUnlocked) {
      lastActivityRef.current = Date.now();
      setLedgerMode('export');
      return;
    }
    setAdminKeyInput('');
    setShowAdminKey(false);
    setKeyError('');
    setIsKeyModalOpen(true);
  };

  const handleVerifyExportKey = (e: React.FormEvent) => {
    e.preventDefault();
    const expectedKey = (settings.exportLedgerKey || '1234').trim();
    if (adminKeyInput.trim() === expectedKey) {
      setKeyError('');
      setAdminKeyInput('');
      setIsKeyModalOpen(false);
      setIsExportUnlocked(true);
      lastActivityRef.current = Date.now();
      setLedgerMode('export');
      showToast('Export Ledger Unlocked');
    } else {
      setKeyError('Galat Key - Aap Export Ledger me nahi ja sakti');
    }
  };

  const handleLockExportLedger = () => {
    setIsExportUnlocked(false);
    setSelectedExportPartyId(null);
    setSelectedBillDetail(null);
    setLedgerMode('home');
    showToast('Export Ledger Locked');
  };

  // Local Party Handlers
  const handleOpenAddLocal = () => {
    setEditingParty(null);
    setName('');
    setPhone('');
    setAddress('');
    setType('customer');
    setOpeningBalance('0');
    setIsAddOpen(true);
  };

  const handleOpenEditLocal = (p: Party) => {
    setEditingParty(p);
    setName(p.name);
    setPhone(p.phone);
    setAddress(p.address || '');
    setType(p.type);
    setOpeningBalance(p.openingBalance.toString());
    setIsAddOpen(true);
  };

  const handleSubmitLocal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (editingParty) {
      updateParty(editingParty.id, {
        name,
        phone,
        address: address || undefined,
        type,
        ledgerScope: 'local'
      });
    } else {
      addParty({
        name,
        phone,
        address: address || undefined,
        type,
        ledgerScope: 'local',
        openingBalance: parseFloat(openingBalance) || 0
      });
    }

    setIsAddOpen(false);
  };

  const handleConfirmDeleteParty = async (reason?: string) => {
    if (!partyToDelete) return;
    await deleteParty(partyToDelete.id, { reason });
    if (selectedPartyForLedger?.id === partyToDelete.id) {
      setSelectedPartyForLedger(null);
    }
    if (selectedExportPartyId === partyToDelete.id) {
      setSelectedExportPartyId(null);
    }
    setPartyToDelete(null);
  };

  const openWhatsApp = (phoneStr: string, text: string) => {
    let clean = phoneStr.replace(/[^0-9]/g, '');
    if (clean.startsWith('0')) clean = '92' + clean.substring(1);
    const url = `https://wa.me/${clean}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  // Export Handlers
  const getNextExportBillNo = () => {
    let maxNum = 0;
    exportBills.forEach(b => {
      const m = (b.billNo || '').match(/(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return `EXP-${String(maxNum + 1).padStart(3, '0')}`;
  };

  const handleOpenAddExportCompany = () => {
    setExpCompName('');
    setExpCompPhone('');
    setExpCompAddress('');
    setExpCompOpening('0');
    setIsAddExportCompanyOpen(true);
  };

  const handleSubmitExportCompany = (e: React.FormEvent) => {
    e.preventDefault();
    if (!expCompName.trim()) return;
    addParty({
      name: expCompName.trim(),
      phone: expCompPhone.trim(),
      address: expCompAddress.trim() || undefined,
      type: 'buyer',
      ledgerScope: 'export',
      openingBalance: parseFloat(expCompOpening) || 0
    });
    setIsAddExportCompanyOpen(false);
  };

  const handleOpenAddExportBill = (presetPartyId?: string) => {
    const defaultPartyId = presetPartyId || exportParties[0]?.id || '';
    setBillCompanyId(defaultPartyId);
    setBillNoInput(getNextExportBillNo());
    setBillDateInput(new Date().toISOString().slice(0, 10));
    setBillOrderNoInput('');
    setBillOrderIdInput('');
    setBillPairsInput('');
    setBillAmountInput('');
    setBillDescInput('');
    setBillMarkPaid(false);
    setIsAddExportBillOpen(true);
  };

  const handleSubmitExportBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingExportBill) return;
    const party = exportParties.find(p => p.id === billCompanyId);
    const amount = parseFloat(billAmountInput) || 0;
    if (!party || !billNoInput.trim() || amount <= 0) {
      showToast('Select an export company, enter Bill No, and positive Bill Amount.', 'error');
      return;
    }

    setIsSavingExportBill(true);
    try {
      await addExportBill({
        partyId: party.id,
        companyName: party.name,
        billNo: billNoInput.trim(),
        date: billDateInput || new Date().toISOString().slice(0, 10),
        orderId: billOrderIdInput || undefined,
        orderNo: billOrderNoInput.trim() || undefined,
        totalPairs: parseInt(billPairsInput, 10) || 0,
        billAmount: amount,
        description: billDescInput.trim() || undefined,
        markPaid: billMarkPaid
      });
      setIsAddExportBillOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Could not save Export Bill.', 'error');
    } finally {
      setIsSavingExportBill(false);
    }
  };

  const handleOpenAddExportPayment = (presetPartyId?: string, presetBill?: ExportBill) => {
    const defaultPartyId = presetBill?.partyId || presetPartyId || exportParties[0]?.id || '';
    setPayCompanyId(defaultPartyId);
    setPayBillId(presetBill?.id || '');
    const remainingForBill = presetBill
      ? Math.max(0, presetBill.billAmount - (presetBill.paidAmount || 0))
      : 0;
    setPayAmountInput(remainingForBill > 0 ? String(remainingForBill) : '');
    setPayDateInput(new Date().toISOString().slice(0, 10));
    setPayDescInput(presetBill ? `Payment Received - ${presetBill.billNo}` : '');
    setIsAddExportPaymentOpen(true);
  };

  const handleSubmitExportPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingExportPayment) return;
    const party = exportParties.find(p => p.id === payCompanyId);
    const amount = parseFloat(payAmountInput) || 0;
    if (!party || amount <= 0) {
      showToast('Select an export company and enter a positive payment amount.', 'error');
      return;
    }

    const matchedBill = payBillId ? exportBills.find(b => b.id === payBillId) : undefined;
    setIsSavingExportPayment(true);
    try {
      await addExportPayment({
        partyId: party.id,
        companyName: party.name,
        amount,
        date: payDateInput || new Date().toISOString().slice(0, 10),
        billId: matchedBill?.id,
        billNo: matchedBill?.billNo,
        description: payDescInput.trim() || undefined
      });
      if (selectedBillDetail && matchedBill && selectedBillDetail.id === matchedBill.id) {
        const nextPaid = (Number(matchedBill.paidAmount) || 0) + amount;
        setSelectedBillDetail({
          ...matchedBill,
          paidAmount: nextPaid,
          status: nextPaid >= matchedBill.billAmount ? 'paid' : 'unpaid'
        });
      }
      setIsAddExportPaymentOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Could not record payment.', 'error');
    } finally {
      setIsSavingExportPayment(false);
    }
  };

  const triggerPrintLedger = (party: Party) => {
    setPrintDoc({ kind: 'ledger', party });
    window.setTimeout(() => {
      window.print();
    }, 100);
  };

  const triggerPrintBill = (bill: ExportBill) => {
    setPrintDoc({ kind: 'bill', bill });
    window.setTimeout(() => {
      window.print();
    }, 100);
  };

  // Ledger transactions for selected local party
  const localPartyTxs = selectedPartyForLedger
    ? partyTransactions.filter(t => t.partyId === selectedPartyForLedger.id)
    : [];

  return (
    <>
      {/* Screen Container (hidden during print) */}
      <div className="no-print space-y-6 max-w-7xl mx-auto">
        {/* =====================================================================
            HOME SCREEN: 2 CENTERED BIG CARDS ONLY (NO PARTY LIST ON FIRST SCREEN)
            ===================================================================== */}
        {ledgerMode === 'home' && (
          <div className="min-h-[70vh] flex flex-col items-center justify-center py-8 px-2">
            <div className="text-center mb-8 space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full bg-slate-100 border border-slate-200 px-3.5 py-1 text-xs font-bold text-slate-700">
                <BookOpen className="w-4 h-4 text-blue-600" />
                <span>Ledger Book (Khata)</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                Choose Ledger Workspace
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                Select Local or Export to continue
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-4xl">
              {/* Card 1: LOCAL LEDGER */}
              <button
                type="button"
                onClick={() => setLedgerMode('local')}
                className="group text-left bg-white hover:bg-blue-50/40 rounded-3xl border-2 border-slate-200 hover:border-blue-500 p-7 sm:p-8 shadow-sm hover:shadow-xl transition-all cursor-pointer flex flex-col justify-between gap-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-colors">
                    <Building2 className="w-7 h-7" />
                  </div>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-black text-emerald-700">
                    Open Access
                  </span>
                </div>

                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight group-hover:text-blue-700 transition-colors">
                    LOCAL LEDGER
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1.5">
                    For Local Parties / Local Bills &bull; Leather Suppliers &bull; Cutter Makers
                  </p>
                </div>

                {/* Separate Local Summary Strip (Never mixed with Export) */}
                <div className="grid grid-cols-2 gap-3 pt-4 border-t border-slate-100">
                  <div className="rounded-xl bg-slate-50 px-3 py-2 border border-slate-200/70">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Local Parties</span>
                    <span className="text-sm font-black font-mono text-slate-900">{localParties.length}</span>
                  </div>
                  <div className="rounded-xl bg-blue-50/70 px-3 py-2 border border-blue-200/70">
                    <span className="text-[10px] font-bold uppercase text-blue-700 block">Local Net Position</span>
                    <span className="text-sm font-black font-mono text-blue-900">
                      {formatCurrency(localNetBalance, settings.currency)}
                    </span>
                  </div>
                </div>
              </button>

              {/* Card 2: EXPORT LEDGER (Private / Admin Key Locked) */}
              <button
                type="button"
                onClick={handleOpenExportLedger}
                className="group text-left bg-slate-900 hover:bg-slate-800 rounded-3xl border-2 border-slate-800 hover:border-amber-400 p-7 sm:p-8 shadow-lg hover:shadow-2xl transition-all cursor-pointer flex flex-col justify-between gap-6 text-white"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-amber-400/15 text-amber-400 border border-amber-400/30 flex items-center justify-center group-hover:bg-amber-400 group-hover:text-slate-950 transition-colors">
                    <Globe2 className="w-7 h-7" />
                  </div>
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-black border ${
                    isExportUnlocked
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                      : 'bg-amber-400/20 text-amber-300 border-amber-400/40'
                  }`}>
                    {isExportUnlocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    <span>{isExportUnlocked ? 'Unlocked' : 'Private • Admin Key'}</span>
                  </span>
                </div>

                <div>
                  <h3 className="text-xl sm:text-2xl font-black tracking-tight flex items-center gap-2.5 text-white group-hover:text-amber-300 transition-colors">
                    <span>EXPORT LEDGER</span>
                    <Lock className="w-5 h-5 text-amber-400 shrink-0" />
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-300 mt-1.5">
                    For Export Parties / Export Bills &bull; Confidential Buyer Accounts
                  </p>
                </div>

                {/* Protected Export Footer (Never exposes confidential amounts while locked) */}
                <div className="grid grid-cols-2 gap-3 pt-4 border-t border-white/10">
                  <div className="rounded-xl bg-white/5 px-3 py-2 border border-white/10">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Export Companies</span>
                    <span className="text-sm font-black font-mono text-white">
                      {isExportUnlocked ? exportParties.length : 'Locked'}
                    </span>
                  </div>
                  <div className="rounded-xl bg-amber-400/10 px-3 py-2 border border-amber-400/20">
                    <span className="text-[10px] font-bold uppercase text-amber-300 block">Export Balance Due</span>
                    <span className="text-sm font-black font-mono text-amber-200">
                      {isExportUnlocked ? formatCurrency(exportMetrics.balanceDue, settings.currency) : '••••••'}
                    </span>
                  </div>
                </div>
              </button>
            </div>

            <p className="mt-6 text-xs font-bold uppercase tracking-widest text-slate-400">
              Select Local or Export to continue
            </p>
          </div>
        )}

        {/* =====================================================================
            LOCAL LEDGER VIEW (Local Parties Only — Completely Separate Totals)
            ===================================================================== */}
        {ledgerMode === 'local' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setLedgerMode('home')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-2xs transition cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Ledger Home</span>
              </button>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-black text-blue-800">
                <Building2 className="w-3.5 h-3.5" />
                <span>LOCAL LEDGER WORKSPACE</span>
              </span>
            </div>

            {/* Local Top Metrics Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white rounded-2xl p-5 border border-emerald-100 shadow-xs">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">Local Customer Receivables</span>
                <div className="text-2xl font-black text-emerald-600 mt-1">{formatCurrency(localReceivable, settings.currency)}</div>
                <p className="text-xs text-slate-500 mt-1">Receivable from local customers</p>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-rose-100 shadow-xs">
                <span className="text-xs font-bold uppercase tracking-wider text-rose-700">Local Payables Due</span>
                <div className="text-2xl font-black text-rose-600 mt-1">{formatCurrency(localPayable, settings.currency)}</div>
                <p className="text-xs text-slate-500 mt-1">Payable to suppliers &amp; contractors</p>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-blue-100 shadow-xs">
                <span className="text-xs font-bold uppercase tracking-wider text-blue-700">Local Net Position</span>
                <div className={`text-2xl font-black mt-1 ${localNetBalance >= 0 ? 'text-blue-700' : 'text-amber-700'}`}>
                  {formatCurrency(localNetBalance, settings.currency)}
                </div>
                <p className="text-xs text-slate-500 mt-1">{localNetBalance >= 0 ? 'Surplus receivables' : 'Deficit payables'}</p>
              </div>
            </div>

            {/* Main Local Parties List Card */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-200 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-slate-900 text-lg">Local Ledger Book</h3>
                    <p className="text-xs text-slate-500">Auto tracks local customer billings, leather shipments, and cutter maker wages</p>
                  </div>

                  <button
                    onClick={handleOpenAddLocal}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition active:scale-95 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>+ Add Local Party</span>
                  </button>
                </div>

                {/* Tabs & Search */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl overflow-x-auto w-fit">
                    <button
                      onClick={() => setActiveTab('all')}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                        activeTab === 'all' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      All Local ({localParties.length})
                    </button>
                    <button
                      onClick={() => setActiveTab('customer')}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                        activeTab === 'customer' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Customers ({localParties.filter(p => p.type === 'customer').length})
                    </button>
                    <button
                      onClick={() => setActiveTab('supplier')}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                        activeTab === 'supplier' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Leather Suppliers ({localParties.filter(p => p.type === 'supplier').length})
                    </button>
                    <button
                      onClick={() => setActiveTab('cutter_maker')}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                        activeTab === 'cutter_maker' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Outside Cutter Makers ({localParties.filter(p => p.type === 'cutter_maker').length})
                    </button>
                  </div>

                  <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Search local party..."
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-300"
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                {filteredLocalParties.length === 0 ? (
                  <div className="py-16 text-center text-slate-400 text-sm">
                    <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                    <p>No local parties found.</p>
                    <button
                      onClick={handleOpenAddLocal}
                      className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                    >
                      + Add your first local party
                    </button>
                  </div>
                ) : (
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="py-3 px-4">Party Name</th>
                        <th className="py-3 px-4">Contact Phone</th>
                        <th className="py-3 px-4">Type</th>
                        <th className="py-3 px-4">Address</th>
                        <th className="py-3 px-4 text-right">Current Balance</th>
                        <th className="py-3 px-4 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLocalParties.map(p => {
                        const isRec = p.currentBalance > 0;
                        const isPay = p.currentBalance < 0;

                        return (
                          <tr key={p.id} className="hover:bg-slate-50/70 transition">
                            <td className="py-3.5 px-4">
                              <button
                                onClick={() => setSelectedPartyForLedger(p)}
                                className="font-bold text-slate-900 hover:text-blue-700 text-left cursor-pointer"
                              >
                                {p.name}
                              </button>
                            </td>
                            <td className="py-3.5 px-4 font-mono text-slate-600">{p.phone || '-'}</td>
                            <td className="py-3.5 px-4">
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-700">
                                {p.type.replace('_', ' ')}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-slate-500 max-w-xs truncate">{p.address || '-'}</td>
                            <td className="py-3.5 px-4 text-right">
                              <span className={`text-base font-black ${
                                isRec ? 'text-emerald-600' : isPay ? 'text-rose-600' : 'text-slate-500'
                              }`}>
                                {formatCurrency(p.currentBalance, settings.currency)}
                              </span>
                              <span className="text-[10px] text-slate-400 block">
                                {isRec ? "You'll Receive" : isPay ? "You'll Pay" : 'Cleared'}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => {
                                    const msg = `Dear ${p.name},\nReminder from ${settings.factoryName}: Your current balance is ${settings.currency} ${Math.abs(p.currentBalance)}. Thank you!`;
                                    openWhatsApp(p.phone, msg);
                                  }}
                                  className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition cursor-pointer"
                                  title="WhatsApp Balance Reminder"
                                >
                                  <MessageCircle className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => setSelectedPartyForLedger(p)}
                                  className="px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 transition cursor-pointer"
                                >
                                  Ledger
                                </button>
                                <button
                                  onClick={() => handleOpenEditLocal(p)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => setPartyToDelete(p)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                                  title="Delete Party Permanently"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </>
        )}

        {/* =====================================================================
            EXPORT LEDGER VIEW (ADMIN KEY PROTECTED • 2 TABS: PARTY + BILL)
            ===================================================================== */}
        {ledgerMode === 'export' && isExportUnlocked && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLedgerMode('home')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-2xs transition cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Ledger Home</span>
                </button>
                <button
                  type="button"
                  onClick={handleLockExportLedger}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-bold text-amber-300 border border-slate-700 shadow-2xs transition cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Lock Export Ledger</span>
                </button>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-300 px-3 py-1 text-xs font-black text-amber-900">
                <Globe2 className="w-3.5 h-3.5 text-amber-700" />
                <span>EXPORT LEDGER (PRIVATE • AUTO-LOCKS IN 10 MIN)</span>
              </span>
            </div>

            {/* Export Separate Metrics (Never Mixed With Local) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Export Total Billed</span>
                <div className="text-2xl font-black text-slate-900 mt-1 font-mono">
                  {formatCurrency(exportMetrics.totalBilled, settings.currency)}
                </div>
                <p className="text-xs text-slate-500 mt-1">{exportBills.length} Export Bills recorded</p>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-emerald-200 shadow-xs">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">Export Total Received</span>
                <div className="text-2xl font-black text-emerald-700 mt-1 font-mono">
                  {formatCurrency(exportMetrics.totalReceived, settings.currency)}
                </div>
                <p className="text-xs text-slate-500 mt-1">Payments received from export buyers</p>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-amber-300 shadow-xs">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-800">Export Balance Due</span>
                <div className="text-2xl font-black text-amber-700 mt-1 font-mono">
                  {formatCurrency(exportMetrics.balanceDue, settings.currency)}
                </div>
                <p className="text-xs text-slate-500 mt-1">Outstanding across {exportParties.length} Export Companies</p>
              </div>
            </div>

            {/* Export Main Card with 2 Tabs: PARTY + BILL */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-200 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-black text-slate-900 text-lg flex items-center gap-2">
                      <Globe2 className="w-5 h-5 text-amber-600" />
                      <span>Export Ledger</span>
                    </h3>
                    <p className="text-xs text-slate-500">
                      Confidential Export Party Statements &amp; Export Bills
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleOpenAddExportCompany}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-xs transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ Add Export Company</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAddExportBill()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>+ Add Export Bill</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAddExportPayment()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer"
                    >
                      <ArrowDownLeft className="w-3.5 h-3.5" />
                      <span>+ Add Payment</span>
                    </button>
                  </div>
                </div>

                {/* 2 Tabs: PARTY | BILL + Search */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl w-fit">
                    <button
                      type="button"
                      onClick={() => setExportTab('party')}
                      className={`px-5 py-2 rounded-lg text-xs font-black tracking-wide uppercase transition cursor-pointer ${
                        exportTab === 'party'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      PARTY ({exportParties.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setExportTab('bill')}
                      className={`px-5 py-2 rounded-lg text-xs font-black tracking-wide uppercase transition cursor-pointer ${
                        exportTab === 'bill'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      BILL ({exportBills.length})
                    </button>
                  </div>

                  <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder={exportTab === 'party' ? 'Search export company...' : 'Search bill no, company, order...'}
                      value={exportSearch}
                      onChange={e => setExportSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-300"
                    />
                  </div>
                </div>

                {/* Extra Filter Bar for BILL Tab */}
                {exportTab === 'bill' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">By Company</label>
                      <select
                        value={billFilterCompanyId}
                        onChange={e => setBillFilterCompanyId(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white font-semibold"
                      >
                        <option value="all">All Export Companies</option>
                        {exportParties.map(p => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">From Date</label>
                      <input
                        type="date"
                        value={billFilterDateFrom}
                        onChange={e => setBillFilterDateFrom(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">To Date</label>
                      <input
                        type="date"
                        value={billFilterDateTo}
                        onChange={e => setBillFilterDateTo(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">By Paid / Unpaid</label>
                      <select
                        value={billFilterStatus}
                        onChange={e => setBillFilterStatus(e.target.value as any)}
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white font-semibold"
                      >
                        <option value="all">All Status</option>
                        <option value="paid">Paid</option>
                        <option value="unpaid">Unpaid</option>
                      </select>
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => {
                          setBillFilterCompanyId('all');
                          setBillFilterDateFrom('');
                          setBillFilterDateTo('');
                          setBillFilterStatus('all');
                          setExportSearch('');
                        }}
                        className="w-full px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Reset Filters
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* TAB 1: EXPORT PARTY LIST */}
              {exportTab === 'party' && (
                <div className="overflow-x-auto">
                  {exportCompanyRows.length === 0 ? (
                    <div className="py-16 text-center text-slate-400 text-sm">
                      <Globe2 className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                      <p>No export companies yet.</p>
                      <button
                        type="button"
                        onClick={handleOpenAddExportCompany}
                        className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        + Add your first Export Company
                      </button>
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <tr>
                          <th className="py-3 px-4">Company Name</th>
                          <th className="py-3 px-4 text-right">Total Bill</th>
                          <th className="py-3 px-4 text-right">Total Received</th>
                          <th className="py-3 px-4 text-right">Balance Due</th>
                          <th className="py-3 px-4 text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {exportCompanyRows.map(({ party, billCount, totalBill, totalReceived, balanceDue }) => (
                          <tr
                            key={party.id}
                            onClick={() => setSelectedExportPartyId(party.id)}
                            className="hover:bg-amber-50/40 transition cursor-pointer"
                          >
                            <td className="py-3.5 px-4">
                              <div className="font-bold text-slate-900 hover:text-blue-700">{party.name}</div>
                              <div className="text-[11px] text-slate-500">
                                {party.phone || 'No phone'} &bull; {billCount} Export Bill{billCount === 1 ? '' : 's'}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-800">
                              {formatCurrency(totalBill, settings.currency)}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-700">
                              {formatCurrency(totalReceived, settings.currency)}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-black">
                              <span className={balanceDue > 0 ? 'text-amber-700' : balanceDue < 0 ? 'text-emerald-700' : 'text-slate-500'}>
                                {formatCurrency(balanceDue, settings.currency)}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-center" onClick={e => e.stopPropagation()}>
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedExportPartyId(party.id)}
                                  className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition cursor-pointer"
                                >
                                  Statement
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenAddExportBill(party.id)}
                                  className="px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 transition cursor-pointer"
                                >
                                  + Bill
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenAddExportPayment(party.id)}
                                  className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition cursor-pointer"
                                >
                                  + Pay
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPartyToDelete(party)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                                  title="Delete Export Company"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {/* TAB 2: EXPORT BILL LIST */}
              {exportTab === 'bill' && (
                <div className="overflow-x-auto">
                  {filteredExportBills.length === 0 ? (
                    <div className="py-16 text-center text-slate-400 text-sm">
                      <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                      <p>No export bills found matching filters.</p>
                      <button
                        type="button"
                        onClick={() => handleOpenAddExportBill()}
                        className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        + Add Export Bill
                      </button>
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <tr>
                          <th className="py-3 px-4">Bill No.</th>
                          <th className="py-3 px-4">Date</th>
                          <th className="py-3 px-4">Company</th>
                          <th className="py-3 px-4">Order No.</th>
                          <th className="py-3 px-4 text-right">Total Pairs</th>
                          <th className="py-3 px-4 text-right">Bill Amount</th>
                          <th className="py-3 px-4 text-center">Status</th>
                          <th className="py-3 px-4 text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredExportBills.map(bill => {
                          const isPaid = bill.status === 'paid';
                          return (
                            <tr
                              key={bill.id}
                              onClick={() => setSelectedBillDetail(bill)}
                              className="hover:bg-blue-50/40 transition cursor-pointer"
                            >
                              <td className="py-3.5 px-4 font-mono font-black text-blue-700">{bill.billNo}</td>
                              <td className="py-3.5 px-4 font-mono text-slate-600">{formatDate(bill.date)}</td>
                              <td className="py-3.5 px-4 font-bold text-slate-900">{bill.companyName}</td>
                              <td className="py-3.5 px-4 font-mono text-slate-600">{bill.orderNo || '-'}</td>
                              <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-700">
                                {(Number(bill.totalPairs) || 0).toLocaleString()}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono font-black text-slate-900">
                                {formatCurrency(bill.billAmount, settings.currency)}
                              </td>
                              <td className="py-3.5 px-4 text-center">
                                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                                  isPaid
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                    : 'bg-rose-100 text-rose-800 border-rose-300'
                                }`}>
                                  {isPaid ? 'Paid' : 'Unpaid'}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-center" onClick={e => e.stopPropagation()}>
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedBillDetail(bill)}
                                    className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                                  >
                                    View
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => triggerPrintBill(bill)}
                                    className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                                    title="Print Bill"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* =====================================================================
            EXPORT LEDGER PRIVACY LOCK MODAL (ENTER ADMIN KEY)
            ===================================================================== */}
        {isKeyModalOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsKeyModalOpen(false);
            }}
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs"
          >
            <form
              onSubmit={handleVerifyExportKey}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Lock className="w-5 h-5 text-amber-400" />
                  <h3 className="font-black text-sm sm:text-base">
                    Export Ledger is Private - Enter Admin Key
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsKeyModalOpen(false)}
                  className="p-1 rounded-lg hover:bg-white/15 text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-black text-slate-800 mb-1.5">
                    Admin Key / Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showAdminKey ? 'text' : 'password'}
                      autoFocus
                      autoComplete="off"
                      value={adminKeyInput}
                      onChange={e => {
                        setAdminKeyInput(e.target.value);
                        if (keyError) setKeyError('');
                      }}
                      placeholder="Enter Admin Key"
                      className={`w-full px-3.5 py-2.5 pr-10 rounded-xl border text-sm font-mono font-bold tracking-widest focus:outline-none ${
                        keyError
                          ? 'border-rose-500 bg-rose-50 text-rose-700'
                          : 'border-slate-300 bg-white text-slate-900 focus:border-slate-900'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminKey(prev => !prev)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={showAdminKey ? 'Hide key' : 'Show key'}
                    >
                      {showAdminKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {keyError && (
                    <p className="mt-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-black text-rose-700">
                      {keyError}
                    </p>
                  )}
                </div>

                <p className="text-xs text-slate-500 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Forgot Key? Contact Admin (Manage key in Settings &gt; Export Ledger Key)</span>
                </p>
              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsKeyModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-black bg-slate-900 hover:bg-slate-800 text-amber-300 shadow-sm cursor-pointer flex items-center gap-1.5"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Unlock</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* =====================================================================
            EXPORT COMPANY LEDGER STATEMENT MODAL
            ===================================================================== */}
        {selectedExportParty && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setSelectedExportPartyId(null);
            }}
            className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs overflow-y-auto"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh] my-auto animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div>
                  <h3 className="font-black text-lg">{selectedExportParty.name} — Export Ledger Statement</h3>
                  <p className="text-xs text-slate-300">
                    {selectedExportParty.phone || 'No phone'} &bull; Opening: {formatCurrency(selectedExportParty.openingBalance || 0, settings.currency)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenAddExportBill(selectedExportParty.id)}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    + Add Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddExportPayment(selectedExportParty.id)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    + Add Payment
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerPrintLedger(selectedExportParty)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Ledger</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedExportPartyId(null)}
                    className="p-1 text-white hover:bg-white/20 rounded-lg cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="px-6 py-3 bg-amber-50 border-b border-amber-200 flex items-center justify-between shrink-0">
                <span className="text-xs font-black text-amber-900 uppercase">Current Balance Due:</span>
                <span className="text-xl font-black font-mono text-amber-800">
                  {formatCurrency(selectedExportParty.currentBalance, settings.currency)}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {selectedExportLedgerRows.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-12">
                    No export bills or payments recorded yet for this company.
                  </p>
                ) : (
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                      <tr>
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Bill No.</th>
                        <th className="py-2.5 px-3">Description</th>
                        <th className="py-2.5 px-3 text-right text-blue-700">Bill Amount (+)</th>
                        <th className="py-2.5 px-3 text-right text-emerald-700">Payment Received (-)</th>
                        <th className="py-2.5 px-3 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedExportLedgerRows.map(row => (
                        <tr key={row.id} className={row.isOpening ? 'bg-slate-50 font-semibold' : ''}>
                          <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                            {row.date !== '-' ? formatDate(row.date) : '-'}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-800">{row.billNo}</td>
                          <td className="py-2.5 px-3 text-slate-900">{row.description}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-700">
                            {row.billAmount > 0 ? `+${formatCurrency(row.billAmount, settings.currency)}` : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                            {row.paymentReceived > 0 ? `-${formatCurrency(row.paymentReceived, settings.currency)}` : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900">
                            {formatCurrency(row.balance, settings.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
            EXPORT BILL DETAIL MODAL + PRINT
            ===================================================================== */}
        {selectedBillDetail && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setSelectedBillDetail(null);
            }}
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs overflow-y-auto"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden my-auto border border-slate-200 animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
                <div>
                  <h3 className="font-black text-base">Export Bill: {selectedBillDetail.billNo}</h3>
                  <p className="text-xs text-slate-300">{selectedBillDetail.companyName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedBillDetail(null)}
                  className="p-1 text-white hover:bg-white/20 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-3 text-xs sm:text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-4">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Date</span>
                    <span className="font-mono font-bold text-slate-900">{formatDate(selectedBillDetail.date)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Order No.</span>
                    <span className="font-mono font-bold text-slate-900">{selectedBillDetail.orderNo || '-'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Pairs</span>
                    <span className="font-mono font-bold text-slate-900">
                      {(Number(selectedBillDetail.totalPairs) || 0).toLocaleString()} Pairs
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Status</span>
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-black uppercase ${
                      selectedBillDetail.status === 'paid'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}>
                      {selectedBillDetail.status}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Bill Amount:</span>
                    <span className="font-mono font-black text-slate-900">
                      {formatCurrency(selectedBillDetail.billAmount, settings.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Paid Amount:</span>
                    <span className="font-mono font-bold text-emerald-700">
                      {formatCurrency(selectedBillDetail.paidAmount || 0, settings.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2">
                    <span className="font-bold text-slate-800">Remaining Bill Balance:</span>
                    <span className="font-mono font-black text-amber-700">
                      {formatCurrency(Math.max(0, selectedBillDetail.billAmount - (selectedBillDetail.paidAmount || 0)), settings.currency)}
                    </span>
                  </div>
                </div>

                {selectedBillDetail.description && (
                  <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3 border border-slate-200">
                    {selectedBillDetail.description}
                  </p>
                )}
              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
                {selectedBillDetail.status !== 'paid' && (
                  <button
                    type="button"
                    onClick={() => handleOpenAddExportPayment(selectedBillDetail.partyId, selectedBillDetail)}
                    className="px-4 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                  >
                    Record Payment
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => triggerPrintBill(selectedBillDetail)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-slate-900 hover:bg-slate-800 text-white cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Bill</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
            ADD EXPORT COMPANY MODAL
            ===================================================================== */}
        {isAddExportCompanyOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsAddExportCompanyOpen(false);
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs overflow-y-auto"
          >
            <form
              onSubmit={handleSubmitExportCompany}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden my-auto"
            >
              <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
                <h3 className="font-bold text-base">Add Export Company</h3>
                <button type="button" onClick={() => setIsAddExportCompanyOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Company Name *</label>
                  <input
                    type="text"
                    required
                    value={expCompName}
                    onChange={e => setExpCompName(e.target.value)}
                    placeholder="e.g. Global Safety GmbH"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Contact Phone / WhatsApp</label>
                  <input
                    type="text"
                    value={expCompPhone}
                    onChange={e => setExpCompPhone(e.target.value)}
                    placeholder="+49 / +92..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Country / Address</label>
                  <input
                    type="text"
                    value={expCompAddress}
                    onChange={e => setExpCompAddress(e.target.value)}
                    placeholder="City, Country"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Opening Balance ({settings.currency})</label>
                  <input
                    type="number"
                    step="any"
                    value={expCompOpening}
                    onChange={e => setExpCompOpening(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button type="button" onClick={() => setIsAddExportCompanyOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 rounded-xl text-xs font-black bg-slate-900 hover:bg-slate-800 text-white cursor-pointer">
                  Save Export Company
                </button>
              </div>
            </form>
          </div>
        )}

        {/* =====================================================================
            ADD EXPORT BILL MODAL
            ===================================================================== */}
        {isAddExportBillOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isSavingExportBill) setIsAddExportBillOpen(false);
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs overflow-y-auto"
          >
            <form
              onSubmit={handleSubmitExportBill}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden my-auto max-h-[92vh] flex flex-col"
            >
              <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between shrink-0">
                <h3 className="font-bold text-base">Add Export Bill</h3>
                <button type="button" onClick={() => !isSavingExportBill && setIsAddExportBillOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Export Company *</label>
                  <select
                    required
                    value={billCompanyId}
                    onChange={e => setBillCompanyId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                  >
                    <option value="">Select Export Company...</option>
                    {exportParties.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Bill No. *</label>
                    <input
                      type="text"
                      required
                      value={billNoInput}
                      onChange={e => setBillNoInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Bill Date *</label>
                    <input
                      type="date"
                      required
                      value={billDateInput}
                      onChange={e => setBillDateInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Order No. (Optional)</label>
                    <input
                      type="text"
                      list="export-order-nos"
                      value={billOrderNoInput}
                      onChange={e => {
                        const val = e.target.value;
                        setBillOrderNoInput(val);
                        const match = orders.find(o => o.orderNo === val);
                        setBillOrderIdInput(match?.id || '');
                        if (match && !billPairsInput) {
                          setBillPairsInput(String(match.totalPairs || ''));
                        }
                      }}
                      placeholder="e.g. ORD-002"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                    />
                    <datalist id="export-order-nos">
                      {orders.map(o => (
                        <option key={o.id} value={o.orderNo}>{o.customerName}</option>
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Total Pairs</label>
                    <input
                      type="number"
                      min={0}
                      value={billPairsInput}
                      onChange={e => setBillPairsInput(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Bill Amount ({settings.currency}) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="any"
                    value={billAmountInput}
                    onChange={e => setBillAmountInput(e.target.value)}
                    placeholder="Enter total bill amount"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-sm"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Description / Notes</label>
                  <input
                    type="text"
                    value={billDescInput}
                    onChange={e => setBillDescInput(e.target.value)}
                    placeholder="e.g. Container #42 - Welding Gloves"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>

                <label className="flex items-center gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={billMarkPaid}
                    onChange={e => setBillMarkPaid(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span className="font-bold text-slate-700">Mark this bill as Paid immediately</span>
                </label>
              </div>
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
                <button type="button" disabled={isSavingExportBill} onClick={() => setIsAddExportBillOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={isSavingExportBill} className="px-5 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white cursor-pointer flex items-center gap-1.5 disabled:opacity-50">
                  {isSavingExportBill ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>Save Export Bill</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* =====================================================================
            ADD EXPORT PAYMENT MODAL
            ===================================================================== */}
        {isAddExportPaymentOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget && !isSavingExportPayment) setIsAddExportPaymentOpen(false);
            }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs overflow-y-auto"
          >
            <form
              onSubmit={handleSubmitExportPayment}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden my-auto"
            >
              <div className="px-6 py-4 bg-emerald-600 text-white flex items-center justify-between">
                <h3 className="font-bold text-base">Record Export Payment</h3>
                <button type="button" onClick={() => !isSavingExportPayment && setIsAddExportPaymentOpen(false)} className="p-1 hover:bg-white/20 rounded-lg cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Export Company *</label>
                  <select
                    required
                    value={payCompanyId}
                    onChange={e => {
                      setPayCompanyId(e.target.value);
                      setPayBillId('');
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
                  >
                    <option value="">Select Export Company...</option>
                    {exportParties.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Due: {formatCurrency(p.currentBalance, settings.currency)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Against Bill (Optional)</label>
                  <select
                    value={payBillId}
                    onChange={e => {
                      const bId = e.target.value;
                      setPayBillId(bId);
                      const bill = exportBills.find(b => b.id === bId);
                      if (bill) {
                        const rem = Math.max(0, bill.billAmount - (bill.paidAmount || 0));
                        setPayAmountInput(String(rem || bill.billAmount));
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  >
                    <option value="">General Account Payment</option>
                    {exportBills
                      .filter(b => b.partyId === payCompanyId && b.status !== 'paid')
                      .map(b => (
                        <option key={b.id} value={b.id}>
                          {b.billNo} — Due {formatCurrency(Math.max(0, b.billAmount - (b.paidAmount || 0)), settings.currency)}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Amount ({settings.currency}) *</label>
                    <input
                      type="number"
                      required
                      min={1}
                      step="any"
                      value={payAmountInput}
                      onChange={e => setPayAmountInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Payment Date *</label>
                    <input
                      type="date"
                      required
                      value={payDateInput}
                      onChange={e => setPayDateInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Notes / Bank Ref</label>
                  <input
                    type="text"
                    value={payDescInput}
                    onChange={e => setPayDescInput(e.target.value)}
                    placeholder="e.g. TT Wire Transfer / Bank Ref"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button type="button" disabled={isSavingExportPayment} onClick={() => setIsAddExportPaymentOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={isSavingExportPayment} className="px-5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer flex items-center gap-1.5 disabled:opacity-50">
                  {isSavingExportPayment ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>Save Payment</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* =====================================================================
            ADD / EDIT LOCAL PARTY MODAL
            ===================================================================== */}
        {isAddOpen && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setIsAddOpen(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
            >
              <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between shrink-0">
                <h3 className="font-bold text-lg">{editingParty ? 'Edit Local Party' : 'Add New Local Party'}</h3>
                <button
                  onClick={() => setIsAddOpen(false)}
                  className="p-1 text-white hover:bg-white/20 rounded-lg cursor-pointer"
                  title="Close / Back (Esc)"
                  aria-label="Close / Back"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSubmitLocal} className="p-6 space-y-4 overflow-y-auto flex-1">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Party / Business Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Sialkot Safety Impex, Al-Hassan Tannery"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number (WhatsApp) *</label>
                  <input
                    type="text"
                    required
                    placeholder="0321-1234567"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Party Type *</label>
                  <select
                    value={type}
                    onChange={e => setType(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="customer">Customer / Local Buyer</option>
                    <option value="supplier">Leather / Raw Material Supplier</option>
                    <option value="cutter_maker">Cutter Maker / Outside Contractor</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Address / Location</label>
                  <input
                    type="text"
                    placeholder="Market or area..."
                    value={address}
                    onChange={e => setAddress(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                  />
                </div>

                {!editingParty && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Opening Balance ({settings.currency})</label>
                    <input
                      type="number"
                      step="any"
                      value={openingBalance}
                      onChange={e => setOpeningBalance(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                    />
                    <p className="text-[10px] text-slate-400 mt-0.5">Positive = Receivable from party, Negative = Payable to party</p>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setIsAddOpen(false)}
                    className="flex items-center gap-1 px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Cancel / Back
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm cursor-pointer"
                  >
                    {editingParty ? 'Save Changes' : 'Save Party'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* =====================================================================
            LOCAL PARTY LEDGER STATEMENT MODAL
            ===================================================================== */}
        {selectedPartyForLedger && (
          <div
            onClick={e => {
              if (e.target === e.currentTarget) setSelectedPartyForLedger(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          >
            <div
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh] my-auto animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
                <div>
                  <h3 className="font-bold text-lg">{selectedPartyForLedger.name} - Statement</h3>
                  <p className="text-xs text-slate-400">{selectedPartyForLedger.phone} &bull; Type: {selectedPartyForLedger.type}</p>
                </div>
                <button
                  onClick={() => setSelectedPartyForLedger(null)}
                  className="p-1 text-white hover:bg-white/20 rounded-lg cursor-pointer"
                  title="Close / Back (Esc)"
                  aria-label="Close / Back"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
                <span className="text-xs font-bold text-slate-700 uppercase">Current Account Balance:</span>
                <span className={`text-xl font-black ${
                  selectedPartyForLedger.currentBalance > 0 ? 'text-emerald-600' : selectedPartyForLedger.currentBalance < 0 ? 'text-rose-600' : 'text-slate-600'
                }`}>
                  {formatCurrency(selectedPartyForLedger.currentBalance, settings.currency)}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {localPartyTxs.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-12">No transactions recorded yet for this party.</p>
                ) : (
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Description</th>
                        <th className="py-2.5 px-3 text-right text-rose-600">Credit (Payable)</th>
                        <th className="py-2.5 px-3 text-right text-emerald-600">Debit (Receivable)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {localPartyTxs.map(t => (
                        <tr key={t.id}>
                          <td className="py-2.5 px-3 text-slate-600">{formatDate(t.date)}</td>
                          <td className="py-2.5 px-3 font-medium text-slate-900">{t.description}</td>
                          <td className="py-2.5 px-3 text-right font-bold text-rose-600">
                            {t.type === 'credit' ? formatCurrency(t.amount, settings.currency) : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-emerald-600">
                            {t.type === 'debit' ? formatCurrency(t.amount, settings.currency) : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="p-3 border-t border-slate-200 flex justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedPartyForLedger(null)}
                  className="flex items-center gap-1 px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Close / Back
                </button>
              </div>
            </div>
          </div>
        )}

        <PrivateKeyDeleteModal
          isOpen={Boolean(partyToDelete)}
          title="Delete Party?"
          itemLabel={partyToDelete ? `${partyToDelete.name} (${partyToDelete.type.replace('_', ' ')})` : ''}
          description="All linked party ledger transactions will be archived safely in Recycle Bin and can be restored anytime."
          confirmButtonLabel="Delete Party"
          onClose={() => setPartyToDelete(null)}
          onConfirm={handleConfirmDeleteParty}
        />
      </div>

      {/* =====================================================================
          PRINTABLE EXPORT LEDGER / EXPORT BILL SHEET (ONLY VISIBLE IN PRINT)
          ===================================================================== */}
      {printDoc && (
        <div className="hidden print:block p-6 bg-white text-slate-900 text-xs">
          <div className="border-b-2 border-slate-900 pb-3 mb-4 flex items-start justify-between">
            <div>
              <h1 className="text-xl font-black uppercase">{settings.factoryName}</h1>
              <p className="text-xs text-slate-600">{settings.address}, {settings.city} &bull; {settings.phone}</p>
            </div>
            <div className="text-right">
              <div className="font-black uppercase text-sm">
                {printDoc.kind === 'ledger' ? 'Export Party Ledger Statement' : `Export Bill #${printDoc.bill.billNo}`}
              </div>
              <div className="text-slate-600">Printed: {new Date().toLocaleDateString()}</div>
            </div>
          </div>

          {printDoc.kind === 'ledger' ? (
            (() => {
              const p = printDoc.party;
              const txs = partyTransactions
                .filter(t => t.partyId === p.id)
                .slice()
                .sort((a, b) => (a.date || a.createdAt).localeCompare(b.date || b.createdAt));
              let bal = Number(p.openingBalance) || 0;
              return (
                <div>
                  <div className="mb-4 flex justify-between font-bold">
                    <span>Company: {p.name} ({p.phone || '-'})</span>
                    <span>Current Balance Due: {formatCurrency(p.currentBalance, settings.currency)}</span>
                  </div>
                  <table className="w-full border-collapse border border-slate-300">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-300 p-2 text-left">Date</th>
                        <th className="border border-slate-300 p-2 text-left">Bill No.</th>
                        <th className="border border-slate-300 p-2 text-left">Description</th>
                        <th className="border border-slate-300 p-2 text-right">Bill (+)</th>
                        <th className="border border-slate-300 p-2 text-right">Received (-)</th>
                        <th className="border border-slate-300 p-2 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(p.openingBalance || 0) !== 0 && (
                        <tr>
                          <td className="border border-slate-300 p-2">-</td>
                          <td className="border border-slate-300 p-2">-</td>
                          <td className="border border-slate-300 p-2">Opening Balance</td>
                          <td className="border border-slate-300 p-2 text-right">{p.openingBalance > 0 ? formatCurrency(p.openingBalance, settings.currency) : '-'}</td>
                          <td className="border border-slate-300 p-2 text-right">{p.openingBalance < 0 ? formatCurrency(Math.abs(p.openingBalance), settings.currency) : '-'}</td>
                          <td className="border border-slate-300 p-2 text-right font-bold">{formatCurrency(bal, settings.currency)}</td>
                        </tr>
                      )}
                      {txs.map(t => {
                        const isBill = t.type === 'debit';
                        bal += isBill ? t.amount : -t.amount;
                        return (
                          <tr key={t.id}>
                            <td className="border border-slate-300 p-2">{formatDate(t.date)}</td>
                            <td className="border border-slate-300 p-2">{t.billNo || '-'}</td>
                            <td className="border border-slate-300 p-2">{t.description}</td>
                            <td className="border border-slate-300 p-2 text-right">{isBill ? formatCurrency(t.amount, settings.currency) : '-'}</td>
                            <td className="border border-slate-300 p-2 text-right">{!isBill ? formatCurrency(t.amount, settings.currency) : '-'}</td>
                            <td className="border border-slate-300 p-2 text-right font-bold">{formatCurrency(bal, settings.currency)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 border border-slate-300 p-3">
                <div><strong>Company:</strong> {printDoc.bill.companyName}</div>
                <div><strong>Bill No.:</strong> {printDoc.bill.billNo}</div>
                <div><strong>Date:</strong> {formatDate(printDoc.bill.date)}</div>
                <div><strong>Order No.:</strong> {printDoc.bill.orderNo || '-'}</div>
                <div><strong>Total Pairs:</strong> {(printDoc.bill.totalPairs || 0).toLocaleString()}</div>
                <div><strong>Status:</strong> {printDoc.bill.status.toUpperCase()}</div>
              </div>
              <div className="border border-slate-300 p-3 space-y-1">
                <div><strong>Description:</strong> {printDoc.bill.description || '-'}</div>
                <div><strong>Bill Amount:</strong> {formatCurrency(printDoc.bill.billAmount, settings.currency)}</div>
                <div><strong>Paid Amount:</strong> {formatCurrency(printDoc.bill.paidAmount || 0, settings.currency)}</div>
                <div><strong>Balance Due:</strong> {formatCurrency(Math.max(0, printDoc.bill.billAmount - (printDoc.bill.paidAmount || 0)), settings.currency)}</div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
};
