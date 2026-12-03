import React, { useMemo, useState } from 'react';
import {
  Trash2,
  RotateCcw,
  Search,
  ShieldAlert,
  Clock,
  Layers,
  AlertTriangle,
  Lock,
  Eye,
  EyeOff,
  X
} from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import { RecycleBinItem } from '../types/factory';
import { PrivateKeyDeleteModal } from '../components/common/PrivateKeyDeleteModal';
import { DragScrollDiv } from '../hooks/useDragToScroll';

export const RecycleBinPage: React.FC = () => {
  const {
    recycleBin,
    restoreFromRecycleBin,
    deleteForeverFromRecycleBin,
    emptyRecycleBin,
    settings,
    currentUser,
    setActiveModule,
    showToast
  } = useFactory();

  const [searchQuery, setSearchQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState<string>('ALL');
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [itemToDeleteForever, setItemToDeleteForever] = useState<RecycleBinItem | null>(null);
  const [isEmptyModalOpen, setIsEmptyModalOpen] = useState(false);
  const [emptyAdminKeyInput, setEmptyAdminKeyInput] = useState('');
  const [showEmptyKey, setShowEmptyKey] = useState(false);
  const [emptyKeyError, setEmptyKeyError] = useState('');
  const [isEmptyingBin, setIsEmptyingBin] = useState(false);

  const distinctModules = useMemo(() => {
    const mods = Array.from(new Set(recycleBin.map(item => item.module).filter(Boolean)));
    return mods.sort((a, b) => a.localeCompare(b));
  }, [recycleBin]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recycleBin.filter(item => {
      if (moduleFilter !== 'ALL' && item.module !== moduleFilter) return false;
      if (!q) return true;
      return (
        item.whatWasDeleted.toLowerCase().includes(q) ||
        item.module.toLowerCase().includes(q) ||
        (item.deletedBy || '').toLowerCase().includes(q) ||
        (item.reason || '').toLowerCase().includes(q)
      );
    });
  }, [recycleBin, searchQuery, moduleFilter]);

  const handleRestore = async (item: RecycleBinItem) => {
    if (restoringId) return;
    setRestoringId(item.id);
    try {
      await restoreFromRecycleBin(item.id);
    } finally {
      setRestoringId(null);
    }
  };

  const formatDeletedDate = (iso: string) => {
    if (!iso) return '-';
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return d.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return iso;
    }
  };

  if (currentUser && currentUser.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto mt-10 rounded-2xl border-2 border-rose-200 bg-white p-8 text-center shadow-sm space-y-3">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200">
          <Lock className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-black text-rose-700">Access Denied - Admin Only</h2>
        <p className="text-xs text-slate-600">
          Only the Factory Admin can access or empty the Recycle Bin.
        </p>
        <button
          type="button"
          onClick={() => setActiveModule('dashboard')}
          className="mt-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  const handleConfirmEmptyRecycleBin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isEmptyingBin) return;
    const expectedKey = (settings.settingsAdminKey || '1234').trim();
    if (emptyAdminKeyInput.trim() !== expectedKey) {
      setEmptyKeyError('Incorrect Key. Access Denied.');
      return;
    }
    setEmptyKeyError('');
    setIsEmptyingBin(true);
    try {
      await emptyRecycleBin();
      setIsEmptyModalOpen(false);
      setEmptyAdminKeyInput('');
      showToast('Recycle Bin Emptied Successfully - All Items Deleted Permanently.', 'success');
    } catch (err: any) {
      setEmptyKeyError(err?.message || 'Failed to empty Recycle Bin.');
    } finally {
      setIsEmptyingBin(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200">
            <Trash2 className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              Recycle Bin
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              All deleted items are safely stored here. You can <strong>Restore</strong> any item back to its module or permanently delete it using your Private Key.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {recycleBin.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setEmptyAdminKeyInput('');
                setEmptyKeyError('');
                setShowEmptyKey(false);
                setIsEmptyModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2.5 text-xs font-black text-white shadow-sm cursor-pointer transition"
            >
              <Trash2 className="h-4 w-4" />
              <span>Empty Recycle Bin</span>
            </button>
          )}
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-right">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Total Deleted Items
            </span>
            <span className="font-mono text-lg font-black text-slate-900 tabular-nums">
              {recycleBin.length}
            </span>
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search deleted item, module, reason..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden"
          />
        </div>

        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-slate-400 shrink-0" />
          <select
            value={moduleFilter}
            onChange={e => setModuleFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-bold text-slate-700 focus:border-blue-500 focus:outline-hidden"
          >
            <option value="ALL">All Modules ({recycleBin.length})</option>
            {distinctModules.map(mod => (
              <option key={mod} value={mod}>
                {mod} ({recycleBin.filter(i => i.module === mod).length})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        {filteredItems.length === 0 ? (
          <div className="p-12 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <Trash2 className="h-7 w-7" />
            </div>
            <h3 className="text-sm font-black text-slate-800">
              {recycleBin.length === 0 ? 'Recycle Bin is Empty' : 'No matching deleted items found'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {recycleBin.length === 0
                ? 'Whenever you delete a record from any module, it will appear here for recovery.'
                : 'Try changing the search query or module filter.'}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (<= 768px) */}
            <div className="erp-mobile-only divide-y divide-slate-200 bg-white">
              {filteredItems.map(item => (
                <div key={`${item.id}-mob`} className="p-3.5 bg-white space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[14px] font-bold text-slate-900 erp-wrap-text">{item.whatWasDeleted}</div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {formatDeletedDate(item.deletedAt)}
                      </div>
                    </div>
                    <span className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800 shrink-0">
                      {item.module}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 erp-wrap-text">
                    By: <strong>{item.deletedBy || 'Admin'}</strong>
                    {item.reason ? ` • ${item.reason}` : ''}
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={restoringId === item.id}
                      onClick={() => void handleRestore(item)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-black text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>{restoringId === item.id ? 'Restoring...' : 'Restore'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={restoringId === item.id}
                      onClick={() => setItemToDeleteForever(item)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-black text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Delete Forever</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table (>= 769px) */}
            <DragScrollDiv className="erp-desktop-only overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">Deleted Date</th>
                    <th className="px-4 py-3">What Was Deleted</th>
                    <th className="px-4 py-3 whitespace-nowrap">Deleted By</th>
                    <th className="px-4 py-3 whitespace-nowrap">Module</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map(item => (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600 font-mono">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-slate-400" />
                          {formatDeletedDate(item.deletedAt)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{item.whatWasDeleted}</p>
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          Type: {item.itemType.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                          <ShieldAlert className="h-3 w-3 text-rose-500" />
                          {item.deletedBy || 'Admin'}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                          {item.module}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600 max-w-xs">
                        {item.reason ? (
                          <span className="text-slate-700 font-medium">{item.reason}</span>
                        ) : (
                          <span className="text-slate-400 italic">No reason provided</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={restoringId === item.id}
                            onClick={() => void handleRestore(item)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-black text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>{restoringId === item.id ? 'Restoring...' : 'Restore'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={restoringId === item.id}
                            onClick={() => setItemToDeleteForever(item)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-black text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>Delete Forever</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DragScrollDiv>
          </>
        )}
      </div>

      {/* Private Key Confirmation for Delete Forever */}
      <PrivateKeyDeleteModal
        isOpen={Boolean(itemToDeleteForever)}
        title="Permanently Delete Forever?"
        itemLabel={itemToDeleteForever?.whatWasDeleted}
        description="Once deleted forever, this record will be permanently removed from the Recycle Bin and cannot be restored."
        confirmButtonLabel="Delete Forever"
        onClose={() => setItemToDeleteForever(null)}
        onConfirm={async () => {
          if (!itemToDeleteForever) return;
          await deleteForeverFromRecycleBin(itemToDeleteForever.id);
        }}
      />

      {/* Admin Key Confirmation Modal for Empty Recycle Bin */}
      {isEmptyModalOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isEmptyingBin) setIsEmptyModalOpen(false);
          }}
          className="fixed inset-0 z-[125] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={handleConfirmEmptyRecycleBin}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-rose-200 bg-white shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-rose-600 px-5 py-4 text-white">
              <div className="flex items-center gap-2">
                <Lock className="h-5 w-5" />
                <h3 className="text-sm font-black">Enter Admin Key To Empty Recycle Bin</h3>
              </div>
              <button
                type="button"
                disabled={isEmptyingBin}
                onClick={() => setIsEmptyModalOpen(false)}
                className="rounded-lg p-1 hover:bg-white/20 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700 font-semibold leading-relaxed">
                This will permanently delete all <strong>{recycleBin.length}</strong> items in the Recycle Bin. This action cannot be undone.
              </p>
              <div>
                <label className="block font-black uppercase text-[11px] text-slate-700 mb-1.5">
                  Admin Key *
                </label>
                <div className="relative">
                  <input
                    type={showEmptyKey ? 'text' : 'password'}
                    autoFocus
                    value={emptyAdminKeyInput}
                    onChange={e => {
                      setEmptyAdminKeyInput(e.target.value);
                      if (emptyKeyError) setEmptyKeyError('');
                    }}
                    placeholder="Enter Admin Key"
                    className="w-full pl-3 pr-10 py-2.5 rounded-xl border border-slate-300 font-mono text-sm font-bold text-slate-900 focus:border-rose-500 focus:outline-hidden"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmptyKey(prev => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showEmptyKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {emptyKeyError && (
                  <p className="mt-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 font-black text-rose-700">
                    {emptyKeyError}
                  </p>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={isEmptyingBin}
                onClick={() => setIsEmptyModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isEmptyingBin}
                className="px-4 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-50"
              >
                {isEmptyingBin ? 'Emptying...' : 'Confirm Empty Recycle Bin'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
