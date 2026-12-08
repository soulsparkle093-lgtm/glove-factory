import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Edit2, Plus, Trash2 } from 'lucide-react';
import { CustomPartyCategory } from '../../types/factory';

export interface UnifiedPartyCategoryOption {
  key: string;
  name: string;
  count: number;
  colorDotClass?: string;
  isBuiltIn: boolean;
  customCat?: CustomPartyCategory;
}

interface UnifiedPartyCategoryDropdownProps {
  label?: string;
  categories: UnifiedPartyCategoryOption[];
  value: string;
  onChange: (categoryKey: string) => void;
  onAddCategory: () => void;
  onRenameCategory: (categoryKey: string) => void;
  onDeleteCategory: (categoryKey: string) => void;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
}

export const UnifiedPartyCategoryDropdown: React.FC<UnifiedPartyCategoryDropdownProps> = ({
  label = 'Party Type / Category',
  categories,
  value,
  onChange,
  onAddCategory,
  onRenameCategory,
  onDeleteCategory,
  required = true,
  disabled = false,
  placeholder = '-- Select Category --'
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const [isOpen, setIsOpen] = useState(false);
  const [actionRevealedKey, setActionRevealedKey] = useState<string | null>(null);

  const selectedOption = categories.find(c => c.key === value) || null;

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setActionRevealedKey(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setActionRevealedKey(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const startLongPress = (key: string) => {
    clearLongPress();
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setActionRevealedKey(prev => (prev === key ? null : key));
    }, 450);
  };

  return (
    <div ref={containerRef} className="relative">
      <label className="block text-xs font-bold text-slate-700 mb-1">
        {label} {required && <span className="text-rose-500">*</span>}
      </label>

      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setIsOpen(prev => !prev);
        }}
        className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white font-semibold text-left flex items-center justify-between gap-2 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 disabled:bg-slate-100 disabled:cursor-not-allowed cursor-pointer"
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {selectedOption ? (
            <>
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  selectedOption.colorDotClass || 'bg-blue-500'
                }`}
              />
              <span className="truncate text-slate-900">{selectedOption.name}</span>
              <span className="text-[11px] font-bold text-slate-400 shrink-0">
                ({selectedOption.count})
              </span>
            </>
          ) : (
            <span className="text-slate-400">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && !disabled && (
        <div className="absolute left-0 right-0 mt-1.5 z-[110] bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden flex flex-col">
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
            {categories.length === 0 ? (
              <div className="px-3 py-3 text-xs text-slate-500 text-center">
                No categories available. Add a new category below.
              </div>
            ) : (
              categories.map(cat => {
                const isSelected = cat.key === value;
                const isRevealed = actionRevealedKey === cat.key;
                return (
                  <div
                    key={cat.key}
                    onDoubleClick={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      setActionRevealedKey(prev => (prev === cat.key ? null : cat.key));
                    }}
                    onPointerDown={() => startLongPress(cat.key)}
                    onPointerUp={clearLongPress}
                    onPointerLeave={clearLongPress}
                    onPointerCancel={clearLongPress}
                    className={`px-3 py-2 flex items-center justify-between gap-2 text-xs transition select-none ${
                      isSelected ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (longPressTriggeredRef.current) {
                          longPressTriggeredRef.current = false;
                          return;
                        }
                        onChange(cat.key);
                        setActionRevealedKey(null);
                        setIsOpen(false);
                      }}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          cat.colorDotClass || 'bg-blue-500'
                        }`}
                      />
                      <span className="font-bold text-slate-800 truncate">{cat.name}</span>
                      <span className="text-[11px] font-bold text-slate-400 shrink-0">
                        ({cat.count})
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                    </button>

                    {isRevealed && (
                      <div
                        onClick={e => e.stopPropagation()}
                        className="flex items-center gap-1 shrink-0"
                      >
                        <button
                          type="button"
                          onClick={e => {
                            e.preventDefault();
                            e.stopPropagation();
                            onRenameCategory(cat.key);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-800 font-bold text-[10px] cursor-pointer"
                          title={`Rename ${cat.name}`}
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>Rename</span>
                        </button>
                        <button
                          type="button"
                          onClick={e => {
                            e.preventDefault();
                            e.stopPropagation();
                            onDeleteCategory(cat.key);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold text-[10px] cursor-pointer"
                          title={`Delete ${cat.name}`}
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="px-3 py-1 bg-slate-50 border-t border-slate-100 text-[10px] font-semibold text-slate-400 text-center">
            Double-click or press &amp; hold any category for Rename / Delete
          </div>

          <button
            type="button"
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              onAddCategory();
            }}
            className="w-full px-3 py-2.5 bg-emerald-50 hover:bg-emerald-100 border-t border-emerald-200 text-emerald-800 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-700" />
            <span>+ Add New Category...</span>
          </button>
        </div>
      )}
    </div>
  );
};
