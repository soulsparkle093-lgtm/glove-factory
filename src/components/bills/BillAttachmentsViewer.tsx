import React, { useState } from 'react';
import { Download, Eye, FileText, Paperclip, X } from 'lucide-react';
import { BillAttachment } from '../../types/factory';
import {
  downloadBillAttachment,
  formatAttachmentBytes,
  isPdfAttachment,
  openBillAttachmentPdf
} from '../../utils/billAttachments';

interface BillAttachmentsViewerProps {
  attachments?: BillAttachment[];
  billLabel?: string;
}

export const BillAttachmentsViewer: React.FC<BillAttachmentsViewerProps> = ({
  attachments,
  billLabel
}) => {
  const [activeImage, setActiveImage] = useState<BillAttachment | null>(null);

  const list = Array.isArray(attachments) ? attachments.filter(a => Boolean(a && a.url)) : [];
  if (list.length === 0) return null;

  const handleOpen = (att: BillAttachment) => {
    if (isPdfAttachment(att)) {
      openBillAttachmentPdf(att, billLabel);
    } else {
      setActiveImage(att);
    }
  };

  return (
    <>
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-slate-700">
            <Paperclip className="w-3.5 h-3.5 text-blue-600" />
            <span>Attached Files ({list.length})</span>
          </div>
          <span className="text-[10.5px] font-semibold text-slate-500">
            Tap to view / download
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {list.map(att => {
            const isPdf = isPdfAttachment(att);
            return (
              <div
                key={att.id}
                onClick={() => handleOpen(att)}
                className="group flex items-center gap-2.5 bg-white hover:bg-blue-50/60 border border-slate-200 hover:border-blue-300 rounded-xl p-2 shadow-2xs transition cursor-pointer min-w-0"
              >
                {isPdf ? (
                  <div className="w-12 h-12 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                    <FileText className="w-6 h-6" />
                  </div>
                ) : (
                  <img
                    src={att.url}
                    alt={att.name}
                    className="w-12 h-12 rounded-lg object-cover border border-slate-200 bg-slate-100 shrink-0"
                  />
                )}

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900 truncate" title={att.name}>
                    {att.name}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase mt-0.5">
                    {isPdf ? 'PDF Document' : 'Image'}
                    {att.size ? ` · ${formatAttachmentBytes(att.size)}` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => handleOpen(att)}
                    title={isPdf ? 'Open PDF' : 'View Image'}
                    className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadBillAttachment(att)}
                    title="Download"
                    className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Enlarged Image Preview Modal */}
      {activeImage && (
        <div
          onClick={() => setActiveImage(null)}
          className="fixed inset-0 z-[130] bg-slate-950/85 backdrop-blur-xs flex flex-col p-3 sm:p-6"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="flex items-center justify-between gap-2 bg-slate-900 text-white rounded-t-xl px-4 py-3 border border-slate-700"
          >
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold truncate">{activeImage.name}</div>
              {billLabel && (
                <div className="text-[11px] text-slate-400 truncate">{billLabel}</div>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => downloadBillAttachment(activeImage)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveImage(null)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
                aria-label="Close image preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div
            onClick={() => setActiveImage(null)}
            className="flex-1 min-h-0 bg-slate-900/90 border-x border-b border-slate-700 rounded-b-xl flex items-center justify-center p-2 sm:p-4 overflow-auto"
          >
            <img
              src={activeImage.url}
              alt={activeImage.name}
              onClick={e => e.stopPropagation()}
              className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
            />
          </div>
        </div>
      )}
    </>
  );
};
