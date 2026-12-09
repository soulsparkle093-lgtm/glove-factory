import React, { useEffect, useState } from 'react';
import { AlertCircle, Trash2, X } from 'lucide-react';

interface DeleteCategoryConfirmModalProps {
  isOpen: boolean;
  categoryKey: string;
  categoryName: string;
  partyCount: number;
  isDeleting?: boolean;
  onClose: () => void;
  onConfirmDelete: (moveToKey: string) => Promise<void> | void;
}

export const DeleteCategoryConfirmModal: React.FC<DeleteCategoryConfirmModalProps> = ({
  isOpen,
  categoryKey,
  categoryName,
  partyCount,
  isDeleting = false,
  onClose,
  onConfirmDelete
}) => {
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setErrorMsg('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeleting) onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, isDeleting, onClose]);

  if (!isOpen) return null;

  const isDeletingOtherItself =
    categoryKey === 'other' || categoryName.trim().toLowerCase() === 'other';
  const targetMoveKey = isDeletingOtherItself ? 'all' : 'other';
  const actionBtnLabel =
    partyCount > 0
      ? isDeletingOtherItself
        ? 'Move Parties to All + Delete Category'
        : 'Move Parties to Other + Delete Category'
      : 'Delete Category';

  const handleConfirm = async () => {
    if (isDeleting) return;
    setErrorMsg('');
    try {
      await onConfirmDelete(targetMoveKey);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not delete category.');
    }
  };

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget && !isDeleting) onClose();
      }}
      className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-rose-200"
      >
        <div className="px-5 py-4 bg-rose-50 border-b border-rose-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
              <Trash2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-rose-950 truncate">
                Delete Category — {categoryName}
              </h3>
              <p className="text-[11px] font-bold text-rose-700">
                {partyCount} {partyCount === 1 ? 'Party' : 'Parties'} in this category
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-100 hover:text-rose-700 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs">
          <div className="text-sm font-black text-slate-900">
            Is Category &lsquo;{categoryName}&rsquo; ko delete karna hai? Is ki parties kahan jayengi?
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-700 leading-relaxed">
            {partyCount > 0 ? (
              isDeletingOtherItself ? (
                <span>
                  Is category mein <strong>{partyCount}</strong>{' '}
                  {partyCount === 1 ? 'party hai' : 'parties hain'}. Category delete karne par{' '}
                  <strong>koi bhi party delete nahi hogi</strong> — sabhi parties{' '}
                  <strong>All (General)</strong> mein safe rahengi.
                </span>
              ) : (
                <span>
                  Is category mein <strong>{partyCount}</strong>{' '}
                  {partyCount === 1 ? 'party hai' : 'parties hain'}. Category delete karne par{' '}
                  <strong>koi bhi party delete nahi hogi</strong> — sabhi parties{' '}
                  <strong>Other</strong> category mein move ho jayengi.
                </span>
              )
            ) : (
              <span>
                Is category mein abhi koi party nahi hai. Sirf yeh category filter chip is ledger se remove hoga.
              </span>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={handleConfirm}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-50"
          >
            {isDeleting ? 'Deleting...' : actionBtnLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
