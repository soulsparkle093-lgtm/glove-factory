import type { jsPDF } from 'jspdf';

export interface PdfViewerRequest {
  id: string;
  doc?: jsPDF;
  url?: string;
  fileName: string;
  title?: string;
  subtitle?: string;
}

type PdfViewerListener = (request: PdfViewerRequest | null) => void;

let currentRequest: PdfViewerRequest | null = null;
const listeners = new Set<PdfViewerListener>();

const notifyListeners = () => {
  listeners.forEach(listener => {
    try {
      listener(currentRequest);
    } catch (err) {
      console.error('PDF viewer listener error:', err);
    }
  });
};

export const subscribePdfViewer = (listener: PdfViewerListener): (() => void) => {
  listeners.add(listener);
  listener(currentRequest);
  return () => {
    listeners.delete(listener);
  };
};

export const openPdfInViewer = (
  doc: jsPDF,
  fileName: string,
  meta?: { title?: string; subtitle?: string }
): string => {
  const safeName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  currentRequest = {
    id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    doc,
    fileName: safeName,
    title: meta?.title,
    subtitle: meta?.subtitle
  };
  notifyListeners();
  return safeName;
};

export const openPdfUrlInViewer = (
  url: string,
  fileName: string,
  meta?: { title?: string; subtitle?: string }
): string => {
  const safeName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  currentRequest = {
    id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    url,
    fileName: safeName,
    title: meta?.title,
    subtitle: meta?.subtitle
  };
  notifyListeners();
  return safeName;
};

export const closePdfViewer = (): void => {
  currentRequest = null;
  notifyListeners();
};

export interface PdfShareResult {
  status: 'shared' | 'aborted' | 'fallback_downloaded' | 'error';
  message?: string;
}

export const ensurePdfFileName = (fileName: string): string =>
  fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;

export const sharePdfBlob = async (
  blob: Blob,
  fileName: string,
  meta?: string | { title?: string; text?: string }
): Promise<PdfShareResult> => {
  const safeName = ensurePdfFileName(fileName);
  const resolvedMeta = typeof meta === 'string' ? { title: meta } : meta;
  const pdfBlob = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
  const file = new File([pdfBlob], safeName, { type: 'application/pdf' });

  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav && typeof nav.share === 'function') {
    const canShareFiles =
      typeof nav.canShare === 'function' ? nav.canShare({ files: [file] }) : true;
    if (canShareFiles) {
      try {
        await nav.share({
          title: resolvedMeta?.title || safeName,
          ...(resolvedMeta?.text ? { text: resolvedMeta.text } : {}),
          files: [file]
        });
        return { status: 'shared' };
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return { status: 'aborted' };
        }
      }
    }
  }

  // Fallback when direct file sharing is unsupported in browser/iframe: download PDF with exact filename
  const url = URL.createObjectURL(pdfBlob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  return {
    status: 'fallback_downloaded',
    message: `Direct device share unavailable on this browser — downloaded ${safeName}`
  };
};

export const sharePdfDocument = async (
  doc: jsPDF,
  fileName: string,
  meta?: string | { title?: string; text?: string }
): Promise<PdfShareResult> => {
  const blob = doc.output('blob');
  return sharePdfBlob(blob, fileName, meta);
};

export const sharePdfFromUrl = async (
  url: string,
  fileName: string,
  meta?: string | { title?: string; text?: string }
): Promise<PdfShareResult> => {
  const resp = await fetch(url);
  const blob = await resp.blob();
  return sharePdfBlob(blob, fileName, meta);
};

