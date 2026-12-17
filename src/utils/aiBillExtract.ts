import { BillAttachment } from '../types/factory';
import { readBillAttachmentFiles } from './billAttachments';
import { normalizePartyName, partySimilarityScore } from './partySimilarity';

export interface ExtractedBillItem {
  rowType: 'plus' | 'minus';
  article: string;
  size: string;
  qty: number;
  rate: number;
  amount: number;
}

export interface ExtractedBillData {
  billNo: string;
  billDate: string; // YYYY-MM-DD or ''
  partyName: string;
  notes: string;
  totalAmount: number;
  direction: 'give' | 'take' | '';
  transcript: string;
  items: ExtractedBillItem[];
  unreadableFields: string[];
}

export interface ExtractBillContextHint {
  ledgerScope?: 'local' | 'export' | 'advance';
  entryKind?: 'bill' | 'random_entry';
  knownParties?: string[];
  currency?: string;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read audio/file bytes.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(blob);
  });
}

function dataUrlMimeAndBase64(dataUrl: string, fallbackMime: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (match) {
    return { mimeType: match[1].split(';')[0].trim().toLowerCase(), base64: match[2].trim() };
  }
  return { mimeType: fallbackMime.split(';')[0].trim().toLowerCase(), base64: dataUrl };
}

async function callExtractApi(payload: {
  mode: 'image' | 'voice';
  mimeType: string;
  data: string;
  contextHint?: ExtractBillContextHint;
}): Promise<ExtractedBillData> {
  const resp = await fetch('/api/ai/extract-bill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    data?: ExtractedBillData;
    error?: string;
  };
  if (!resp.ok || !json.ok || !json.data) {
    throw new Error(json.error || `AI extraction failed (${resp.status}).`);
  }
  return json.data;
}

export async function extractBillFromFile(
  file: File,
  existingAttachments: BillAttachment[],
  contextHint?: ExtractBillContextHint
): Promise<{
  extracted?: ExtractedBillData;
  attachment?: BillAttachment;
  error?: string;
}> {
  // Always prepare the attachment so the bill photo/PDF attaches cleanly even if OCR partially fails
  const { added, rejectedReason } = await readBillAttachmentFiles([file], existingAttachments);
  const attachment = added[0];

  try {
    let dataUrl = attachment?.url;
    let fallbackMime = attachment?.type || file.type || 'image/jpeg';
    if (!dataUrl) {
      dataUrl = await blobToDataUrl(file);
    }
    const { mimeType, base64 } = dataUrlMimeAndBase64(dataUrl, fallbackMime);
    const extracted = await callExtractApi({
      mode: 'image',
      mimeType,
      data: base64,
      contextHint,
    });
    return { extracted, attachment, error: rejectedReason };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'AI could not read this image.';
    return {
      attachment,
      error: rejectedReason ? `${msg} (${rejectedReason})` : msg,
    };
  }
}

export async function extractBillFromAudioBlob(
  audioBlob: Blob,
  contextHint?: ExtractBillContextHint
): Promise<ExtractedBillData> {
  const dataUrl = await blobToDataUrl(audioBlob);
  const rawMime = audioBlob.type || 'audio/webm';
  const { mimeType, base64 } = dataUrlMimeAndBase64(dataUrl, rawMime);
  return callExtractApi({
    mode: 'voice',
    mimeType: mimeType || 'audio/webm',
    data: base64,
    contextHint,
  });
}

export function matchPartyByExtractedName<T extends { id: string; name: string }>(
  extractedName: string,
  candidates: T[]
): T | null {
  const clean = (extractedName || '').trim();
  if (!clean || !candidates || candidates.length === 0) return null;

  const normTarget = normalizePartyName(clean);
  if (!normTarget) return null;

  const exact = candidates.find(c => normalizePartyName(c.name) === normTarget);
  if (exact) return exact;

  // Substring containment (e.g. "M/s Attraction Graphics" vs "Attraction Graphics")
  const containsMatches = candidates
    .filter(c => {
      const nc = normalizePartyName(c.name);
      return nc.length >= 3 && (nc.includes(normTarget) || normTarget.includes(nc));
    })
    .sort((a, b) => partySimilarityScore(clean, b.name) - partySimilarityScore(clean, a.name));
  if (containsMatches.length > 0 && partySimilarityScore(clean, containsMatches[0].name) >= 0.65) {
    return containsMatches[0];
  }

  let best: T | null = null;
  let bestScore = 0;
  for (const c of candidates) {
    const s = partySimilarityScore(clean, c.name);
    if (s > bestScore) {
      bestScore = s;
      best = c;
    }
  }
  return bestScore >= 0.72 ? best : null;
}
