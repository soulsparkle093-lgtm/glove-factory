import React from 'react';
import { Trash2, CheckSquare, Square } from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';

interface BulkDeleteBarProps {
  selectedCount: number;
  totalCount: number;
  allSelected?: boolean;
  onToggleSelectAll: () => void;
  onClearSelection: () => void;
  onDeleteSelected: () => void;
  deleteButtonLabel?: string;
  itemLabel?: string;
}

export const BulkDeleteBar: React.FC<BulkDeleteBarProps> = ({
  selectedCount,
  totalCount,
  allSelected: allSelectedProp,
  onToggleSelectAll,
  onClearSelection,
  onDeleteSelected,
  deleteButtonLabel,
  itemLabel = 'items'
}) => {
  const { canDeleteRecords } = useFactory();
  if (!canDeleteRecords || totalCount === 0) return null;
  const allSelected = allSelectedProp ?? (selectedCount > 0 && selectedCount === totalCount);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-3.5 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onToggleSelectAll}
          className="inline-flex items-center gap-1.5 font-bold text-slate-700 hover:text-blue-700 cursor-pointer"
        >
          {allSelected ? (
            <CheckSquare className="w-4 h-4 text-blue-600" />
          ) : (
            <Square className="w-4 h-4 text-slate-400" />
          )}
          <span>{allSelected ? 'Unselect All' : `Select All (${totalCount})`}</span>
        </button>
        {selectedCount > 0 && (
          <>
            <span className="inline-flex items-center rounded-full bg-blue-100 border border-blue-200 px-2.5 py-0.5 text-[11px] font-black text-blue-800">
              {selectedCount} {itemLabel} selected
            </span>
            <button
              type="button"
              onClick={onClearSelection}
              className="text-[11px] font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer"
            >
              Clear
            </button>
          </>
        )}
      </div>

      {selectedCount > 0 && (
        <button
          type="button"
          onClick={onDeleteSelected}
          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-3.5 py-1.5 text-xs font-black text-white shadow-xs cursor-pointer transition"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>{deleteButtonLabel || `Delete Selected (${selectedCount})`}</span>
        </button>
      )}
    </div>
  );
};
