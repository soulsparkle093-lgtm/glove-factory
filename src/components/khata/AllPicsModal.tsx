import React, { useDeferredValue, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { LazyLoadFooter, useLazyVisibleCount } from '../../hooks/useLazyVisibleCount';
import {
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Search,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import {
  AdvanceEntry,
  AdvanceParty,
  BillAttachment,
  ExportBill,
  Party,
  PartyTransaction,
  ReceiveBill
} from '../../types/factory';
import {
  downloadBillAttachment,
  formatAttachmentBytes,
  isPdfAttachment,
  openBillAttachmentPdf
} from '../../utils/billAttachments';
import { formatDDMMYYYY } from '../../utils/exportLedgerPdf';
import { getTodayKarachiDate, toPlainDateYMD } from '../../utils/factoryFormatters';
import { stripHashes } from '../../utils/ledgerBalanceColor';

export interface ScopedPicItem {
  key: string;
  scope: 'local' | 'export' | 'advance';
  partyId: string;
  partyName: string;
  billNo: string;
  date: string;
  sortTs: string;
  title: string;
  attachment: BillAttachment;
  isPdf: boolean;
  exportBill?: ExportBill;
  receiveBill?: ReceiveBill;
  partyTx?: PartyTransaction;
  advanceEntry?: AdvanceEntry;
}

export interface CollectScopedAttachmentsParams {
  scope: 'local' | 'export' | 'advance';
  partyId?: string | null;
  isExportUnlocked?: boolean;
  parties?: Party[];
  exportBills?: ExportBill[];
  receiveBills?: ReceiveBill[];
  partyTransactions?: PartyTransaction[];
  advanceParties?: AdvanceParty[];
  advanceEntries?: AdvanceEntry[];
}

export const collectScopedAttachments = ({
  scope,
  partyId,
  isExportUnlocked = true,
  parties = [],
  exportBills = [],
  receiveBills = [],
  partyTransactions = [],
  advanceParties = [],
  advanceEntries = []
}: CollectScopedAttachmentsParams): ScopedPicItem[] => {
  if (scope === 'export' && !isExportUnlocked) return [];

  const targetPartyId = (partyId || '').trim();
  const partyById = new Map<string, Party>();
  parties.forEach(p => {
    if (p?.id) partyById.set(p.id, p);
  });
  const advPartyById = new Map<string, AdvanceParty>();
  advanceParties.forEach(p => {
    if (p?.id) advPartyById.set(p.id, p);
  });

  const out: ScopedPicItem[] = [];
  const seenKeys = new Set<string>();

  const pushAttachment = (item: Omit<ScopedPicItem, 'key' | 'isPdf'>) => {
    const url = String(item.attachment?.url || '').trim();
    if (!url) return;
    const dedupeToken = item.attachment.id
      ? `${item.scope}::${item.attachment.id}`
      : `${item.scope}::${item.partyId}::${item.billNo}::${item.attachment.name || ''}::${url.slice(0, 64)}`;
    if (seenKeys.has(dedupeToken)) return;
    seenKeys.add(dedupeToken);
    out.push({
      ...item,
      key: `${dedupeToken}::${out.length}`,
      isPdf: isPdfAttachment(item.attachment)
    });
  };

  if (scope === 'advance') {
    advanceEntries.forEach(entry => {
      if (!entry || !Array.isArray(entry.attachments) || entry.attachments.length === 0) return;
      if (targetPartyId && entry.partyId !== targetPartyId) return;
      const partyName =
        advPartyById.get(entry.partyId)?.name || entry.partyName || 'Advance Party';
      const dateYmd = toPlainDateYMD(entry.date || entry.createdAt) || getTodayKarachiDate();
      const billNo = stripHashes((entry.billNo || entry.refNo || '').trim());
      entry.attachments.forEach(att => {
        pushAttachment({
          scope: 'advance',
          partyId: entry.partyId || '',
          partyName,
          billNo,
          date: dateYmd,
          sortTs: entry.updatedAt || entry.createdAt || dateYmd,
          title: entry.detail || entry.note || (billNo ? `Bill ${billNo}` : 'Advance Entry'),
          attachment: att,
          advanceEntry: entry
        });
      });
    });
  } else {
    exportBills.forEach(bill => {
      if (!bill || !Array.isArray(bill.attachments) || bill.attachments.length === 0) return;
      const bScope: 'local' | 'export' = bill.ledgerScope === 'local' ? 'local' : 'export';
      if (bScope !== scope) return;
      if (targetPartyId && bill.partyId !== targetPartyId) return;
      const partyName =
        partyById.get(bill.partyId)?.name || bill.companyName || (scope === 'local' ? 'Local Party' : 'Export Party');
      const dateYmd = toPlainDateYMD(bill.date || bill.createdAt) || getTodayKarachiDate();
      const billNo = stripHashes((bill.billNo || '').trim());
      bill.attachments.forEach(att => {
        pushAttachment({
          scope,
          partyId: bill.partyId || '',
          partyName,
          billNo,
          date: dateYmd,
          sortTs: bill.updatedAt || bill.createdAt || dateYmd,
          title: bill.description || (billNo ? `Bill ${billNo}` : 'Bill'),
          attachment: att,
          exportBill: bill
        });
      });
    });

    receiveBills.forEach(rb => {
      if (!rb || !Array.isArray(rb.attachments) || rb.attachments.length === 0) return;
      const rScope: 'local' | 'export' = rb.ledgerScope === 'local' ? 'local' : 'export';
      if (rScope !== scope) return;
      if (targetPartyId && rb.partyId !== targetPartyId) return;
      const partyName =
        partyById.get(rb.partyId)?.name || rb.partyName || (scope === 'local' ? 'Local Party' : 'Export Party');
      const dateYmd = toPlainDateYMD(rb.date || rb.receiveDate || rb.createdAt) || getTodayKarachiDate();
      const billNo = stripHashes((rb.billNo || '').trim());
      rb.attachments.forEach(att => {
        pushAttachment({
          scope,
          partyId: rb.partyId || '',
          partyName,
          billNo,
          date: dateYmd,
          sortTs: rb.updatedAt || rb.createdAt || dateYmd,
          title: rb.description || (billNo ? `Receive Bill ${billNo}` : 'Receive Bill'),
          attachment: att,
          receiveBill: rb
        });
      });
    });

    partyTransactions.forEach(tx => {
      if (!tx || !Array.isArray(tx.attachments) || tx.attachments.length === 0) return;
      const party = partyById.get(tx.partyId);
      const txScope: 'local' | 'export' =
        tx.ledgerScope === 'local' || party?.ledgerScope === 'local' ? 'local' : 'export';
      if (txScope !== scope) return;
      if (targetPartyId && tx.partyId !== targetPartyId) return;
      const partyName = party?.name || tx.partyName || (scope === 'local' ? 'Local Party' : 'Export Party');
      const dateYmd = toPlainDateYMD(tx.date || tx.createdAt) || getTodayKarachiDate();
      const billNo = stripHashes((tx.billNo || '').trim());
      tx.attachments.forEach(att => {
        pushAttachment({
          scope,
          partyId: tx.partyId || '',
          partyName,
          billNo,
          date: dateYmd,
          sortTs: tx.createdAt || dateYmd,
          title: tx.description || (billNo ? `Ref ${billNo}` : 'Ledger Entry'),
          attachment: att,
          partyTx: tx
        });
      });
    });
  }

  return out.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      String(b.sortTs || '').localeCompare(String(a.sortTs || ''))
  );
};

export const countScopedAttachments = ({
  scope,
  partyId,
  isExportUnlocked = true,
  parties = [],
  exportBills = [],
  receiveBills = [],
  partyTransactions = [],
  advanceEntries = []
}: CollectScopedAttachmentsParams): number => {
  if (scope === 'export' && !isExportUnlocked) return 0;
  const targetPartyId = (partyId || '').trim();
  const seen = new Set<string>();
  let count = 0;

  const track = (att: BillAttachment | undefined, pId: string, billNo: string) => {
    const url = att?.url;
    if (!url) return;
    const token = att.id
      ? `${scope}::${att.id}`
      : `${scope}::${pId}::${billNo}::${att.name || ''}::${url.slice(0, 48)}`;
    if (seen.has(token)) return;
    seen.add(token);
    count += 1;
  };

  if (scope === 'advance') {
    for (let i = 0; i < advanceEntries.length; i += 1) {
      const e = advanceEntries[i];
      if (!e || !e.attachments || e.attachments.length === 0) continue;
      if (targetPartyId && e.partyId !== targetPartyId) continue;
      const bNo = e.billNo || e.refNo || '';
      for (let j = 0; j < e.attachments.length; j += 1) track(e.attachments[j], e.partyId || '', bNo);
    }
    return count;
  }

  const partyScopeById = new Map<string, string>();
  for (let i = 0; i < parties.length; i += 1) {
    const p = parties[i];
    if (p?.id) partyScopeById.set(p.id, p.ledgerScope === 'local' ? 'local' : 'export');
  }

  for (let i = 0; i < exportBills.length; i += 1) {
    const b = exportBills[i];
    if (!b || !b.attachments || b.attachments.length === 0) continue;
    if ((b.ledgerScope === 'local' ? 'local' : 'export') !== scope) continue;
    if (targetPartyId && b.partyId !== targetPartyId) continue;
    for (let j = 0; j < b.attachments.length; j += 1) track(b.attachments[j], b.partyId || '', b.billNo || '');
  }

  for (let i = 0; i < receiveBills.length; i += 1) {
    const r = receiveBills[i];
    if (!r || !r.attachments || r.attachments.length === 0) continue;
    if ((r.ledgerScope === 'local' ? 'local' : 'export') !== scope) continue;
    if (targetPartyId && r.partyId !== targetPartyId) continue;
    for (let j = 0; j < r.attachments.length; j += 1) track(r.attachments[j], r.partyId || '', r.billNo || '');
  }

  for (let i = 0; i < partyTransactions.length; i += 1) {
    const t = partyTransactions[i];
    if (!t || !t.attachments || t.attachments.length === 0) continue;
    const tScope = t.ledgerScope === 'local' || partyScopeById.get(t.partyId) === 'local' ? 'local' : 'export';
    if (tScope !== scope) continue;
    if (targetPartyId && t.partyId !== targetPartyId) continue;
    for (let j = 0; j < t.attachments.length; j += 1) track(t.attachments[j], t.partyId || '', t.billNo || '');
  }

  return count;
};

interface AllPicsModalProps {
  isOpen: boolean;
  onClose: () => void;
  scope: 'local' | 'export' | 'advance';
  partyId?: string | null;
  isExportUnlocked?: boolean;
  parties?: Party[];
  exportBills?: ExportBill[];
  receiveBills?: ReceiveBill[];
  partyTransactions?: PartyTransaction[];
  advanceParties?: AdvanceParty[];
  advanceEntries?: AdvanceEntry[];
  onOpenItem?: (item: ScopedPicItem) => void;
}

export const AllPicsModal: React.FC<AllPicsModalProps> = ({
  isOpen,
  onClose,
  scope,
  partyId,
  isExportUnlocked = true,
  parties = [],
  exportBills = [],
  receiveBills = [],
  partyTransactions = [],
  advanceParties = [],
  advanceEntries = [],
  onOpenItem
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [typeFilter, setTypeFilter] = useState<'all' | 'image' | 'pdf'>('all');
  const [previewPic, setPreviewPic] = useState<ScopedPicItem | null>(null);
  const [zoom, setZoom] = useState(1);

  const allItems = useMemo(
    () =>
      isOpen
        ? collectScopedAttachments({
            scope,
            partyId,
            isExportUnlocked,
            parties,
            exportBills,
            receiveBills,
            partyTransactions,
            advanceParties,
            advanceEntries
          })
        : [],
    [
      isOpen,
      scope,
      partyId,
      isExportUnlocked,
      parties,
      exportBills,
      receiveBills,
      partyTransactions,
      advanceParties,
      advanceEntries
    ]
  );

  const partyHeaderName = useMemo(() => {
    if (!isOpen || !partyId) return '';
    if (scope === 'advance') {
      return advanceParties.find(p => p.id === partyId)?.name || '';
    }
    return parties.find(p => p.id === partyId)?.name || '';
  }, [isOpen, partyId, scope, parties, advanceParties]);

  const filteredItems = useMemo(() => {
    if (!isOpen) return [];
    const q = deferredSearch.trim().toLowerCase();
    return allItems.filter(it => {
      if (typeFilter === 'image' && it.isPdf) return false;
      if (typeFilter === 'pdf' && !it.isPdf) return false;
      if (!q) return true;
      const ddmmyyyy = formatDDMMYYYY(it.date).toLowerCase();
      return (
        it.partyName.toLowerCase().includes(q) ||
        it.billNo.toLowerCase().includes(q) ||
        it.date.toLowerCase().includes(q) ||
        ddmmyyyy.includes(q) ||
        it.title.toLowerCase().includes(q) ||
        String(it.attachment.name || '').toLowerCase().includes(q)
      );
    });
  }, [isOpen, allItems, deferredSearch, typeFilter]);

  const lazyGallery = useLazyVisibleCount(filteredItems.length, {
    initialCount: 24,
    step: 24,
    resetKey: `${isOpen}-${scope}-${partyId || ''}-${typeFilter}-${deferredSearch}`
  });

  if (!isOpen) return null;
  if (scope === 'export' && !isExportUnlocked) return null;

  const scopeTitle =
    scope === 'local'
      ? 'Local — All Pics'
      : scope === 'advance'
        ? 'Advance — All Pics'
        : 'Export — All Pics';

  const imgCount = allItems.filter(i => !i.isPdf).length;
  const pdfCount = allItems.filter(i => i.isPdf).length;

  const modalContent = (
    <div
      className="fixed inset-0 z-[1260] bg-slate-900/75 flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92dvh] bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-blue-800 via-blue-700 to-indigo-700 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black tracking-tight truncate">
                {scopeTitle}
                {partyHeaderName ? ` • ${partyHeaderName}` : ''} ({allItems.length})
              </h3>
              <p className="text-[11px] text-blue-100 truncate">
                {imgCount} Photos &bull; {pdfCount} PDFs &bull; Click image to zoom or PDF to view
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 text-white cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search + Filter bar */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by Party Name, Bill No, Date (DD/MM/YYYY), or File..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:border-blue-600 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shrink-0 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-black cursor-pointer transition ${
                typeFilter === 'all' ? 'bg-blue-700 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              All ({allItems.length})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('image')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-black cursor-pointer transition ${
                typeFilter === 'image' ? 'bg-blue-700 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Photos ({imgCount})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('pdf')}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-black cursor-pointer transition ${
                typeFilter === 'pdf' ? 'bg-rose-600 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              PDF ({pdfCount})
            </button>
          </div>
        </div>

        {/* Gallery Body */}
        <div
          onScroll={lazyGallery.onScroll}
          className="erp-scroll-list flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5 bg-slate-100/60"
        >
          {filteredItems.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center p-8">
              <div className="w-14 h-14 rounded-2xl bg-slate-200/80 text-slate-400 flex items-center justify-center mb-3">
                <ImageIcon className="w-7 h-7" />
              </div>
              <div className="text-sm font-black text-slate-700">
                {allItems.length === 0 ? 'No Pictures or PDFs Attached Yet' : 'No Matching Files Found'}
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                {allItems.length === 0
                  ? 'Attach pictures or PDFs inside any bill or entry and they will appear here automatically.'
                  : 'Try another party name, bill number, or date.'}
              </p>
            </div>
          ) : (
            <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {filteredItems.slice(0, lazyGallery.visibleCount).map(item => (
                <div
                  key={item.key}
                  className="erp-list-row bg-white rounded-xl border border-slate-200 hover:border-blue-300 overflow-hidden flex flex-col"
                >
                  {/* Thumbnail / PDF Tile */}
                  {item.isPdf ? (
                    <button
                      type="button"
                      onClick={() =>
                        openBillAttachmentPdf(
                          item.attachment,
                          `${item.partyName}${item.billNo ? ` • #${item.billNo}` : ''}`
                        )
                      }
                      className="w-full h-36 sm:h-40 bg-gradient-to-br from-rose-50 to-amber-50/70 flex flex-col items-center justify-center p-3 gap-2 relative cursor-pointer group border-b border-slate-100"
                    >
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-black tracking-wider uppercase shadow-2xs">
                        PDF
                      </span>
                      <div className="w-12 h-12 rounded-2xl bg-rose-100 border border-rose-200 text-rose-600 flex items-center justify-center group-hover:scale-105 transition">
                        <FileText className="w-6 h-6" />
                      </div>
                      <span className="text-[11px] font-bold text-slate-700 line-clamp-2 break-all px-1">
                        {item.attachment.name || 'Document.pdf'}
                      </span>
                      {formatAttachmentBytes(item.attachment.size) && (
                        <span className="text-[10px] font-mono text-slate-400">
                          {formatAttachmentBytes(item.attachment.size)}
                        </span>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setZoom(1);
                        setPreviewPic(item);
                      }}
                      className="w-full h-36 sm:h-40 bg-slate-100 overflow-hidden relative cursor-pointer group border-b border-slate-100"
                    >
                      <img
                        src={item.attachment.thumbUrl || item.attachment.url}
                        alt={item.attachment.name || item.partyName}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-2 right-2 p-1.5 rounded-lg bg-slate-900/65 text-white">
                        <ZoomIn className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  )}

                  {/* Metadata & Actions */}
                  <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-xs font-black text-slate-900 truncate" title={item.partyName}>
                        {item.partyName}
                      </div>
                      <div className="flex items-center justify-between gap-1 text-[10.5px] font-mono text-slate-500">
                        <span className="truncate font-bold text-blue-700">
                          {item.billNo ? `#${item.billNo}` : item.title}
                        </span>
                        <span className="shrink-0">{formatDDMMYYYY(item.date)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                      {onOpenItem && (
                        <button
                          type="button"
                          onClick={() => onOpenItem(item)}
                          className="flex-1 py-1 px-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[10.5px] font-black inline-flex items-center justify-center gap-1 cursor-pointer truncate"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          <span className="truncate">Open Bill</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => downloadBillAttachment(item.attachment)}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 cursor-pointer shrink-0"
                        title="Download file"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <LazyLoadFooter
              visibleCount={lazyGallery.visibleCount}
              totalCount={filteredItems.length}
              hasMore={lazyGallery.hasMore}
              onLoadMore={lazyGallery.loadMore}
              label="files"
            />
            </>
          )}
        </div>
      </div>

      {/* Image Zoom Lightbox */}
      {previewPic && !previewPic.isPdf && (
        <div
          className="fixed inset-0 z-[1300] bg-slate-950/95 flex flex-col p-3 sm:p-6"
          onClick={() => setPreviewPic(null)}
        >
          <div
            className="flex items-center justify-between gap-3 pb-3 text-white shrink-0"
            onClick={e => e.stopPropagation()}
          >
            <div className="min-w-0">
              <div className="text-sm font-black truncate">
                {previewPic.partyName}
                {previewPic.billNo ? ` • #${previewPic.billNo}` : ''}
              </div>
              <div className="text-[11px] font-mono text-slate-300 truncate">
                {formatDDMMYYYY(previewPic.date)} &bull; {previewPic.attachment.name || 'Image'}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenItem && (
                <button
                  type="button"
                  onClick={() => {
                    const target = previewPic;
                    setPreviewPic(null);
                    onOpenItem(target);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Bill</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setZoom(z => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                title="Zoom out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-mono font-bold text-slate-200 min-w-[46px] text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom(z => Math.min(3, Number((z + 0.25).toFixed(2))))}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                title="Zoom in"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => downloadBillAttachment(previewPic.attachment)}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                title="Download"
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPreviewPic(null)}
                className="p-2 rounded-lg bg-white/15 hover:bg-rose-600 text-white cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div
            className="flex-1 min-h-0 overflow-auto flex items-center justify-center"
            onClick={() => setPreviewPic(null)}
          >
            <img
              src={previewPic.attachment.url}
              alt={previewPic.attachment.name || previewPic.partyName}
              onClick={e => e.stopPropagation()}
              style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
              className="max-w-full max-h-full object-contain rounded-lg shadow-2xl transition-transform duration-150"
            />
          </div>
        </div>
      )}
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
