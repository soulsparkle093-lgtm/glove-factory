import React, { useRef, useState } from 'react';
import { FileText, Loader2, Paperclip, Upload, X } from 'lucide-react';
import { BillAttachment } from '../../types/factory';
import {
  formatAttachmentBytes,
  isPdfAttachment,
  readBillAttachmentFiles
} from '../../utils/billAttachments';

interface BillAttachmentsFieldProps {
  attachments: BillAttachment[];
  onChange: (next: BillAttachment[]) => void;
  disabled?: boolean;
  label?: string;
}

export const BillAttachmentsField: React.FC<BillAttachmentsFieldProps> = ({
  attachments,
  onChange,
  disabled = false,
  label = 'Bill Attachments (PDF / Picture)'
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [errorText, setErrorText] = useState('');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setErrorText('');
    setIsReading(true);
    try {
      const { added, rejectedReason } = await readBillAttachmentFiles(files, attachments);
      if (added.length > 0) {
        onChange([...attachments, ...added]);
      }
      if (rejectedReason) {
        setErrorText(`Skipped: ${rejectedReason}`);
      }
    } finally {
      setIsReading(false);
      e.target.value = '';
    }
  };

  const handleRemove = (id: string) => {
    onChange(attachments.filter(att => att.id !== id));
    setErrorText('');
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-slate-700">
          <Paperclip className="w-3.5 h-3.5 text-blue-600" />
          <span>{label}</span>
          {attachments.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-md bg-blue-100 text-blue-800 text-[10px] font-black">
              {attachments.length}
            </span>
          )}
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/*,application/pdf,.pdf"
          multiple
          disabled={disabled || isReading}
          onChange={handleFileChange}
          className="hidden"
        />

        <button
          type="button"
          disabled={disabled || isReading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 border border-blue-300 text-blue-700 text-xs font-bold shadow-2xs transition cursor-pointer disabled:opacity-50"
        >
          {isReading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Upload className="w-3.5 h-3.5" />
          )}
          <span>Attach PDF / Picture</span>
        </button>
      </div>

      {errorText && (
        <p className="text-[11px] font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
          {errorText}
        </p>
      )}

      {attachments.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {attachments.map(att => {
            const isPdf = isPdfAttachment(att);
            return (
              <div
                key={att.id}
                className="flex items-center gap-2.5 bg-white border border-slate-200 rounded-xl p-2 pr-1.5 shadow-2xs min-w-0"
              >
                {isPdf ? (
                  <div className="w-10 h-10 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                ) : (
                  <img
                    src={att.url}
                    alt={att.name}
                    className="w-10 h-10 rounded-lg object-cover border border-slate-200 bg-slate-100 shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-800 truncate" title={att.name}>
                    {att.name}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500 uppercase">
                    {isPdf ? 'PDF' : 'Image'}
                    {att.size ? ` · ${formatAttachmentBytes(att.size)}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleRemove(att.id)}
                  title="Remove attachment"
                  aria-label={`Remove ${att.name}`}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-[11px] text-slate-500">
          Optional: Attach supplier bill PDF or photo(s) from Gallery / Downloads.
        </p>
      )}
    </div>
  );
};
