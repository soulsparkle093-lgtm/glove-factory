import React, { useState, useEffect } from 'react';
import { 
  Boxes, 
  Search, 
  Plus, 
  AlertTriangle, 
  TrendingUp, 
  History, 
  Layers, 
  Tag, 
  Trash2, 
  Edit, 
  X,
  Sparkles,
  ArrowLeft,
  RotateCcw,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { formatCurrency, formatDate } from '../utils/factoryFormatters';
import { Product } from '../types/factory';
import { ActionConfirmModal } from '../components/common/ActionConfirmModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';
import { useSubmitLock } from '../utils/formHelpers';
import { isNonStockLedgerEntryName } from '../utils/stockFilters';

export const StockPage: React.FC = () => {
  const { 
    products, 
    stockLedger, 
    invoices,
    addProduct, 
    updateProduct, 
    deleteProduct, 
    restoreArticle,
    deletedProductsList = [],
    loadFactoryPresets, 
    canDeleteRecords,
    settings 
  } = useFactory();

  const [activeTab, setActiveTab] = useState<'products' | 'ledger'>('products');
  const [search, setSearch] = useState('');
  const [isAddProductOpen, setIsAddProductOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    mode: 'confirm' | 'blocked';
    title: string;
    message: string;
    itemLabel?: string;
    onConfirm?: () => Promise<void> | void;
  } | null>(null);
  const [showDeletedProducts, setShowDeletedProducts] = useState(false);
  const [restoringName, setRestoringName] = useState<string | null>(null);

  // Close on Escape key
  useEffect(() => {
    if (!isAddProductOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddProductOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAddProductOpen]);

  const { isLocked: isSaveLocked, runWithLock: runSaveWithLock } = useSubmitLock(2000);

  // Form states
  const [gloveName, setGloveName] = useState('');
  const [size, setSize] = useState('L');
  const [color, setColor] = useState('Yellow');
  const [leatherType, setLeatherType] = useState('Goatskin Leather');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [lowStockLimit, setLowStockLimit] = useState('');

  // Filter out any products on the persistent deleted products blocklist or non-stock ledger terms
  const visibleProducts = products.filter(
    p =>
      !isNonStockLedgerEntryName(p.gloveName) &&
      !deletedProductsList.some(d => d.name === p.gloveName.trim().toLowerCase())
  );

  // Calculations
  const totalStockPairs = visibleProducts.reduce((s, p) => s + p.currentStock, 0);
  const totalStockCost = visibleProducts.reduce((s, p) => s + (p.currentStock * p.purchasePrice), 0);
  const totalStockRetail = visibleProducts.reduce((s, p) => s + (p.currentStock * p.salePrice), 0);
  const lowStockCount = visibleProducts.filter(p => p.currentStock <= p.lowStockLimit).length;

  const filteredProducts = visibleProducts.filter(p => {
    if (search.trim()) {
      const q = search.toLowerCase();
      return p.gloveName.toLowerCase().includes(q) || 
             p.color.toLowerCase().includes(q) || 
             p.leatherType.toLowerCase().includes(q);
    }
    return true;
  });

  const filteredLedger = stockLedger.filter(s => {
    if (isNonStockLedgerEntryName(s.productName)) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return s.productName.toLowerCase().includes(q) || 
             (s.orderNo && s.orderNo.toLowerCase().includes(q));
    }
    return true;
  });

  const handleOpenAdd = () => {
    setEditingProduct(null);
    setGloveName('');
    setSize('L');
    setColor('Yellow');
    setLeatherType('Goatskin Leather');
    setPurchasePrice('');
    setSalePrice('');
    setLowStockLimit('');
    setIsAddProductOpen(true);
  };

  const handleOpenEdit = (p: Product) => {
    setEditingProduct(p);
    setGloveName(p.gloveName);
    setSize(p.size);
    setColor(p.color);
    setLeatherType(p.leatherType);
    setPurchasePrice(p.purchasePrice ? p.purchasePrice.toString() : '');
    setSalePrice(p.salePrice ? p.salePrice.toString() : '');
    setLowStockLimit(p.lowStockLimit ? p.lowStockLimit.toString() : '');
    setIsAddProductOpen(true);
  };

  const handleRequestDelete = (p: Product) => {
    const pNameNorm = p.gloveName.trim().toLowerCase();
    const isReferenced =
      stockLedger.some(
        sl => sl.productId === p.id || (sl.productName || '').trim().toLowerCase() === pNameNorm
      ) ||
      invoices.some(inv => inv.items?.some(i => i.productId === p.id));

    if (isReferenced) {
      setConfirmModal({
        mode: 'blocked',
        title: 'Cannot Delete',
        message: 'This product has already been used in Stock or an Invoice and cannot be deleted.',
        itemLabel: `${p.gloveName} (${p.currentStock.toLocaleString()} Pairs)`
      });
      return;
    }

    setConfirmModal({
      mode: 'confirm',
      title: 'Delete Product?',
      message: 'Are you sure you want to delete this product?',
      itemLabel: `${p.gloveName} (${p.currentStock.toLocaleString()} Pairs)`,
      onConfirm: async () => {
        await deleteProduct(p.id);
      }
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaveLocked || !gloveName.trim()) return;

    void runSaveWithLock(() => {
      if (editingProduct) {
        updateProduct(editingProduct.id, {
          gloveName,
          size,
          color,
          leatherType,
          purchasePrice: parseFloat(purchasePrice) || 0,
          salePrice: parseFloat(salePrice) || 0,
          lowStockLimit: parseFloat(lowStockLimit) || 0
        });
      } else {
        addProduct({
          gloveName,
          size,
          color,
          leatherType,
          purchasePrice: parseFloat(purchasePrice) || 0,
          salePrice: parseFloat(salePrice) || 0,
          lowStockLimit: parseFloat(lowStockLimit) || 0
        });
      }

      setIsAddProductOpen(false);
    });
  };

  return (
    <div className="space-y-4 sm:space-y-6 w-full min-w-0">
      {/* Top Metrics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-blue-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-blue-700 block truncate">Finished Goods</span>
          <div className="text-lg sm:text-2xl font-black text-slate-900 mt-1 truncate">{totalStockPairs} <span className="text-xs font-normal text-slate-500">pairs</span></div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">{products.length} glove types</p>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-slate-600 block truncate">Inventory Cost Value</span>
          <div className="text-lg sm:text-2xl font-black text-slate-800 mt-1 truncate">{formatCurrency(totalStockCost, settings.currency)}</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">At manufacturing cost</p>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-emerald-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-emerald-700 block truncate">Retail / Sale Value</span>
          <div className="text-lg sm:text-2xl font-black text-emerald-600 mt-1 truncate">{formatCurrency(totalStockRetail, settings.currency)}</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Expected revenue</p>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-rose-100 shadow-xs min-w-0">
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-rose-700 block truncate">Low Stock Attention</span>
          <div className="text-lg sm:text-2xl font-black text-rose-600 mt-1 truncate">{lowStockCount} Models</div>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">Below min threshold</p>
        </div>
      </div>

      {/* Main Stock Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {/* Header and Tabs */}
        <div className="p-3.5 sm:p-5 border-b border-slate-200 space-y-3 sm:space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 text-base sm:text-lg">Inventory &amp; Automated Stock Ledger</h3>
              <p className="text-xs text-slate-500">
                Stock is never manually edited. It automatically updates when cutting is received (+) or sale invoice is billed (-).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {products.length === 0 && (
                <button
                  onClick={loadFactoryPresets}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  <span>Load Factory Presets</span>
                </button>
              )}

              <button
                onClick={handleOpenAdd}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Glove Model</span>
              </button>
            </div>
          </div>

          {/* Tab Selector & Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl overflow-x-auto max-w-full">
              <button
                onClick={() => setActiveTab('products')}
                className={`px-3 sm:px-4 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'products'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Finished Gloves Catalog ({products.length})
              </button>
              <button
                onClick={() => setActiveTab('ledger')}
                className={`px-3 sm:px-4 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                  activeTab === 'ledger'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Automated Stock Ledger ({stockLedger.length})
              </button>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search gloves, leather, size..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-300"
              />
            </div>
          </div>
        </div>

        {/* TAB 1: PRODUCTS LIST */}
        {activeTab === 'products' && (
          <div>
            {filteredProducts.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-sm">
                <Boxes className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p>No glove products defined yet.</p>
                <button
                  onClick={handleOpenAdd}
                  className="mt-3 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  + Add your first leather glove model
                </button>
              </div>
            ) : (
              <>
                {/* Mobile Cards (<= 768px) */}
                <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
                  {filteredProducts.map(p => {
                    const isLow = p.currentStock < p.lowStockLimit;
                    const isZero = p.currentStock === 0;
                    return (
                      <div key={`${p.id}-mob`} className="p-3.5 bg-white space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">{p.gloveName}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5 erp-wrap-text">
                              {p.size} &bull; {p.color} &bull; {p.leatherType}
                            </div>
                          </div>
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black inline-flex items-center gap-1 shrink-0 ${
                            isZero
                              ? 'bg-rose-100 text-rose-700 border border-rose-300'
                              : isLow
                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          }`}>
                            {isLow && <AlertTriangle className="w-3 h-3" />}
                            {p.currentStock} pairs
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px]">
                          <div className="text-slate-600 space-x-2">
                            <span>Cost: <strong>{formatCurrency(p.purchasePrice, settings.currency)}</strong></span>
                            <span className="text-blue-700">Sale: <strong>{formatCurrency(p.salePrice, settings.currency)}</strong></span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => handleOpenEdit(p)}
                              className="p-1.5 rounded-lg bg-slate-100 text-slate-700 cursor-pointer"
                              title="Edit Model"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            {canDeleteRecords && (
                              <button
                                onClick={() => handleRequestDelete(p)}
                                className="p-1.5 rounded-lg bg-rose-50 text-rose-600 cursor-pointer"
                                title="Delete Model"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table (>= 769px) */}
                <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="py-3 px-4">Glove Model</th>
                        <th className="py-3 px-4">Size &amp; Color</th>
                        <th className="py-3 px-4">Leather Type</th>
                        <th className="py-3 px-4 text-center">Current Stock</th>
                        <th className="py-3 px-4 text-right">Cost Rate</th>
                        <th className="py-3 px-4 text-right">Selling Rate</th>
                        <th className="py-3 px-4 text-center">Alert Limit</th>
                        <th className="py-3 px-4 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredProducts.map(p => {
                        const isLow = p.currentStock < p.lowStockLimit;
                        const isZero = p.currentStock === 0;

                        return (
                          <tr key={p.id} className="hover:bg-slate-50/70 transition">
                            <td className="py-3.5 px-4 font-bold text-slate-900">
                              {p.gloveName}
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="font-semibold bg-slate-100 px-2 py-0.5 rounded text-slate-700 text-xs mr-2">
                                {p.size}
                              </span>
                              <span className="text-slate-600">{p.color}</span>
                            </td>
                            <td className="py-3.5 px-4 text-slate-600 font-medium">
                              {p.leatherType}
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              <span className={`px-3 py-1 rounded-full text-xs font-black inline-flex items-center gap-1 ${
                                isZero
                                  ? 'bg-rose-100 text-rose-700 border border-rose-300'
                                  : isLow
                                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                    : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                              }`}>
                                {isLow && <AlertTriangle className="w-3 h-3" />}
                                {p.currentStock} pairs
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right text-slate-600">
                              {formatCurrency(p.purchasePrice, settings.currency)}
                            </td>
                            <td className="py-3.5 px-4 text-right font-black text-blue-700">
                              {formatCurrency(p.salePrice, settings.currency)}
                            </td>
                            <td className="py-3.5 px-4 text-center text-slate-400 font-semibold">
                              {p.lowStockLimit} pairs
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  onClick={() => handleOpenEdit(p)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                                  title="Edit Model"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                {canDeleteRecords && (
                                  <button
                                    onClick={() => handleRequestDelete(p)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                    title="Delete Model"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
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
              </>
            )}

            {/* Collapsible Deleted Products Archive & Restore */}
            {deletedProductsList && deletedProductsList.length > 0 && (
              <div className="border-t border-slate-200 bg-slate-50/70 p-4 sm:p-5">
                <button
                  type="button"
                  onClick={() => setShowDeletedProducts(!showDeletedProducts)}
                  className="flex w-full items-center justify-between text-left text-xs font-bold text-slate-700 hover:text-slate-900 transition cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <Trash2 className="h-4 w-4 text-slate-400" />
                    <span>Deleted Products Archive ({deletedProductsList.length}) - View &amp; Restore</span>
                  </div>
                  {showDeletedProducts ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>

                {showDeletedProducts && (
                  <div className="mt-3 space-y-2">
                    <p className="text-[11px] text-slate-500">
                      Permanently deleted products are blocked from re-seeding or reappearing in Ready Stock after refresh. You can restore an item below.
                    </p>
                    <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
                      {deletedProductsList.map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-2 p-3 text-xs">
                          <div className="min-w-0">
                            <span className="font-bold text-slate-800 erp-wrap-text">{item.displayName || item.name}</span>
                            <span className="ml-2 text-[10px] text-slate-400">
                              Deleted on {new Date(item.deletedAt).toLocaleDateString()}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={restoringName === item.name}
                            onClick={async () => {
                              try {
                                setRestoringName(item.name);
                                await restoreArticle(item.displayName || item.name);
                              } catch (err) {
                                console.error('Error restoring product:', err);
                              } finally {
                                setRestoringName(null);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100 transition cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            <RotateCcw className="h-3.5 w-3.5 text-blue-600" />
                            <span>{restoringName === item.name ? 'Restoring...' : 'Restore'}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: AUDIT STOCK LEDGER */}
        {activeTab === 'ledger' && (
          <div>
            {filteredLedger.length === 0 ? (
              <div className="py-16 text-center text-slate-400 text-sm">
                <History className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p>No stock ledger movements logged yet. Stock moves automatically on cutting receipt and sales delivery.</p>
              </div>
            ) : (
              <>
                {/* Mobile Cards (<= 768px) */}
                <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
                  {filteredLedger.map(entry => (
                    <div key={`${entry.id}-mob`} className="p-3.5 bg-white space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">{entry.productName}</div>
                          <div className="text-[11px] text-slate-500">
                            {formatDate(entry.date)} {entry.orderNo ? `• #${entry.orderNo}` : ''}
                          </div>
                        </div>
                        <span className={`text-[14px] font-black shrink-0 ${
                          entry.type === 'cutting_received' || entry.type === 'in' ? 'text-emerald-600' : 'text-rose-600'
                        }`}>
                          {entry.type === 'cutting_received' || entry.type === 'in' ? `+${entry.qty}` : `-${entry.qty}`} pairs
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          entry.type === 'cutting_received' || entry.type === 'in'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}>
                          {entry.type === 'cutting_received' ? 'Stock In' : 'Stock Out'}
                        </span>
                        <span className="text-slate-500 erp-wrap-text text-right">{entry.notes}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table (>= 769px) */}
                <DragScrollDiv className="erp-desktop-only overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Glove Type &amp; Spec</th>
                        <th className="py-3 px-4">Movement Type</th>
                        <th className="py-3 px-4 text-center">Quantity</th>
                        <th className="py-3 px-4">Order / Reference</th>
                        <th className="py-3 px-4">Audit Description</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLedger.map(entry => (
                        <tr key={entry.id} className="hover:bg-slate-50/70 transition">
                          <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                            {formatDate(entry.date)}
                          </td>
                          <td className="py-3 px-4 font-bold text-slate-900">
                            {entry.productName}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              entry.type === 'cutting_received' || entry.type === 'in'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}>
                              {entry.type === 'cutting_received' ? 'Stock In (Cutting Received)' : 'Stock Out (Sale Delivery)'}
                            </span>
                          </td>
                          <td className={`py-3 px-4 text-center font-black ${
                            entry.type === 'cutting_received' || entry.type === 'in' ? 'text-emerald-600' : 'text-rose-600'
                          }`}>
                            {entry.type === 'cutting_received' || entry.type === 'in' ? `+${entry.qty}` : `-${entry.qty}`} pairs
                          </td>
                          <td className="py-3 px-4 font-mono font-bold text-blue-700">
                            {entry.orderNo ? `#${entry.orderNo}` : '-'}
                          </td>
                          <td className="py-3 px-4 text-slate-500">
                            {entry.notes}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DragScrollDiv>
              </>
            )}
          </div>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      {isAddProductOpen && (
        <div 
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsAddProductOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto max-h-[92vh] flex flex-col"
          >
            <div className="px-6 py-4 bg-blue-600 text-white flex items-center justify-between shrink-0">
              <h3 className="font-bold text-lg">
                {editingProduct ? 'Edit Glove Model' : 'Add New Glove Model'}
              </h3>
              <button
                onClick={() => setIsAddProductOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 text-white transition cursor-pointer"
                title="Close / Back (Esc)"
                aria-label="Close / Back"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Glove Name / Model *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Heavy Duty Driver Gloves"
                  value={gloveName}
                  onChange={e => setGloveName(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-semibold rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Standard Size
                  </label>
                  <select
                    value={size}
                    onChange={e => setSize(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="S">S (Small)</option>
                    <option value="M">M (Medium)</option>
                    <option value="L">L (Large)</option>
                    <option value="XL">XL (Extra Large)</option>
                    <option value="XXL">XXL</option>
                    <option value="10 inch">10 Inch</option>
                    <option value="14 inch">14 Inch</option>
                    <option value="16 inch">16 Inch</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Color
                  </label>
                  <input
                    type="text"
                    value={color}
                    onChange={e => setColor(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Leather Type
                </label>
                <select
                  value={leatherType}
                  onChange={e => setLeatherType(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                >
                  <option value="Goatskin Leather">Goatskin Leather</option>
                  <option value="Cowhide Split Leather">Cowhide Split Leather</option>
                  <option value="Sheep Nappa">Sheep Nappa</option>
                  <option value="Buffalo Grain">Buffalo Grain</option>
                  <option value="Deerskin">Deerskin</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Est. Manufacturing Cost ({settings.currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Cost price"
                    value={purchasePrice}
                    onFocus={e => e.target.select()}
                    onChange={e => setPurchasePrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-semibold rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Sale Rate / Pair ({settings.currency}) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="any"
                    placeholder="Sale rate"
                    value={salePrice}
                    onFocus={e => e.target.select()}
                    onChange={e => setSalePrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-black text-blue-700 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Low Stock Alert Level
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Alert threshold"
                  value={lowStockLimit}
                  onFocus={e => e.target.select()}
                  onChange={e => setLowStockLimit(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-bold text-rose-700 rounded-xl border border-slate-300"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddProductOpen(false)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Cancel / Back</span>
                </button>
                <button
                  type="submit"
                  disabled={isSaveLocked}
                  className="px-5 py-2 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white shadow-sm transition active:scale-95 cursor-pointer"
                >
                  {isSaveLocked ? 'Saving...' : editingProduct ? 'Update Model' : 'Save Glove Model'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ActionConfirmModal
        isOpen={Boolean(confirmModal)}
        mode={confirmModal?.mode || 'confirm'}
        title={confirmModal?.title || ''}
        message={confirmModal?.message || ''}
        itemLabel={confirmModal?.itemLabel}
        onClose={() => setConfirmModal(null)}
        onConfirm={confirmModal?.onConfirm}
      />
    </div>
  );
};
