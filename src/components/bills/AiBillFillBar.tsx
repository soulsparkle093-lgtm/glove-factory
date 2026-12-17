import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FileAudio,
  Image as ImageIcon,
  Loader2,
  Mic,
  PencilLine,
  Sparkles,
  Square,
  X
} from 'lucide-react';
import { BillAttachment } from '../../types/factory';
import { formatDDMMYYYY } from '../../utils/factoryFormatters';
import {
  ExtractedBillData,
  ExtractBillContextHint,
  extractBillFromAudioBlob,
  extractBillFromFile
} from '../../utils/aiBillExtract';

export type AiInputMode = 'manual' | 'image' | 'voice';

interface AiBillFillBarProps {
  existingAttachments?: BillAttachment[];
  contextHint?: ExtractBillContextHint;
  matchedPartyLabel?: string;
  onApplyExtracted: (data: ExtractedBillData, attachment?: BillAttachment) => void;
  onAttachmentOnly?: (attachment: BillAttachment) => void;
  compact?: boolean;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const AiBillFillBar: React.FC<AiBillFillBarProps> = ({
  existingAttachments = [],
  contextHint,
  matchedPartyLabel,
  onApplyExtracted,
  onAttachmentOnly,
  compact = false
}) => {
  const [mode, setMode] = useState<AiInputMode>('manual');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeLabel, setAnalyzeLabel] = useState('AI detail parh raha hai...');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastResult, setLastResult] = useState<{
    source: 'image' | 'voice';
    data: ExtractedBillData;
    attachedFileName?: string;
  } | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const cancelRecordRef = useRef(false);

  const stopRecordingResources = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    setIsRecording(false);
    setRecordSec(0);
  };

  useEffect(() => {
    return () => {
      cancelRecordRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopRecordingResources();
    };
  }, []);

  const handleImagePick = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setErrorMsg('');
    setIsAnalyzing(true);
    setAnalyzeLabel('AI bill ki pic parh raha hai...');
    try {
      const { extracted, attachment, error } = await extractBillFromFile(
        file,
        existingAttachments,
        contextHint
      );
      if (extracted) {
        onApplyExtracted(extracted, attachment);
        setLastResult({
          source: 'image',
          data: extracted,
          attachedFileName: attachment?.name
        });
        if (error) {
          setErrorMsg(`Attachment warning: ${error}`);
        }
      } else {
        if (attachment && onAttachmentOnly) {
          onAttachmentOnly(attachment);
        }
        setErrorMsg(
          `${error || 'AI bill parh nahi saka.'}${
            attachment ? ' Pic attach ho gayi hai — neeche khud detail bhar kar Save kar sakte hain.' : ' Neeche manually bhar len.'
          }`
        );
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const processVoiceBlob = async (blob: Blob) => {
    setErrorMsg('');
    setIsAnalyzing(true);
    setAnalyzeLabel('AI voice note sun kar detail bhar raha hai...');
    try {
      const extracted = await extractBillFromAudioBlob(blob, contextHint);
      onApplyExtracted(extracted);
      setLastResult({ source: 'voice', data: extracted });
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? `${err.message} — Aap manually detail bhar sakte hain.`
          : 'Voice note samajh nahi aayi — manually bhar len.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleStartVoiceRecording = async () => {
    setErrorMsg('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Is browser me live Mic recording available nahi. Audio file select kar ke use kar sakte hain.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg'
      ];
      const chosenMime = mimeCandidates.find(m => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      cancelRecordRef.current = false;
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunks, { type: mime });
        const wasCancelled = cancelRecordRef.current;
        stopRecordingResources();
        if (!wasCancelled && blob.size > 0) {
          void processVoiceBlob(blob);
        }
      };

      recorder.start();
      setIsRecording(true);
      setRecordSec(0);
      timerRef.current = window.setInterval(() => {
        setRecordSec(prev => prev + 1);
      }, 1000);
    } catch (err: unknown) {
      stopRecordingResources();
      const msg = err instanceof Error ? err.message : '';
      setErrorMsg(
        /permission|denied|notallowed/i.test(msg)
          ? 'Mic permission allow karen ya Audio file upload karen.'
          : 'Mic start nahi ho saka. Audio file upload kar ke use kar sakte hain.'
      );
    }
  };

  const handleStopVoiceRecording = (cancel = false) => {
    cancelRecordRef.current = cancel;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      stopRecordingResources();
    }
  };

  const handleAudioFileChange = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    await processVoiceBlob(file);
  };

  const detectedSummaryParts: string[] = [];
  if (lastResult) {
    const d = lastResult.data;
    if (d.billNo) detectedSummaryParts.push(`Bill #${d.billNo}`);
    if (d.billDate) detectedSummaryParts.push(`Date: ${formatDDMMYYYY(d.billDate)}`);
    if (d.partyName) {
      detectedSummaryParts.push(
        matchedPartyLabel
          ? `Party: ${matchedPartyLabel}`
          : `Party (AI): ${d.partyName}`
      );
    }
    if (d.items.length > 0) detectedSummaryParts.push(`${d.items.length} Item(s)`);
    if (d.totalAmount > 0) {
      detectedSummaryParts.push(`${contextHint?.currency || 'Rs.'} ${d.totalAmount.toLocaleString()}`);
    }
  }

  return (
    <div className={`rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/80 via-white to-blue-50/70 ${compact ? 'p-2.5' : 'p-3'} space-y-2.5`}>
      {/* 3-Mode Bar: Image | Voice | Manual */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-indigo-900">
          <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
          <span>Entry Tareeqa:</span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 w-full sm:w-auto sm:min-w-[290px]">
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={() => {
              setMode('image');
              setErrorMsg('');
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer disabled:opacity-50 ${
              mode === 'image'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-transparent text-slate-700 hover:bg-white'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Image</span>
          </button>

          <button
            type="button"
            disabled={isAnalyzing}
            onClick={() => {
              setMode('voice');
              setErrorMsg('');
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer disabled:opacity-50 ${
              mode === 'voice'
                ? 'bg-violet-600 text-white shadow-xs'
                : 'bg-transparent text-slate-700 hover:bg-white'
            }`}
          >
            <Mic className="w-3.5 h-3.5 shrink-0" />
            <span>Voice</span>
          </button>

          <button
            type="button"
            disabled={isAnalyzing}
            onClick={() => {
              if (isRecording) handleStopVoiceRecording(true);
              setMode('manual');
              setErrorMsg('');
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer disabled:opacity-50 ${
              mode === 'manual'
                ? 'bg-slate-800 text-white shadow-xs'
                : 'bg-transparent text-slate-700 hover:bg-white'
            }`}
          >
            <PencilLine className="w-3.5 h-3.5 shrink-0" />
            <span>Manual</span>
          </button>
        </div>
      </div>

      {/* Hidden inputs for Camera / Gallery / Audio file */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={e => {
          void handleImagePick(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*,application/pdf,.pdf"
        className="hidden"
        onChange={e => {
          void handleImagePick(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={audioFileInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={e => {
          void handleAudioFileChange(e.target.files);
          e.target.value = '';
        }}
      />

      {/* IMAGE OPTIONS: Camera + Gallery */}
      {mode === 'image' && (
        <div className="rounded-xl border border-indigo-200 bg-white p-2.5 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={() => cameraInputRef.current?.click()}
              className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow-xs transition cursor-pointer disabled:opacity-50"
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>Camera (Photo)</span>
            </button>
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={() => galleryInputRef.current?.click()}
              className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-300 text-blue-800 font-black text-xs shadow-2xs transition cursor-pointer disabled:opacity-50"
            >
              <ImageIcon className="w-4 h-4 shrink-0" />
              <span>Gallery / Pic</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-600 leading-snug">
            Bill ki pic select karen — AI Bill No, Date, Party, Items aur Total bhar dega aur pic bhi attach ho jayegi. Save karne se pehle check zaroor karen.
          </p>
        </div>
      )}

      {/* VOICE OPTIONS: Mic Record + Audio Upload */}
      {mode === 'voice' && (
        <div className="rounded-xl border border-violet-200 bg-white p-2.5 space-y-2">
          {!isRecording ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={handleStartVoiceRecording}
                className="flex-1 min-w-[160px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-black text-xs shadow-xs transition cursor-pointer disabled:opacity-50"
              >
                <Mic className="w-4 h-4 shrink-0" />
                <span>Bol Kar Bharain (Start Mic)</span>
              </button>
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => audioFileInputRef.current?.click()}
                className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold text-xs transition cursor-pointer disabled:opacity-50"
              >
                <FileAudio className="w-4 h-4 shrink-0" />
                <span>Audio File</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-rose-50 border border-rose-300 rounded-xl px-3 py-2">
              <div className="flex items-center gap-2 text-rose-800 font-black text-xs">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                <span>Sun raha hai... {formatTimer(recordSec)}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleStopVoiceRecording(true)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-bold hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleStopVoiceRecording(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop &amp; Fill</span>
                </button>
              </div>
            </div>
          )}
          <p className="text-[11px] text-slate-600 leading-snug">
            Misaal: &ldquo;Bill number 4516, party ATRACTION GRAPHICS, amount 6630&rdquo;
          </p>
        </div>
      )}

      {/* Loading Indicator */}
      {isAnalyzing && (
        <div className="flex items-center gap-2 rounded-xl bg-indigo-600 text-white px-3 py-2 text-xs font-bold">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>{analyzeLabel}</span>
        </div>
      )}

      {/* Error Message (Non-blocking — manual entry remains active) */}
      {errorMsg && !isAnalyzing && (
        <div className="flex items-start justify-between gap-2 rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-[11px] font-bold text-amber-900">
          <div className="flex items-start gap-1.5">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-amber-700 hover:text-amber-950 p-0.5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* AI Review Banner (Prompt user to verify/edit before clicking Save) */}
      {lastResult && !isAnalyzing && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50/90 px-3 py-2 text-[11px] text-emerald-950 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 font-black text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                AI ne detail bhar di hai — Save karne se pehle check aur edit zaroor kar len
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLastResult(null)}
              className="text-emerald-700 hover:text-emerald-950 p-0.5 cursor-pointer"
              title="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {detectedSummaryParts.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {detectedSummaryParts.map((part, idx) => (
                <span
                  key={idx}
                  className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[10.5px] font-bold text-slate-800"
                >
                  {part}
                </span>
              ))}
              {lastResult.attachedFileName && (
                <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[10.5px] font-bold text-blue-800">
                  Attached: {lastResult.attachedFileName}
                </span>
              )}
            </div>
          )}

          {lastResult.data.transcript && (
            <div className="text-[10.5px] text-slate-700 italic">
              Heard: &ldquo;{lastResult.data.transcript}&rdquo;
            </div>
          )}

          {lastResult.data.partyName && !matchedPartyLabel && (
            <div className="text-[10.5px] font-bold text-amber-800">
              Party &ldquo;{lastResult.data.partyName}&rdquo; list me match nahi hui — neeche Party khane me select ya Add kar len.
            </div>
          )}

          {(lastResult.data.unreadableFields.length > 0 || detectedSummaryParts.length === 0) && (
            <div className="text-[10.5px] font-semibold text-amber-800">
              Jo khane AI parh nahi saka wo khali chhor diye gaye hain — aap khud bhar sakte hain.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
