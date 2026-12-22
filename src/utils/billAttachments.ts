import { BillAttachment } from '../types/factory';
import { openPdfUrlInViewer } from './pdfViewerBus';

export const MAX_BILL_ATTACHMENTS_BYTES = 720 * 1024; // Keep well under Firestore 1 MB document limit

export const isPdfAttachment = (att: Pick<BillAttachment, 'type' | 'name' | 'url'>): boolean => {
  const type = String(att.type || '').toLowerCase();
  const name = String(att.name || '').toLowerCase();
  const url = String(att.url || '').toLowerCase();
  return type.includes('pdf') || name.endsWith('.pdf') || url.startsWith('data:application/pdf');
};

export const formatAttachmentBytes = (bytes?: number): string => {
  const b = Number(bytes) || 0;
  if (b <= 0) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
};

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });

const MAX_IMAGE_DIMENSION = 1200;
const THUMB_MAX_DIMENSION = 200;

const compressImageFileToDataUrls = (
  file: File
): Promise<{ url: string; thumbUrl: string }> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error(`Invalid image: ${file.name}`));
      img.onload = () => {
        const tryEncode = (maxDim: number, quality: number): string => {
          let width = img.width;
          let height = img.height;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          const ctx = canvas.getContext('2d');
          if (!ctx) return src;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', quality);
        };

        let out = tryEncode(MAX_IMAGE_DIMENSION, 0.72);
        if (out.length > 220 * 1024) {
          out = tryEncode(1000, 0.58);
        }
        if (out.length > 220 * 1024) {
          out = tryEncode(840, 0.5);
        }
        const thumbUrl = tryEncode(THUMB_MAX_DIMENSION, 0.5);
        resolve({ url: out, thumbUrl });
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });

export const readBillAttachmentFiles = async (
  fileList: FileList | File[],
  existing: BillAttachment[]
): Promise<{ added: BillAttachment[]; rejectedReason?: string }> => {
  const files = Array.from(fileList || []);
  if (files.length === 0) return { added: [] };

  let usedBytes = existing.reduce(
    (sum, a) => sum + String(a.url || '').length + String(a.thumbUrl || '').length,
    0
  );
  const added: BillAttachment[] = [];
  const rejected: string[] = [];

  for (const file of files) {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImg = file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(file.name);
    if (!isPdf && !isImg) {
      rejected.push(`${file.name} (only PDF or Image allowed)`);
      continue;
    }

    try {
      const encoded = isImg
        ? await compressImageFileToDataUrls(file)
        : { url: await readFileAsDataUrl(file), thumbUrl: undefined };
      const addedLen = encoded.url.length + String(encoded.thumbUrl || '').length;
      if (usedBytes + addedLen > MAX_BILL_ATTACHMENTS_BYTES) {
        rejected.push(`${file.name} (total attachment limit ~720 KB exceeded)`);
        continue;
      }
      usedBytes += addedLen;
      added.push({
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: file.name || (isPdf ? 'attachment.pdf' : 'image.jpg'),
        type: isPdf ? 'application/pdf' : 'image/jpeg',
        url: encoded.url,
        ...(encoded.thumbUrl ? { thumbUrl: encoded.thumbUrl } : {}),
        size: Math.round((encoded.url.length * 3) / 4),
        addedAt: new Date().toISOString()
      });
    } catch {
      rejected.push(`${file.name} (failed to read)`);
    }
  }

  return {
    added,
    rejectedReason: rejected.length > 0 ? rejected.join(', ') : undefined
  };
};

export const downloadBillAttachment = (att: BillAttachment): void => {
  if (!att.url) return;
  const a = document.createElement('a');
  a.href = att.url;
  a.download = att.name || (isPdfAttachment(att) ? 'bill-attachment.pdf' : 'bill-attachment.jpg');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
};

const dataUrlToBlobUrl = (dataUrl: string, mime: string): string => {
  if (!dataUrl.startsWith('data:')) return dataUrl;
  try {
    const parts = dataUrl.split(',');
    const base64 = parts[1] || '';
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    return URL.createObjectURL(blob);
  } catch {
    return dataUrl;
  }
};

export const openBillAttachmentPdf = (att: BillAttachment, billLabel?: string): void => {
  if (!att.url) return;
  const safeUrl = dataUrlToBlobUrl(att.url, 'application/pdf');
  openPdfUrlInViewer(safeUrl, att.name || 'bill-attachment.pdf', {
    title: att.name || 'Attached PDF',
    subtitle: billLabel ? `Bill Attachment · ${billLabel}` : 'Bill Attachment'
  });
};
