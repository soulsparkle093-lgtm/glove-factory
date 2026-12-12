import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Printer,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import {
  closePdfViewer,
  PdfViewerRequest,
  subscribePdfViewer
} from '../../utils/pdfViewerBus';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

interface RenderedPageData {
  pageNumber: number;
  dataUrl: string;
  width: number;
  height: number;
}

export const GlobalPdfViewerModal: React.FC = () => {
  const [request, setRequest] = useState<PdfViewerRequest | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [renderedPages, setRenderedPages] = useState<RenderedPageData[]>([]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    return subscribePdfViewer(nextReq => {
      setRequest(nextReq);
    });
  }, []);

  const handleClose = useCallback(() => {
    closePdfViewer();
  }, []);

  // Escape key closes viewer without downloading
  useEffect(() => {
    if (!request) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [request, handleClose]);

  // Load PDF bytes & Blob URL whenever request changes
  useEffect(() => {
    if (!request) {
      setBlobUrl(prev => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return null;
      });
      setPdfDoc(prev => {
        if (prev) prev.cleanup().catch(() => {});
        return null;
      });
      setRenderedPages([]);
      setNumPages(0);
      setCurrentPage(1);
      setRenderError(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    let localBlobUrl: string | null = null;
    let activeTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    let loadedDoc: pdfjsLib.PDFDocumentProxy | null = null;

    const loadPdf = async () => {
      setIsLoading(true);
      setRenderError(null);
      setRenderedPages([]);
      setCurrentPage(1);
      setZoom(1);

      try {
        let bytes: Uint8Array;
        if (request.doc) {
          const blob = request.doc.output('blob');
          localBlobUrl = URL.createObjectURL(blob);
          const arrBuf = request.doc.output('arraybuffer');
          bytes = new Uint8Array(arrBuf.slice(0));
        } else if (request.url) {
          const resp = await fetch(request.url);
          const blob = await resp.blob();
          localBlobUrl = URL.createObjectURL(blob);
          const arrBuf = await blob.arrayBuffer();
          bytes = new Uint8Array(arrBuf);
        } else {
          throw new Error('No PDF content supplied');
        }

        if (cancelled) {
          if (localBlobUrl) URL.revokeObjectURL(localBlobUrl);
          return;
        }

        setBlobUrl(prev => {
          if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
          return localBlobUrl;
        });

        const loadingTask = pdfjsLib.getDocument({ data: bytes });
        activeTask = loadingTask;
        loadedDoc = await loadingTask.promise;

        if (cancelled) {
          loadedDoc.cleanup().catch(() => {});
          return;
        }

        setPdfDoc(prev => {
          if (prev && prev !== loadedDoc) prev.cleanup().catch(() => {});
          return loadedDoc;
        });
        setNumPages(loadedDoc.numPages);
      } catch (err) {
        console.error('GlobalPdfViewerModal load error:', err);
        if (!cancelled) {
          setRenderError('Preview canvas unavailable on this device. Use Open in New Tab or Print.');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    const timeoutId = window.setTimeout(() => {
      if (!cancelled) {
        setRenderError('Preview canvas took too long. Showing native PDF preview.');
        setIsLoading(false);
      }
    }, 6000);

    void loadPdf().finally(() => {
      window.clearTimeout(timeoutId);
    });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      if (loadedDoc) {
        loadedDoc.cleanup().catch(() => {});
      }
      if (activeTask) {
        activeTask.destroy().catch(() => {});
      }
    };
  }, [request]);

  // Render pages cleanly whenever pdfDoc or zoom changes
  useEffect(() => {
    if (!pdfDoc || numPages <= 0) {
      setRenderedPages([]);
      return;
    }

    let cancelled = false;
    const renderAllPages = async () => {
      setIsLoading(true);
      try {
        const containerW = scrollContainerRef.current
          ? Math.max(280, scrollContainerRef.current.clientWidth - 32)
          : 780;
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const pagesOut: RenderedPageData[] = [];

        for (let pageNo = 1; pageNo <= pdfDoc.numPages; pageNo++) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(pageNo);
          const baseViewport = page.getViewport({ scale: 1 });
          const fitScale = Math.min(1.65, containerW / baseViewport.width);
          const displayScale = Math.max(0.45, fitScale * zoom);
          const displayViewport = page.getViewport({ scale: displayScale });
          const renderViewport = page.getViewport({ scale: displayScale * dpr });

          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(renderViewport.width);
          canvas.height = Math.ceil(renderViewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          await page.render({
            canvas,
            canvasContext: ctx,
            viewport: renderViewport
          }).promise;

          pagesOut.push({
            pageNumber: pageNo,
            dataUrl: canvas.toDataURL('image/png'),
            width: Math.round(displayViewport.width),
            height: Math.round(displayViewport.height)
          });
        }

        if (!cancelled) {
          setRenderedPages(pagesOut);
          setRenderError(null);
        }
      } catch (err) {
        console.error('GlobalPdfViewerModal render error:', err);
        if (!cancelled) {
          setRenderError('Could not render PDF pages inline. Use Open Tab or Download.');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void renderAllPages();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, numPages, zoom]);

  const handleScroll = () => {
    const container = scrollContainerRef.current;
    if (!container || renderedPages.length <= 1) return;
    const midY = container.scrollTop + container.clientHeight * 0.35;
    let active = 1;
    for (let i = 0; i < renderedPages.length; i++) {
      const el = pageRefs.current[i];
      if (el && el.offsetTop <= midY) {
        active = i + 1;
      }
    }
    setCurrentPage(active);
  };

  // Download ONLY happens when user explicitly clicks Download button
  const handleExplicitDownload = () => {
    if (!request) return;
    if (request.doc) {
      request.doc.save(request.fileName);
      return;
    }
    if (blobUrl) {
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = request.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  // Print inside hidden iframe (never window.open)
  const handlePrint = () => {
    const frame = printFrameRef.current;
    if (!frame) return;

    if (renderedPages.length > 0) {
      const doc = frame.contentDocument || frame.contentWindow?.document;
      if (doc) {
        const imgsHtml = renderedPages
          .map(
            p =>
              `<div class="page"><img src="${p.dataUrl}" alt="Page ${p.pageNumber}" /></div>`
          )
          .join('');
        doc.open();
        doc.write(`<!doctype html><html><head><title>${request?.fileName || 'PDF'}</title>
          <style>
            @page { margin: 0; }
            html, body { margin: 0; padding: 0; background: #fff; }
            .page { page-break-after: always; display: flex; justify-content: center; align-items: flex-start; }
            .page:last-child { page-break-after: auto; }
            img { width: 100%; height: auto; display: block; }
          </style>
        </head><body>${imgsHtml}</body></html>`);
        doc.close();
        setTimeout(() => {
          try {
            frame.contentWindow?.focus();
            frame.contentWindow?.print();
          } catch {
            if (blobUrl) {
              frame.src = blobUrl;
            }
          }
        }, 120);
        return;
      }
    }

    if (blobUrl) {
      frame.onload = () => {
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        } catch {
          // Ignore sandboxed print failure
        }
      };
      frame.src = blobUrl;
    }
  };

  if (!request) return null;

  const zoomPercent = Math.round(zoom * 100);

  return (
    <div
      onClick={e => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className="fixed inset-0 z-[9999] flex flex-col bg-slate-950/90 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`PDF Viewer - ${request.fileName}`}
    >
      {/* Hidden iframe strictly for printing without window.open */}
      <iframe
        ref={printFrameRef}
        title="PDF Print Frame"
        className="hidden"
        aria-hidden="true"
      />

      {/* Top Toolbar */}
      <div
        onClick={e => e.stopPropagation()}
        className="shrink-0 bg-slate-900 border-b border-slate-700/80 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-white shadow-lg"
      >
        {/* Document Identity + Page Counter */}
        <div className="flex items-center gap-2.5 min-w-0 max-w-full sm:max-w-[42%]">
          <div className="w-8 h-8 rounded-lg bg-rose-500/20 border border-rose-400/30 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4 text-rose-300" />
          </div>
          <div className="min-w-0">
            <div className="font-mono font-bold text-xs sm:text-sm text-white truncate" title={request.fileName}>
              {request.title || request.fileName}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-300 truncate">
              <span className="truncate font-mono">{request.fileName}</span>
              {numPages > 0 && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">
                  Page {currentPage} / {numPages}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Viewer Action Controls */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Zoom Out / Reset / Zoom In */}
          <div className="inline-flex items-center rounded-lg bg-slate-800 border border-slate-700 p-0.5">
            <button
              type="button"
              onClick={() => setZoom(z => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
              disabled={zoom <= 0.6}
              className="p-1.5 rounded-md text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              title="Zoom Out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="px-2 py-1 text-[11px] font-mono font-bold text-slate-200 hover:bg-slate-700 rounded-md cursor-pointer inline-flex items-center gap-1"
              title="Reset Zoom (100%)"
            >
              <span>{zoomPercent}%</span>
              {zoom !== 1 && <RotateCcw className="w-3 h-3 text-slate-400" />}
            </button>
            <button
              type="button"
              onClick={() => setZoom(z => Math.min(2.2, Number((z + 0.2).toFixed(2))))}
              disabled={zoom >= 2.2}
              className="p-1.5 rounded-md text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              title="Zoom In"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          {/* Print */}
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs font-bold transition cursor-pointer"
            title="Print PDF"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Print</span>
          </button>

          {/* View in New Browser Tab (NO download attribute -> Views instead of downloading) */}
          {blobUrl && (
            <a
              href={blobUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs font-bold transition"
              title="View PDF in Full Tab"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>View</span>
            </a>
          )}

          {/* Explicit Download Button - ONLY trigger for file save */}
          <button
            type="button"
            onClick={handleExplicitDownload}
            className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-sm transition cursor-pointer"
            title={`Download ${request.fileName}`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download PDF</span>
          </button>

          {/* Close Viewer */}
          <button
            type="button"
            onClick={handleClose}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-bold transition cursor-pointer"
            title="Close PDF Viewer (Esc)"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>
      </div>

      {/* Scrollable Document Viewport */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onClick={e => e.stopPropagation()}
        className="flex-1 overflow-auto bg-slate-800/95 p-3 sm:p-6 flex flex-col items-center gap-4"
      >
        {isLoading && renderedPages.length === 0 && (
          <div className="my-auto flex flex-col items-center gap-3 text-slate-200 py-12">
            <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
            <span className="text-sm font-bold">Loading PDF Preview...</span>
          </div>
        )}

        {renderError && blobUrl && (
          <div className="w-full max-w-4xl flex-1 min-h-[70vh] flex flex-col items-center gap-3">
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-4 py-2.5 text-xs text-amber-200 font-semibold text-center">
              {renderError}
            </div>
            <iframe
              src={blobUrl}
              title={request.fileName}
              className="w-full flex-1 min-h-[70vh] rounded-xl bg-white border border-slate-600 shadow-2xl"
            />
          </div>
        )}

        {renderError && !blobUrl && (
          <div className="my-auto max-w-md rounded-xl bg-rose-500/20 border border-rose-400/40 px-5 py-4 text-xs text-rose-100 font-semibold text-center">
            {renderError}
          </div>
        )}

        {renderedPages.map((page, idx) => (
          <div
            key={page.pageNumber}
            ref={el => {
              pageRefs.current[idx] = el;
            }}
            className="relative bg-white rounded-md shadow-2xl border border-slate-600/40 overflow-hidden shrink-0"
            style={{ width: `${page.width}px`, maxWidth: 'none' }}
          >
            <img
              src={page.dataUrl}
              alt={`${request.fileName} - Page ${page.pageNumber}`}
              width={page.width}
              height={page.height}
              className="block w-full h-auto select-none"
              draggable={false}
            />
            {numPages > 1 && (
              <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-slate-900/75 text-white font-mono text-[10px] font-bold pointer-events-none">
                {page.pageNumber} / {numPages}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
