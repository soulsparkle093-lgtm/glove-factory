import { useCallback, useEffect, useState } from 'react';

export const ZOOM_LEVELS = [75, 90, 100, 110, 125, 150] as const;
export type ZoomLevel = (typeof ZOOM_LEVELS)[number];

const ZOOM_STORAGE_KEY = 'erp_ui_zoom_percent';
const BASE_MEDIUM_PX = 16;

const parseStoredZoom = (): ZoomLevel => {
  try {
    const raw = localStorage.getItem(ZOOM_STORAGE_KEY);
    if (!raw) return 100;
    const parsed = Number(raw);
    if ((ZOOM_LEVELS as readonly number[]).includes(parsed)) {
      return parsed as ZoomLevel;
    }
  } catch {
    // ignore storage read error
  }
  return 100;
};

export const useAppZoom = () => {
  const [zoomPercent, setZoomPercentState] = useState<ZoomLevel>(parseStoredZoom);
  const [isBrowserFullScreen, setIsBrowserFullScreen] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return Boolean(document.fullscreenElement);
  });
  const [isWorkspaceFullScreen, setIsWorkspaceFullScreen] = useState<boolean>(false);

  const applyZoomToRoot = useCallback((nextZoom: ZoomLevel) => {
    if (typeof document !== 'undefined') {
      document.documentElement.style.fontSize = `${(BASE_MEDIUM_PX * nextZoom) / 100}px`;
      document.documentElement.setAttribute('data-erp-zoom', String(nextZoom));
    }
    try {
      localStorage.setItem(ZOOM_STORAGE_KEY, String(nextZoom));
    } catch {
      // ignore storage write error
    }
  }, []);

  useEffect(() => {
    applyZoomToRoot(zoomPercent);
  }, [zoomPercent, applyZoomToRoot]);

  const setZoomPercent = useCallback((level: ZoomLevel) => {
    setZoomPercentState(level);
  }, []);

  const zoomIn = useCallback(() => {
    setZoomPercentState(prev => {
      const idx = ZOOM_LEVELS.indexOf(prev);
      if (idx === -1) return 100;
      return idx < ZOOM_LEVELS.length - 1 ? ZOOM_LEVELS[idx + 1] : prev;
    });
  }, []);

  const zoomOut = useCallback(() => {
    setZoomPercentState(prev => {
      const idx = ZOOM_LEVELS.indexOf(prev);
      if (idx === -1) return 100;
      return idx > 0 ? ZOOM_LEVELS[idx - 1] : prev;
    });
  }, []);

  const resetZoom = useCallback(() => {
    setZoomPercentState(100);
  }, []);

  const toggleFullScreen = useCallback(async () => {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // ignore exit error
      }
      setIsWorkspaceFullScreen(false);
      return;
    }
    if (isWorkspaceFullScreen) {
      setIsWorkspaceFullScreen(false);
      return;
    }
    try {
      const req = document.documentElement.requestFullscreen;
      if (typeof req === 'function') {
        await req.call(document.documentElement);
        setIsBrowserFullScreen(true);
        return;
      }
    } catch {
      // Sandboxed iframes may block browser fullscreen; fall back to workspace fullscreen
    }
    setIsWorkspaceFullScreen(true);
  }, [isWorkspaceFullScreen]);

  useEffect(() => {
    const onFsChange = () => {
      setIsBrowserFullScreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const isPlus = e.key === '+' || e.key === '=' || e.code === 'NumpadAdd';
      const isMinus = e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract';
      const isZero = e.key === '0' || e.code === 'Numpad0';

      if (isPlus) {
        e.preventDefault();
        zoomIn();
      } else if (isMinus) {
        e.preventDefault();
        zoomOut();
      } else if (isZero) {
        e.preventDefault();
        resetZoom();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [zoomIn, zoomOut, resetZoom]);

  const canZoomIn = zoomPercent < ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
  const canZoomOut = zoomPercent > ZOOM_LEVELS[0];
  const isFullScreen = isBrowserFullScreen || isWorkspaceFullScreen;

  return {
    zoomPercent,
    zoomLevels: ZOOM_LEVELS,
    setZoomPercent,
    zoomIn,
    zoomOut,
    resetZoom,
    canZoomIn,
    canZoomOut,
    isFullScreen,
    isWorkspaceFullScreen,
    toggleFullScreen
  };
};
