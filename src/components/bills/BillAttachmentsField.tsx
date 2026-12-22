import React, { useRef, useState } from 'react';
import { Camera, CheckCircle2, FileText, Image as ImageIcon, Loader2, Paperclip, Sparkles, Upload, X } from 'lucide-react';
import { BillAttachment } from '../../types/factory';
import {
  formatAttachmentBytes,
  isPdfAttachment,
  readBillAttachmentFiles
} from '../../utils/billAttachments';
import {
  ExtractBillContextHint,
  ExtractedBillData,
  extractBillFromFile
} from '../../utils/aiBillExtract';

interface BillAttachmentsFieldProps {
  attachments: BillAttachment[];
  onChange: (next: BillAttachment[]) => void;
  disabled?: boolean;
  label?: string;
  aiContextHint?: ExtractBillContextHint;
  onAiExtracted?: (data: ExtractedBillData, addedAttachments: BillAttachment[]) => void;
}

export const BillAttachmentsField: React.FC<BillAttachmentsFieldProps> = ({
  attachments,
  onChange,
  disabled = false,
  label = 'Bill Attachments (PDF / Picture)',
  aiContextHint,
  onAiExtracted
}) => {
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [isScanningAi, setIsScanningAi] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ tone: 'info' | 'ok' | 'error'; text: string } | null>(null);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setStatusNotice(null);
    setIsReading(true);
    let addedList: BillAttachment[] = [];
    const imageFilesToScan: File[] = [];
    Array.from(files).forEach(f => {
      if (f.type.startsWith('image/')) {
        imageFilesToScan.push(f);
      }
    });

    try {
      const { added, rejectedReason } = await readBillAttachmentFiles(files, attachments);
      addedList = added;
      if (added.length > 0) {
        onChange([...attachments, ...added]);
      }
      if (rejectedReason) {
        setStatusNotice({ tone: 'error', text: `Skipped: ${rejectedReason}` });
      }
    } finally {
      setIsReading(false);
    }

    if (onAiExtracted && imageFilesToScan.length > 0) {
      const firstImage = imageFilesToScan[0];
      setIsScanningAi(true);
      setStatusNotice({
        tone: 'info',
        text: 'AI bill ki picture parh raha hai — details khud fill ho rahi hain...'
      });
      try {
        const res = await extractBillFromFile(firstImage, [], aiContextHint);
        const extracted = res.extracted;
        const hasUsefulData =
          Boolean(extracted) &&
          (Boolean(extracted?.billNo) ||
            Boolean(extracted?.partyName) ||
            Boolean(extracted?.billDate) ||
            (extracted?.totalAmount || 0) > 0 ||
            (extracted?.items?.length || 0) > 0);
        if (extracted && hasUsefulData) {
          onAiExtracted(extracted, addedList);
          setStatusNotice({
            tone: 'ok',
            text: 'Picture scan ho gayi! Details check karen, zaroorat ho to theek kar ke Save dabaaen.'
          });
        } else if (res.error) {
          setStatusNotice({ tone: 'error', text: res.error });
        } else {
          setStatusNotice({
            tone: 'info',
            text: 'Picture attach ho gayi. Likhai saaf nahi mili — khali khane khud bhar sakte hain ya sirf pic ke sath Save kar len.'
          });
        }
      } catch (err: any) {
        const msg = err?.message || 'Picture scan nahi ho saki — pic attach ho gayi hai, aap manual detail likh kar Save kar sakte hain.';
        setStatusNotice({ tone: 'error', text: msg });
      } finally {
        setIsScanningAi(false);
      }
    }
  };

  const handleInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    await handleFilesSelected(files);
    e.target.value = '';
  };

  const handleRemove = (id: string) => {
    onChange(attachments.filter(att => att.id !== id));
    setStatusNotice(null);
  };

  const busy = disabled || isReading || isScanningAi;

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
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          disabled={busy}
          onChange={handleInputChange}
          className="hidden"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*,application/pdf,.pdf"
          multiple
          disabled={busy}
          onChange={handleInputChange}
          className="hidden"
        />

        <div className="flex flex-wrap items-center gap-1.5">
          {onAiExtracted && (
            <button
              type="button"
              disabled={busy}
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-2xs transition cursor-pointer disabled:opacity-50"
            >
              {isScanningAi ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5" />
              )}
              <span>Camera Photo</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => galleryInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 border border-blue-300 text-blue-700 text-xs font-bold shadow-2xs transition cursor-pointer disabled:opacity-50"
          >
            {isReading || isScanningAi ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : onAiExtracted ? (
              <ImageIcon className="w-3.5 h-3.5" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>{onAiExtracted ? 'Gallery / PDF' : 'Attach PDF / Picture'}</span>
          </button>
        </div>
      </div>

      {isScanningAi && (
        <div className="flex items-center gap-2 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-[11px] font-bold text-blue-900">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>AI bill ki picture scan kar raha hai — baraye meharbani intezar karen...</span>
          </div>
        </div>
      )}

      {!isScanningAi && statusNotice && (
        <div
          className={`flex items-start gap-1.5 text-[11px] font-bold rounded-lg px-2.5 py-1.5 border ${
            statusNotice.tone === 'error'
              ? 'text-rose-700 bg-rose-50 border-rose-200'
              : statusNotice.tone === 'ok'
                ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                : 'text-blue-800 bg-blue-50 border-blue-200'
          }`}
        >
          {statusNotice.tone === 'ok' && <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />}
          <span>{statusNotice.text}</span>
        </div>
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
                    src={att.thumbUrl || att.url}
                    alt={att.name}
                    loading="lazy"
                    decoding="async"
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
          {onAiExtracted
            ? 'Camera ya Gallery se bill ki picture lagayen — AI bill parh kar khane khud bhar dega aur pic sath attach ho jayegi.'
            : 'Optional: Attach supplier bill PDF or photo(s) from Gallery / Downloads.'}
        </p>
      )}
    </div>
  );
};
