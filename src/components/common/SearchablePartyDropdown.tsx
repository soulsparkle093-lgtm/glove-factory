import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Building2, Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { ExportPartyCategory, Party, PartyType } from '../../types/factory';
import {
  buildMasterPartyOptions,
  findSimilarParties,
  normalizePartyName,
  PartyLikeOption
} from '../../utils/partySimilarity';

export interface SelectedPartyResult {
  partyId?: string;
  name: string;
  phone?: string;
  address?: string;
  ledgerScope?: 'local' | 'export';
  party?: Party;
}

interface SearchablePartyDropdownProps {
  value: string;
  onChangeName?: (name: string) => void;
  onSelectParty: (result: SelectedPartyResult) => void;
  onClearSelection?: () => void;
  onRequestCreateNew?: (typedText: string) => void;
  placeholder?: string;
  label?: string;
  required?: boolean;
  ledgerFilter?: 'all' | 'export' | 'local';
  defaultCreateScope?: 'export' | 'local';
  lockCreateScope?: boolean;
  defaultCreateCategory?: string;
  allowCreateNew?: boolean;
  strictSelectOnly?: boolean;
  disabled?: boolean;
  className?: string;
}

export const SearchablePartyDropdown: React.FC<SearchablePartyDropdownProps> = ({
  value,
  onChangeName,
  onSelectParty,
  onClearSelection,
  onRequestCreateNew,
  placeholder = 'Search or select company A–Z...',
  label,
  required = false,
  ledgerFilter = 'all',
  defaultCreateScope = 'export',
  lockCreateScope = false,
  defaultCreateCategory = 'customer',
  allowCreateNew = true,
  strictSelectOnly = false,
  disabled = false,
  className = ''
}) => {
  const { parties, orders, orderCompanies, customPartyCategories, settings, addParty, showToast } = useFactory();
  const containerRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [searchText, setSearchText] = useState(value || '');

  // Inline Create New Party modal inside dropdown (when parent does not handle onRequestCreateNew)
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newScope, setNewScope] = useState<'export' | 'local'>(defaultCreateScope);
  const [newCategory, setNewCategory] = useState<string>(defaultCreateCategory);
  const [newOpening, setNewOpening] = useState('');
  const [similarPrompt, setSimilarPrompt] = useState<{
    candidateName: string;
    bestMatch: PartyLikeOption;
  } | null>(null);

  useEffect(() => {
    setSearchText(value || '');
  }, [value]);

  useEffect(() => {
    setNewScope(defaultCreateScope);
  }, [defaultCreateScope]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        if (strictSelectOnly) {
          setSearchText(value || '');
        }
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [strictSelectOnly, value]);

  // Unified Party Master options A–Z across Parties + Order Companies + Orders
  const allOptions = useMemo<PartyLikeOption[]>(
    () => buildMasterPartyOptions(parties, orderCompanies, orders, ledgerFilter),
    [parties, orderCompanies, orders, ledgerFilter]
  );

  // When searching, show matching options A-Z; when dropdown first opens with selected value, still allow seeing full list if search equals exact value or filter cleanly
  const filteredOptions = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return allOptions;
    if (strictSelectOnly && value && normalizePartyName(searchText) === normalizePartyName(value)) {
      return allOptions;
    }
    return allOptions.filter(
      o =>
        o.name.toLowerCase().includes(q) ||
        (o.phone || '').toLowerCase().includes(q) ||
        (o.address || '').toLowerCase().includes(q)
    );
  }, [allOptions, searchText, strictSelectOnly, value]);

  const handleChooseOption = (opt: PartyLikeOption) => {
    setSearchText(opt.name);
    setIsOpen(false);
    onChangeName?.(opt.name);
    onSelectParty({
      partyId: opt.rawParty?.id,
      name: opt.name,
      phone: opt.phone,
      address: opt.address,
      ledgerScope: opt.ledgerScope,
      party: opt.rawParty
    });
  };

  const handleClear = () => {
    setSearchText('');
    onChangeName?.('');
    onClearSelection?.();
    setIsOpen(true);
  };

  const openCreateNewModal = () => {
    const typed = searchText.trim();
    setIsOpen(false);
    if (onRequestCreateNew) {
      onRequestCreateNew(typed);
      return;
    }
    // Always start fresh when creating a new company
    setNewName('');
    setNewPhone('');
    setNewAddress('');
    setNewScope(defaultCreateScope);
    setNewCategory(defaultCreateCategory || 'customer');
    setNewOpening('');
    setSimilarPrompt(null);
    setIsCreateOpen(true);
  };

  const finalizeCreateParty = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;

    const effectiveScope: 'export' | 'local' = lockCreateScope ? defaultCreateScope : newScope;
    const isBuiltin = ['customer', 'supplier', 'bank', 'cutter_maker'].includes(newCategory);
    const derivedType: PartyType =
      effectiveScope === 'local'
        ? newCategory === 'supplier' || newCategory === 'cutter_maker'
          ? newCategory
          : 'customer'
        : newCategory === 'supplier'
          ? 'supplier'
          : 'buyer';
    const exportCat: ExportPartyCategory =
      newCategory === 'supplier' || newCategory === 'bank' ? newCategory : 'customer';

    const createdParty = addParty({
      name: trimmed,
      phone: newPhone.trim(),
      address: newAddress.trim() || undefined,
      type: derivedType,
      ledgerScope: effectiveScope,
      exportCategory: effectiveScope === 'export' ? exportCat : undefined,
      customCategory: !isBuiltin ? newCategory : undefined,
      openingBalance: parseFloat(newOpening) || 0
    });

    onChangeName?.(trimmed);
    onSelectParty({
      partyId: createdParty.id,
      name: createdParty.name,
      phone: createdParty.phone || undefined,
      address: createdParty.address || undefined,
      ledgerScope: effectiveScope,
      party: createdParty
    });
    setSearchText(trimmed);
    setSimilarPrompt(null);
    setIsCreateOpen(false);
    showToast('New Company Created - Ledger Added Successfully', 'success');
  };

  const handleSubmitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;

    // Exact match check -> select existing directly
    const exactMatch = allOptions.find(
      o => normalizePartyName(o.name) === normalizePartyName(trimmed)
    );
    if (exactMatch) {
      handleChooseOption(exactMatch);
      setIsCreateOpen(false);
      showToast(`Party ${exactMatch.name} Selected - Entry Added to Existing Ledger`, 'info');
      return;
    }

    // Fuzzy similarity check across existing parties & companies
    const similar = findSimilarParties(trimmed, allOptions, undefined, 0.78);
    if (similar.length > 0 && !similarPrompt) {
      setSimilarPrompt({
        candidateName: trimmed,
        bestMatch: similar[0].item
      });
      return;
    }

    finalizeCreateParty();
  };

  const effectiveModalScope: 'export' | 'local' = lockCreateScope ? defaultCreateScope : newScope;
  const customCatsForScope = (customPartyCategories || []).filter(
    c => c.ledgerScope === 'both' || c.ledgerScope === effectiveModalScope
  );
  const builtInCategoryDefs = (
    effectiveModalScope === 'export'
      ? [
          { key: 'customer', defName: 'Customers' },
          { key: 'supplier', defName: 'Suppliers' },
          { key: 'bank', defName: 'Banks' }
        ]
      : [
          { key: 'customer', defName: 'Customers' },
          { key: 'supplier', defName: 'Leather Suppliers' },
          { key: 'cutter_maker', defName: 'Cutter Makers' }
        ]
  )
    .map(b => {
      const meta = settings.ledgerCategoryMeta?.[`${effectiveModalScope}_${b.key}`];
      if (meta?.deleted) return null;
      return { key: b.key, name: (meta?.name || b.defName).trim() };
    })
    .filter((x): x is { key: string; name: string } => Boolean(x));

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {label && (
        <label className="block text-xs font-bold text-slate-700 mb-1">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
      )}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          required={required}
          disabled={disabled}
          value={searchText}
          placeholder={placeholder}
          onFocus={() => setIsOpen(true)}
          onChange={e => {
            const val = e.target.value;
            setSearchText(val);
            setIsOpen(true);
            if (!strictSelectOnly) {
              onChangeName?.(val);
            } else if (!val.trim()) {
              onChangeName?.('');
              onClearSelection?.();
            }
            const exact = allOptions.find(
              o => normalizePartyName(o.name) === normalizePartyName(val)
            );
            if (exact) {
              onSelectParty({
                partyId: exact.rawParty?.id,
                name: exact.name,
                phone: exact.phone,
                address: exact.address,
                ledgerScope: exact.ledgerScope,
                party: exact.rawParty
              });
            }
          }}
          className="w-full pl-8 pr-14 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 bg-white disabled:bg-slate-100"
        />
        <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
          {searchText && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
              title="Clear selection"
              aria-label="Clear selection"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => setIsOpen(prev => !prev)}
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            aria-label="Toggle Party List"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {isOpen && !disabled && (
        <div className="absolute left-0 right-0 mt-1.5 z-50 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-68 flex flex-col">
          {ledgerFilter !== 'all' && (
            <div
              className={`px-3 py-1.5 border-b text-[10px] font-black uppercase tracking-wider flex items-center justify-between ${
                ledgerFilter === 'export'
                  ? 'bg-blue-50 border-blue-200 text-blue-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <span>
                {ledgerFilter === 'export'
                  ? 'Showing Export Parties Only'
                  : 'Showing Local Parties Only'}
              </span>
              <span>{filteredOptions.length} found</span>
            </div>
          )}
          <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <span>
              {ledgerFilter === 'export'
                ? `Export Companies (${filteredOptions.length})`
                : ledgerFilter === 'local'
                  ? `Local Parties (${filteredOptions.length})`
                  : `All Existing Companies (${filteredOptions.length})`}
            </span>
            <span>A–Z</span>
          </div>
          <div className="overflow-y-auto divide-y divide-slate-100 flex-1 max-h-48">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-3 text-xs text-slate-500 text-center">
                No matching company found for &ldquo;{searchText}&rdquo;
              </div>
            ) : (
              filteredOptions.map(opt => {
                const isSelected = Boolean(value) && normalizePartyName(opt.name) === normalizePartyName(value);
                const scopeBadge =
                  opt.source === 'company' || opt.source === 'order'
                    ? 'Orders'
                    : opt.ledgerScope === 'local'
                      ? 'Local'
                      : 'Export';
                return (
                  <button
                    key={`${opt.source}-${opt.id}`}
                    type="button"
                    onClick={() => handleChooseOption(opt)}
                    className={`w-full px-3 py-2 text-left hover:bg-blue-50 flex items-center justify-between gap-2 text-xs cursor-pointer ${
                      isSelected ? 'bg-blue-50/80' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span className="truncate">{opt.name}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 truncate flex items-center gap-1.5 mt-0.5">
                        <span
                          className={`px-1.5 py-0.2 rounded font-bold ${
                            scopeBadge === 'Local'
                              ? 'bg-emerald-50 text-emerald-700'
                              : scopeBadge === 'Orders'
                                ? 'bg-indigo-50 text-indigo-700'
                                : 'bg-blue-50 text-blue-700'
                          }`}
                        >
                          {scopeBadge}
                        </span>
                        {opt.phone && <span>• {opt.phone}</span>}
                        {opt.address && <span className="truncate">• {opt.address}</span>}
                      </div>
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          {allowCreateNew && (
            <button
              type="button"
              onClick={openCreateNewModal}
              className="w-full px-3 py-2.5 bg-emerald-50 hover:bg-emerald-100 border-t-2 border-emerald-200 text-emerald-800 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4 text-emerald-700" />
              <span>+ Add New Company</span>
            </button>
          )}
        </div>
      )}

      {/* Create New Party Modal with Fuzzy Duplicate Protection */}
      {isCreateOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget) setIsCreateOpen(false);
          }}
          className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
          >
            <div className="px-5 py-3.5 bg-emerald-600 text-white flex items-center justify-between">
              <h4 className="font-bold text-sm flex items-center gap-2">
                <Plus className="w-4 h-4" />
                <span>Add New Company</span>
              </h4>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {similarPrompt ? (
              <div className="p-5 space-y-4">
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs">
                    <p className="font-black text-amber-950">
                      Similar party already exists: &ldquo;{similarPrompt.bestMatch.name}&rdquo;
                    </p>
                    <p className="text-amber-800">
                      Did you mean <strong>{similarPrompt.bestMatch.name}</strong>? Selecting the existing party keeps all orders and ledger entries together cleanly.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      handleChooseOption(similarPrompt.bestMatch);
                      setSimilarPrompt(null);
                      setIsCreateOpen(false);
                      showToast(
                        `Party ${similarPrompt.bestMatch.name} Selected - Entry Added to Existing Ledger`,
                        'info'
                      );
                    }}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Select Existing
                  </button>
                  <button
                    type="button"
                    onClick={finalizeCreateParty}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Yes, Create New Anyway
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitCreate} className="p-5 space-y-3 text-xs">
                <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[11px]">
                  Creating New Company - This will create a new Ledger
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Company / Party Name *</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={newName}
                    onChange={e => setNewName(e.target.value)}
                    placeholder="Enter New Company Name"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Ledger Type {lockCreateScope && <span className="text-[10px] font-bold text-blue-700">(Locked)</span>}
                    </label>
                    <select
                      value={lockCreateScope ? defaultCreateScope : newScope}
                      disabled={lockCreateScope}
                      onChange={e => {
                        if (lockCreateScope) return;
                        setNewScope(e.target.value as 'export' | 'local');
                        setNewCategory('customer');
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold bg-white disabled:bg-slate-100 disabled:text-slate-700 disabled:cursor-not-allowed"
                    >
                      <option value="export">Export Ledger</option>
                      <option value="local">Local Ledger</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Category</label>
                    <select
                      value={newCategory}
                      onChange={e => setNewCategory(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold bg-white"
                    >
                      {builtInCategoryDefs.map(cat => (
                        <option key={cat.key} value={cat.key}>
                          {cat.name}
                        </option>
                      ))}
                      {customCatsForScope.map(cat => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Phone</label>
                    <input
                      type="text"
                      value={newPhone}
                      onChange={e => setNewPhone(e.target.value)}
                      placeholder="+92 / International"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Opening Balance</label>
                    <input
                      type="number"
                      step="any"
                      value={newOpening}
                      onChange={e => setNewOpening(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Country / Address</label>
                  <input
                    type="text"
                    value={newAddress}
                    onChange={e => setNewAddress(e.target.value)}
                    placeholder="Country, City or Factory Address"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsCreateOpen(false)}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 font-bold text-white cursor-pointer"
                  >
                    Save New Company
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
