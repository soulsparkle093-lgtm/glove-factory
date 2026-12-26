import React, { useEffect } from 'react';
import { Eye, FileText, X } from 'lucide-react';

export type AllPartiesPdfFilterMode = 'without_zero' | 'with_zero' | 'only_get' | 'only_give';

interface AllPartiesPdfOptionsModalProps {
  isOpen: boolean;
  mode?: 'pdf' | 'report';
  title?: string;
  subtitle?: string;
  entityLabel?: string;
  giveFirst?: boolean;
  zeroCount?: number;
  totalCount?: number;
  youWillGetCount?: number;
  youWillGiveCount?: number;
  onSelect: (includeZeroBalance: boolean) => void;
  onSelectFilter?: (filterMode: AllPartiesPdfFilterMode) => void;
  onClose: () => void;
}

export const AllPartiesPdfOptionsModal: React.FC<AllPartiesPdfOptionsModalProps> = ({
  isOpen,
  mode = 'pdf',
  title = 'All Parties PDF Options',
  subtitle = 'Choose which parties to include:',
  entityLabel = 'Parties',
  giveFirst = false,
  zeroCount = 0,
  totalCount = 0,
  youWillGetCount = 0,
  youWillGiveCount = 0,
  onSelect,
  onSelectFilter,
  onClose
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const nonZeroCount = Math.max(0, totalCount - zeroCount);

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[105] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="bg-white w-full max-w-sm rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
      >
        <div className="bg-blue-700 text-white px-4 py-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {mode === 'report' ? (
              <Eye className="w-4 h-4 shrink-0" />
            ) : (
              <FileText className="w-4 h-4 shrink-0" />
            )}
            <h3 className="text-[15px] font-bold truncate">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="space-y-1">
            <p className="text-[14px] font-bold text-slate-900">{subtitle}</p>
            {totalCount > 0 && (
              <p className="text-xs font-medium text-slate-500">
                Remaining Balance: <strong className="text-slate-800">{nonZeroCount}</strong> · Settled (0):{' '}
                <strong className="text-slate-800">{zeroCount}</strong>
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => (onSelectFilter ? onSelectFilter('without_zero') : onSelect(false))}
              className="w-full px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[13px] font-bold cursor-pointer transition text-center shadow-xs"
            >
              WITHOUT ZERO — Only Remaining ({nonZeroCount})
            </button>
            <button
              type="button"
              onClick={() => (onSelectFilter ? onSelectFilter('with_zero') : onSelect(true))}
              className="w-full px-4 py-2.5 rounded-xl bg-white hover:bg-blue-50 text-blue-800 border border-blue-300 text-[13px] font-bold cursor-pointer transition text-center"
            >
              WITH ZERO — All {entityLabel} ({totalCount})
            </button>
            {onSelectFilter && (
              giveFirst ? (
                <>
                  <button
                    type="button"
                    onClick={() => onSelectFilter('only_give')}
                    className="w-full px-4 py-2.5 rounded-xl bg-green-50 hover:bg-green-100 text-[#16A34A] border border-green-300 text-[13px] font-bold cursor-pointer transition text-center"
                  >
                    ONLY YOU WILL GIVE ({youWillGiveCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectFilter('only_get')}
                    className="w-full px-4 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-[#DC2626] border border-red-300 text-[13px] font-bold cursor-pointer transition text-center"
                  >
                    ONLY YOU WILL GET ({youWillGetCount})
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onSelectFilter('only_get')}
                    className="w-full px-4 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-[#DC2626] border border-red-300 text-[13px] font-bold cursor-pointer transition text-center"
                  >
                    ONLY YOU WILL GET ({youWillGetCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectFilter('only_give')}
                    className="w-full px-4 py-2.5 rounded-xl bg-green-50 hover:bg-green-100 text-[#16A34A] border border-green-300 text-[13px] font-bold cursor-pointer transition text-center"
                  >
                    ONLY YOU WILL GIVE ({youWillGiveCount})
                  </button>
                </>
              )
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-full px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[13px] font-bold cursor-pointer transition text-center"
            >
              CANCEL
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
