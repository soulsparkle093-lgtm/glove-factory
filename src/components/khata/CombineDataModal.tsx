import React, { useEffect, useRef, useState } from 'react';
import { Check, Layers, MoreVertical, Pencil, Trash2, X } from 'lucide-react';

export interface CombineCategoryOption {
  key: string;
  name: string;
  count: number;
  colorDotClass?: string;
}

interface CombineDataModalProps {
  isOpen: boolean;
  ledgerTitle: string;
  categories: CombineCategoryOption[];
  initialSelectedKeys?: string[];
  accentTheme?: 'blue' | 'orange';
  onClose: () => void;
  onShowCombined: (selectedKeys: string[]) => void;
  onEditCategory?: (categoryKey: string) => void;
  onDeleteCategory?: (categoryKey: string) => void;
}

export const CombineDataModal: React.FC<CombineDataModalProps> = ({
  isOpen,
  ledgerTitle,
  categories,
  initialSelectedKeys = [],
  accentTheme = 'blue',
  onClose,
  onShowCombined,
  onEditCategory,
  onDeleteCategory
}) => {
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [openRowMenuKey, setOpenRowMenuKey] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const validSet = new Set(categories.map(c => c.key));
      setSelectedKeys(initialSelectedKeys.filter(k => validSet.has(k)));
      setOpenRowMenuKey(null);
    } else if (isOpen) {
      const validSet = new Set(categories.map(c => c.key));
      setSelectedKeys(prev => {
        const filtered = prev.filter(k => validSet.has(k));
        return filtered.length === prev.length ? prev : filtered;
      });
    } else {
      setOpenRowMenuKey(null);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, categories, initialSelectedKeys]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (openRowMenuKey) {
          setOpenRowMenuKey(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose, openRowMenuKey]);

  if (!isOpen) return null;

  const toggleKey = (key: string) => {
    setOpenRowMenuKey(null);
    setSelectedKeys(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));
  };

  const canApply = selectedKeys.length >= 2;
  const headerGradient =
    accentTheme === 'orange'
      ? 'bg-gradient-to-r from-orange-500 to-purple-600'
      : 'bg-blue-600';
  const showCategoryMenu = Boolean(onEditCategory || onDeleteCategory);

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[135] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
    >
      <div
        onClick={e => {
          e.stopPropagation();
          setOpenRowMenuKey(null);
        }}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
      >
        <div className={`px-5 py-4 ${headerGradient} text-white flex items-center justify-between`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <Layers className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-black text-sm sm:text-base truncate">
                Kin Categories ka Combine Data dekhna hai?
              </h3>
              <p className="text-[11px] text-white/85 truncate">{ledgerTitle} — View / Filter Only</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-white/20 rounded-lg cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs">
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-black flex items-center justify-between ${
              canApply
                ? 'bg-blue-50 border-blue-200 text-blue-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <span>Kam se kam 2 categories tick karein ({selectedKeys.length} selected)</span>
          </div>

          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {categories.length === 0 ? (
              <div className="py-6 text-center text-slate-400 font-semibold">
                No categories available to combine.
              </div>
            ) : (
              categories.map(cat => {
                const isChecked = selectedKeys.includes(cat.key);
                const isMenuOpen = openRowMenuKey === cat.key;
                return (
                  <div
                    key={cat.key}
                    role="checkbox"
                    tabIndex={0}
                    aria-checked={isChecked}
                    onClick={() => toggleKey(cat.key)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleKey(cat.key);
                      }
                    }}
                    className={`relative w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border-2 text-left transition cursor-pointer select-none ${
                      isChecked
                        ? 'bg-blue-50 border-blue-500 text-blue-950 hover:bg-blue-100/70'
                        : 'bg-white border-slate-200 text-slate-800 hover:bg-blue-50 hover:border-blue-300'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-6 h-6 min-w-[24px] min-h-[24px] rounded-md border-2 flex items-center justify-center shrink-0 transition ${
                          isChecked
                            ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                            : 'bg-white border-slate-400 text-transparent'
                        }`}
                      >
                        <Check className="w-4 h-4 stroke-[3]" />
                      </span>
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${cat.colorDotClass || 'bg-slate-400'}`}
                      />
                      <span className="font-bold text-xs sm:text-sm truncate">{cat.name}</span>
                    </div>
                    <div
                      className="flex items-center gap-1.5 shrink-0"
                      onClick={e => e.stopPropagation()}
                    >
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[11px]">
                        {cat.count}
                      </span>
                      {showCategoryMenu && (
                        <div className="relative">
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setOpenRowMenuKey(prev => (prev === cat.key ? null : cat.key));
                            }}
                            title={`Options for ${cat.name}`}
                            aria-label={`Options for ${cat.name}`}
                            className="p-1.5 rounded-lg hover:bg-slate-200/80 text-slate-500 hover:text-slate-800 cursor-pointer"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                          {isMenuOpen && (
                            <div
                              onClick={e => e.stopPropagation()}
                              className="absolute right-0 top-full mt-1 w-40 rounded-xl border border-slate-200 bg-white shadow-xl py-1 z-50"
                            >
                              {onEditCategory && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenRowMenuKey(null);
                                    onEditCategory(cat.key);
                                  }}
                                  className="w-full px-3 py-1.5 text-left text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>Edit Name</span>
                                </button>
                              )}
                              {onDeleteCategory && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenRowMenuKey(null);
                                    onDeleteCategory(cat.key);
                                  }}
                                  className="w-full px-3 py-1.5 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete Category</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canApply}
            onClick={() => {
              if (!canApply) return;
              onShowCombined(selectedKeys);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-black shadow-xs transition ${
              canApply
                ? 'bg-blue-700 hover:bg-blue-800 text-white cursor-pointer'
                : 'bg-slate-200 text-slate-500 cursor-not-allowed'
            }`}
          >
            {canApply ? `Show Combined (${selectedKeys.length})` : 'Pehle 2 tick karein'}
          </button>
        </div>
      </div>
    </div>
  );
};
