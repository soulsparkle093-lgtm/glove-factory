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
