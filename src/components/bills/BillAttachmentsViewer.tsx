import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Eye,
  FileText,
  Maximize2,
  Paperclip,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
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
  variant?: 'default' | 'side_panel';
}

export const BillAttachmentsViewer: React.FC<BillAttachmentsViewerProps> = ({
  attachments,
  billLabel,
  variant = 'default'
}) => {
  const [activeImage, setActiveImage] = useState<BillAttachment | null>(null);
  const [selectedSideIdx, setSelectedSideIdx] = useState(0);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  const list = Array.isArray(attachments) ? attachments.filter(a => Boolean(a && a.url)) : [];

  useEffect(() => {
    setSelectedSideIdx(0);
  }, [list.length]);

  useEffect(() => {
    if (!activeImage) {
      setZoomLevel(1);
      setPan({ x: 0, y: 0 });
      setIsDragging(false);
    }
  }, [activeImage]);

  useEffect(() => {
    if (imgRef.current) {
      imgRef.current.style.transform = `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoomLevel})`;
      imgRef.current.style.transformOrigin = 'center center';
    }
  }, [zoomLevel, pan, activeImage]);

  if (list.length === 0) return null;

  const clampZoom = (val: number) => Math.min(4, Math.max(0.5, Number(val.toFixed(2))));

  const handleOpen = (att: BillAttachment) => {
    if (isPdfAttachment(att)) {
      openBillAttachmentPdf(att, billLabel);
    } else {
      setZoomLevel(1);
      setPan({ x: 0, y: 0 });
      setActiveImage(att);
    }
  };

  const handleZoomIn = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setZoomLevel(prev => clampZoom(prev + 0.35));
  };

  const handleZoomOut = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setZoomLevel(prev => {
      const next = clampZoom(prev - 0.35);
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleResetZoom = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setZoomLevel(1);
    setPan({ x: 0, y: 0 });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setZoomLevel(prev => {
      const next = clampZoom(prev + delta);
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handlePointerDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (zoomLevel <= 1) return;
    e.stopPropagation();
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y
    };
  };

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    e.stopPropagation();
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPan({
      x: dragStartRef.current.panX + dx,
      y: dragStartRef.current.panY + dy
    });
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      pinchStartDistRef.current = dist;
      pinchStartZoomRef.current = zoomLevel;
    } else if (e.touches.length === 1 && zoomLevel > 1) {
      dragStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        panX: pan.x,
        panY: pan.y
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const scaleFactor = dist / pinchStartDistRef.current;
      const next = clampZoom(pinchStartZoomRef.current * scaleFactor);
      setZoomLevel(next);
      if (next <= 1) setPan({ x: 0, y: 0 });
    } else if (e.touches.length === 1 && dragStartRef.current && zoomLevel > 1) {
      const dx = e.touches[0].clientX - dragStartRef.current.x;
      const dy = e.touches[0].clientY - dragStartRef.current.y;
      setPan({
        x: dragStartRef.current.panX + dx,
        y: dragStartRef.current.panY + dy
      });
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
    dragStartRef.current = null;
  };

  const activeSideAtt = list[Math.min(selectedSideIdx, list.length - 1)] || list[0];
  const isSidePdf = activeSideAtt ? isPdfAttachment(activeSideAtt) : false;

  return (
    <>
      {variant === 'side_panel' ? (
        <div className="rounded-xl border border-blue-200 bg-slate-50/90 p-3 space-y-3 h-full flex flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-slate-800">
              <Paperclip className="w-3.5 h-3.5 text-blue-600" />
              <span>Attached Bill Picture ({list.length})</span>
            </div>
            <span className="text-[10.5px] font-bold text-blue-700">Click pic to Zoom</span>
          </div>

          {activeSideAtt && (
            <div
              onClick={() => handleOpen(activeSideAtt)}
              className="group relative flex-1 min-h-[260px] rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col items-center justify-center p-2 cursor-pointer shadow-2xs hover:border-blue-400 transition"
            >
              {isSidePdf ? (
                <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 text-center">
                  <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center">
                    <FileText className="w-8 h-8" />
                  </div>
                  <div className="text-xs font-black text-slate-800 break-all">{activeSideAtt.name}</div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold">
                    <Eye className="w-3.5 h-3.5" />
                    <span>Open PDF</span>
                  </div>
                </div>
              ) : (
                <>
                  <img
                    src={activeSideAtt.url}
                    alt={activeSideAtt.name}
                    loading="lazy"
                    decoding="async"
                    className="w-full max-h-[440px] object-contain rounded-lg"
                  />
                  <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] font-bold group-hover:bg-blue-700 transition">
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Click to Open Full Screen &amp; Zoom</span>
                  </div>
                </>
              )}
            </div>
          )}

          {list.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {list.map((att, idx) => {
                const isPdf = isPdfAttachment(att);
                const isSel = idx === Math.min(selectedSideIdx, list.length - 1);
                return (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => setSelectedSideIdx(idx)}
                    className={`p-1 rounded-lg border transition cursor-pointer ${
                      isSel
                        ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-200'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                    title={att.name}
                  >
                    {isPdf ? (
                      <div className="w-10 h-10 rounded flex items-center justify-center bg-rose-50 text-rose-600">
                        <FileText className="w-5 h-5" />
                      </div>
                    ) : (
                      <img
                        src={att.thumbUrl || att.url}
                        alt={att.name}
                        loading="lazy"
                        decoding="async"
                        className="w-10 h-10 rounded object-cover"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {activeSideAtt && (
            <div className="flex items-center justify-between gap-2 text-[11px] pt-1">
              <span className="truncate font-semibold text-slate-600" title={activeSideAtt.name}>
                {activeSideAtt.name}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleOpen(activeSideAtt)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                  <span>{isSidePdf ? 'View' : 'Zoom'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadBillAttachment(activeSideAtt)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-slate-700">
              <Paperclip className="w-3.5 h-3.5 text-blue-600" />
              <span>Attached Bill Pictures &amp; Files ({list.length})</span>
            </div>
            <span className="text-[10.5px] font-semibold text-blue-700">
              Tap pic to Zoom / View
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {list.map(att => {
              const isPdf = isPdfAttachment(att);
              return (
                <div
                  key={att.id}
                  onClick={() => handleOpen(att)}
                  className="group flex flex-col gap-2 bg-white hover:bg-blue-50/60 border border-slate-200 hover:border-blue-300 rounded-xl p-2 shadow-2xs transition cursor-pointer min-w-0"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isPdf ? (
                      <div className="w-12 h-12 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 bg-slate-100 shrink-0">
                        <img
                          src={att.thumbUrl || att.url}
                          alt={att.name}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </div>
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
                        title={isPdf ? 'Open PDF' : 'Zoom & View Image'}
                        className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                      >
                        {isPdf ? <Eye className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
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
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Full-Screen Zoomable Image Preview Modal */}
      {activeImage && (
        <div
          onClick={() => setActiveImage(null)}
          className="fixed inset-0 z-[135] bg-slate-950/92 flex flex-col p-2 sm:p-5 select-none"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-white rounded-t-xl px-3 sm:px-4 py-2.5 border border-slate-700"
          >
            <div className="min-w-0 flex-1">
              <div className="text-xs sm:text-sm font-bold truncate">{activeImage.name}</div>
              {billLabel && (
                <div className="text-[11px] text-slate-400 truncate">{billLabel}</div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleZoomOut}
                title="Zoom Out"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer border border-slate-700"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 py-1 rounded bg-slate-800 text-xs font-mono font-black text-blue-300 min-w-[54px] text-center">
                {Math.round(zoomLevel * 100)}%
              </span>
              <button
                type="button"
                onClick={handleZoomIn}
                title="Zoom In"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer border border-slate-700"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                title="Reset Zoom"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer border border-slate-700"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Reset</span>
              </button>
              <button
                type="button"
                onClick={() => downloadBillAttachment(activeImage)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Download</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveImage(null)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-700 text-white cursor-pointer"
                aria-label="Close image preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div
            onClick={e => {
              e.stopPropagation();
              if (e.target === e.currentTarget && zoomLevel <= 1) setActiveImage(null);
            }}
            onWheel={handleWheel}
            onMouseDown={handlePointerDown}
            onMouseMove={handlePointerMove}
            onMouseUp={handlePointerUp}
            onMouseLeave={handlePointerUp}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onDoubleClick={e => {
              e.stopPropagation();
              if (zoomLevel > 1.1) {
                setZoomLevel(1);
                setPan({ x: 0, y: 0 });
              } else {
                setZoomLevel(2.2);
              }
            }}
            className={`flex-1 min-h-0 bg-slate-900/95 border-x border-b border-slate-700 rounded-b-xl flex items-center justify-center p-2 sm:p-4 overflow-hidden ${
              zoomLevel > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
            }`}
          >
            <img
              ref={imgRef}
              src={activeImage.url}
              alt={activeImage.name}
              draggable={false}
              className="max-w-full max-h-full object-contain rounded-lg shadow-2xl transition-transform duration-75"
            />
          </div>
          <div
            onClick={e => e.stopPropagation()}
            className="text-center text-[11px] font-semibold text-slate-300 pt-1.5"
          >
            Double-click / Pinch / Scroll to Zoom &bull; Drag to move when zoomed
          </div>
        </div>
      )}
    </>
  );
};
