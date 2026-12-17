import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  Printer,
  RotateCcw,
  Share2,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import {
  closePdfViewer,
  PdfViewerRequest,
  sharePdfBlob,
  sharePdfDocument,
  subscribePdfViewer
} from '../../utils/pdfViewerBus';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

interface RenderedPageData {
  pageNumber: number;
  dataUrl: string;
  width: number;
  height: number;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3.0;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(z.toFixed(2))));

export const GlobalPdfViewerModal: React.FC = () => {
  const [request, setRequest] = useState<PdfViewerRequest | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1);
  const [pinchPreviewScale, setPinchPreviewScale] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [viewportResizeTick, setViewportResizeTick] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSharing, setIsSharing] = useState<boolean>(false);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [renderedPages, setRenderedPages] = useState<RenderedPageData[]>([]);

  const modalRootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchBaseZoomRef = useRef<number>(1);
  const pinchScaleRef = useRef<number>(1);
  const lastTapTimeRef = useRef<number>(0);

  useEffect(() => {
    return subscribePdfViewer(nextReq => {
      setRequest(nextReq);
    });
  }, []);

  const handleClose = useCallback(() => {
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    setIsFullscreen(false);
    closePdfViewer();
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setViewportResizeTick(t => t + 1);
    };
    const onResize = () => setViewportResizeTick(t => t + 1);
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const toggleFullscreen = async () => {
    const root = modalRootRef.current;
    try {
      if (!document.fullscreenElement && root?.requestFullscreen) {
        await root.requestFullscreen();
        setIsFullscreen(true);
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      } else {
        setIsFullscreen(prev => !prev);
      }
    } catch {
      setIsFullscreen(prev => !prev);
    }
  };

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
      setPinchPreviewScale(1);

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

  // Render pages cleanly whenever pdfDoc, zoom, or viewport width changes
  useEffect(() => {
    if (!pdfDoc || numPages <= 0) {
      setRenderedPages([]);
      return;
    }

    let cancelled = false;
    const renderAllPages = async () => {
      setIsLoading(true);
      try {
        const rawClientW = scrollContainerRef.current?.clientWidth || window.innerWidth || 780;
        const sidePad = rawClientW < 640 ? 12 : 36;
        const containerW = Math.max(280, rawClientW - sidePad);
        const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 2), 3.5);
        const pagesOut: RenderedPageData[] = [];

        for (let pageNo = 1; pageNo <= pdfDoc.numPages; pageNo++) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(pageNo);
          const baseViewport = page.getViewport({ scale: 1 });
          const fitScale = Math.min(2.6, Math.max(0.5, containerW / baseViewport.width));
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
  }, [pdfDoc, numPages, zoom, viewportResizeTick]);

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

  // Laptop/Desktop Ctrl+Wheel zoom support
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setZoom(z => clampZoom(z + delta));
    }
  };

  // Mobile 2-finger pinch zoom + double-tap toggle zoom (100% <-> 185%)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchBaseZoomRef.current = zoom;
      pinchScaleRef.current = 1;
      setPinchPreviewScale(1);
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapTimeRef.current < 280) {
        lastTapTimeRef.current = 0;
        setZoom(z => (z > 1.25 ? 1 : 1.85));
      } else {
        lastTapTimeRef.current = now;
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartDistRef.current && pinchStartDistRef.current > 0) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const rawRatio = dist / pinchStartDistRef.current;
      const nextZoom = clampZoom(pinchBaseZoomRef.current * rawRatio);
      const appliedScale = nextZoom / pinchBaseZoomRef.current;
      pinchScaleRef.current = appliedScale;
      setPinchPreviewScale(appliedScale);
    }
  };

  const handleTouchEnd = () => {
    if (pinchStartDistRef.current !== null) {
      const nextZoom = clampZoom(pinchBaseZoomRef.current * pinchScaleRef.current);
      pinchStartDistRef.current = null;
      pinchScaleRef.current = 1;
      setPinchPreviewScale(1);
      if (Math.abs(nextZoom - zoom) >= 0.03) {
        setZoom(nextZoom);
      }
    }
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

  // Direct PDF Share via Web Share API (WhatsApp, Email, etc.) without pre-downloading
  const handleExplicitShare = async () => {
    if (!request || isSharing) return;
    setIsSharing(true);
    setShareNotice(null);
    try {
      let result;
      if (request.doc) {
        result = await sharePdfDocument(request.doc, request.fileName, {
          title: request.title || request.fileName
        });
      } else if (blobUrl) {
        const resp = await fetch(blobUrl);
        const blob = await resp.blob();
        result = await sharePdfBlob(blob, request.fileName, {
          title: request.title || request.fileName
        });
      } else if (request.url) {
        const resp = await fetch(request.url);
        const blob = await resp.blob();
        result = await sharePdfBlob(blob, request.fileName, {
          title: request.title || request.fileName
        });
      }
      if (result?.status === 'fallback_downloaded' && result.message) {
        setShareNotice(result.message);
        window.setTimeout(() => setShareNotice(null), 4000);
      }
    } catch {
      setShareNotice('Unable to share PDF directly. You can use Download instead.');
      window.setTimeout(() => setShareNotice(null), 4000);
    } finally {
      setIsSharing(false);
    }
  };

  // Print inside hidden iframe (never window.open)
  const handlePrint = () => {
    const frame = printFrameRef.current;
    if (!frame) return;

    if (renderedPages.length > 0) {
      const doc = frame.contentDocument || frame.contentWindow?.document;
      if (doc) {
        const firstPage = renderedPages[0];
        const isLandscape = firstPage.width > firstPage.height;
        const pageOrientation = isLandscape ? 'landscape' : 'portrait';
        const imgsHtml = renderedPages
          .map(
            p =>
              `<div class="page"><img src="${p.dataUrl}" alt="Page ${p.pageNumber}" /></div>`
          )
          .join('');
        doc.open();
        doc.write(`<!doctype html><html><head><title>${request?.fileName || 'PDF'}</title>
          <style>
            @page { size: A4 ${pageOrientation}; margin: 0; }
            html, body { margin: 0; padding: 0; background: #fff; }
            .page { page-break-after: always; width: 100%; height: 100vh; display: flex; justify-content: center; align-items: center; overflow: hidden; }
            .page:last-child { page-break-after: auto; }
            img { max-width: 100%; max-height: 100vh; width: auto; height: auto; object-fit: contain; display: block; }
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

  const zoomPercent = Math.round(zoom * pinchPreviewScale * 100);

  return (
    <div
      ref={modalRootRef}
      onClick={e => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className="fixed inset-0 z-[9999] flex flex-col bg-slate-950/95 backdrop-blur-xs"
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

      {/* Single-Line Top Toolbar */}
      <div
        onClick={e => e.stopPropagation()}
        className="shrink-0 bg-slate-900 border-b border-slate-700/80 px-2.5 sm:px-5 py-2 flex items-center justify-between gap-2 text-white shadow-lg"
      >
        {/* Document Identity + Page Counter */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-lg bg-rose-500/20 border border-rose-400/30 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4 text-rose-300" />
          </div>
          <div className="min-w-0">
            <div className="font-mono font-bold text-xs sm:text-sm text-white truncate" title={request.fileName}>
              {request.title || request.fileName}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-300 truncate">
              <span className="truncate font-mono hidden sm:inline">{request.fileName}</span>
              {numPages > 0 && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px]">
                  {currentPage} / {numPages}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Viewer Action Controls — Single-line scrollable row */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 flex-nowrap overflow-x-auto no-scrollbar">
          {/* Zoom Out / Reset / Zoom In */}
          <div className="inline-flex items-center rounded-lg bg-slate-800 border border-slate-700 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setZoom(z => clampZoom(z - 0.25))}
              disabled={zoom <= MIN_ZOOM}
              className="p-1.5 rounded-md text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              title="Zoom Out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="px-1.5 sm:px-2 py-1 text-[11px] font-mono font-bold text-slate-200 hover:bg-slate-700 rounded-md cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
              title="Reset Zoom (100%)"
            >
              <span>{zoomPercent}%</span>
              {zoom !== 1 && <RotateCcw className="w-3 h-3 text-slate-400" />}
            </button>
            <button
              type="button"
              onClick={() => setZoom(z => clampZoom(z + 0.25))}
              disabled={zoom >= MAX_ZOOM}
              className="p-1.5 rounded-md text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              title="Zoom In"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          {/* Full Screen Toggle */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 transition cursor-pointer shrink-0"
            title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
            aria-label={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {/* Print */}
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 transition cursor-pointer shrink-0"
            title="Print PDF"
            aria-label="Print PDF"
          >
            <Printer className="w-4 h-4" />
          </button>

          {/* View in New Browser Tab */}
          {blobUrl && (
            <a
              href={blobUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 transition shrink-0"
              title="View PDF in Full Tab"
              aria-label="View PDF in Full Tab"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          )}

          {/* Explicit Download Button */}
          <button
            type="button"
            onClick={handleExplicitDownload}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white shadow-sm transition cursor-pointer shrink-0 text-xs font-bold"
            title={`Download ${request.fileName}`}
            aria-label={`Download ${request.fileName}`}
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">Download</span>
          </button>

          {/* Direct Share Button */}
          <button
            type="button"
            disabled={isSharing}
            onClick={handleExplicitShare}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white shadow-sm transition cursor-pointer shrink-0 text-xs font-bold"
            title={`Share ${request.fileName}`}
            aria-label={`Share ${request.fileName}`}
          >
            {isSharing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
            <span className="hidden sm:inline">Share</span>
          </button>

          {/* Close Viewer */}
          <button
            type="button"
            onClick={handleClose}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-700 hover:bg-slate-600 text-white transition cursor-pointer shrink-0"
            title="Close PDF Viewer (Esc)"
            aria-label="Close PDF Viewer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      {shareNotice && (
        <div className="shrink-0 bg-emerald-950/90 border-b border-emerald-500/40 px-4 py-1.5 text-center text-xs font-semibold text-emerald-100">
          {shareNotice}
        </div>
      )}

      {/* Scrollable Document Viewport with Pinch-Zoom & Ctrl+Scroll */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onClick={e => e.stopPropagation()}
        style={{ touchAction: 'pan-x pan-y' }}
        className="flex-1 overflow-auto bg-slate-800/95 p-1.5 sm:p-4 flex flex-col items-center gap-4"
      >
        {isLoading && renderedPages.length === 0 && (
          <div className="my-auto flex flex-col items-center gap-3 text-slate-200 py-12">
            <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
            <span className="text-sm font-bold">Loading PDF Preview...</span>
          </div>
        )}

        {renderError && blobUrl && (
          <div className="w-full max-w-5xl flex-1 min-h-[75vh] flex flex-col items-center gap-3">
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-4 py-2.5 text-xs text-amber-200 font-semibold text-center">
              {renderError}
            </div>
            <iframe
              src={blobUrl}
              title={request.fileName}
              className="w-full flex-1 min-h-[75vh] rounded-xl bg-white border border-slate-600 shadow-2xl"
            />
          </div>
        )}

        {renderError && !blobUrl && (
          <div className="my-auto max-w-md rounded-xl bg-rose-500/20 border border-rose-400/40 px-5 py-4 text-xs text-rose-100 font-semibold text-center">
            {renderError}
          </div>
        )}

        <div
          className="flex flex-col items-center gap-4 origin-top"
          style={{
            transform: pinchPreviewScale !== 1 ? `scale(${pinchPreviewScale})` : undefined
          }}
        >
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
    </div>
  );
};
