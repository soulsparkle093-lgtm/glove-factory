import React, { useRef, useEffect, useState } from 'react';

interface UseDragToScrollOptions {
  disabled?: boolean;
}

/**
 * Reusable hook that enables click-and-drag to scroll horizontally and vertically
 * on wide table containers with grab / grabbing cursor and a 5px threshold.
 * Automatically suppresses accidental row/cell clicks when the user dragged > 5px,
 * while never blocking direct clicks on buttons, inputs, selects, or links.
 */
export function useDragToScroll<T extends HTMLElement = HTMLDivElement>(options: UseDragToScrollOptions = {}) {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || options.disabled) return;

    let isDown = false;
    let startX = 0;
    let startY = 0;
    let initialScrollLeft = 0;
    let initialScrollTop = 0;
    let hasMoved = false;
    let suppressNextClick = false;
    let lastDragEndedAt = 0;

    const onMouseDown = (e: MouseEvent) => {
      // Ignore if clicking on buttons, inputs, links, dropdowns, or protected detail panels
      const target = e.target as HTMLElement | null;
      if (
        target?.closest('button, input, select, textarea, a, label, [role="button"], [contenteditable="true"], [data-no-drag-scroll="true"]')
      ) {
        return;
      }

      // Only respond to main/left mouse button
      if (e.button !== 0) return;

      isDown = true;
      hasMoved = false;
      suppressNextClick = false;
      startX = e.clientX;
      startY = e.clientY;
      initialScrollLeft = el.scrollLeft;
      initialScrollTop = el.scrollTop;
      el.style.cursor = 'grabbing';
      el.style.userSelect = 'none';
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isDown) return;
      const walkX = e.clientX - startX;
      const walkY = e.clientY - startY;

      // 5px threshold: only scroll if dragged > 5px
      if (Math.abs(walkX) > 5 || Math.abs(walkY) > 5) {
        hasMoved = true;
        suppressNextClick = true;
        window.getSelection()?.removeAllRanges();
      }

      if (hasMoved) {
        e.preventDefault();
        el.scrollLeft = initialScrollLeft - walkX;
        el.scrollTop = initialScrollTop - walkY;
      }
    };

    const finishDrag = () => {
      if (!isDown) return;
      isDown = false;
      el.style.cursor = 'grab';
      el.style.removeProperty('user-select');
      if (hasMoved) {
        window.getSelection()?.removeAllRanges();
      }
      if (suppressNextClick) {
        lastDragEndedAt = Date.now();
        window.setTimeout(() => {
          suppressNextClick = false;
        }, 250);
      }
    };

    const onClickCapture = (e: MouseEvent) => {
      if (suppressNextClick || Date.now() - lastDragEndedAt < 250) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        suppressNextClick = false;
      }
    };

    const onSelectStart = (e: Event) => {
      if (isDown || hasMoved || Date.now() - lastDragEndedAt < 250) {
        e.preventDefault();
      }
    };

    const onDragStartCapture = (e: DragEvent) => {
      if (isDown || hasMoved || Date.now() - lastDragEndedAt < 250) {
        e.preventDefault();
      }
    };

    // Default hover cursor
    el.style.cursor = 'grab';

    el.addEventListener('mousedown', onMouseDown);
    el.addEventListener('click', onClickCapture, true);
    el.addEventListener('dblclick', onClickCapture, true);
    el.addEventListener('selectstart', onSelectStart, true);
    el.addEventListener('dragstart', onDragStartCapture, true);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', finishDrag);
    el.addEventListener('mouseleave', finishDrag);

    return () => {
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('click', onClickCapture, true);
      el.removeEventListener('dblclick', onClickCapture, true);
      el.removeEventListener('selectstart', onSelectStart, true);
      el.removeEventListener('dragstart', onDragStartCapture, true);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', finishDrag);
      el.removeEventListener('mouseleave', finishDrag);
      el.style.removeProperty('cursor');
      el.style.removeProperty('user-select');
    };
  }, [options.disabled]);

  return ref;
}

export interface DragScrollDivProps extends React.HTMLAttributes<HTMLDivElement> {
  disabled?: boolean;
  hideTopScrollbar?: boolean;
}

/**
 * Drop-in replacement for <div className="overflow-x-auto ..."> that gives every table:
 * 1. Click-and-drag horizontal/vertical scrolling without blocking inputs/buttons
 * 2. Top drag handle strip ("< Drag Left or Right to Scroll >") + synced top horizontal scrollbar
 */
export const DragScrollDiv: React.FC<DragScrollDivProps> = ({
  disabled,
  hideTopScrollbar = false,
  children,
  className = '',
  ...rest
}) => {
  const ref = useDragToScroll<HTMLDivElement>({ disabled });
  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const syncLockRef = useRef<'top' | 'body' | null>(null);
  const [contentWidth, setContentWidth] = useState(0);
  const [hasHorizontalOverflow, setHasHorizontalOverflow] = useState(false);

  useEffect(() => {
    const bodyEl = ref.current;
    if (!bodyEl) return;

    const measure = () => {
      const nextScrollWidth = bodyEl.scrollWidth;
      const nextClientWidth = bodyEl.clientWidth;
      const overflow = nextScrollWidth > nextClientWidth + 2;
      setHasHorizontalOverflow(overflow);
      setContentWidth(nextScrollWidth);
      if (topScrollRef.current && topScrollRef.current.scrollLeft !== bodyEl.scrollLeft) {
        topScrollRef.current.scrollLeft = bodyEl.scrollLeft;
      }
    };

    measure();
    const rafId = window.requestAnimationFrame(measure);
    const timerId = window.setTimeout(measure, 240);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(measure);
      resizeObserver.observe(bodyEl);
      Array.from(bodyEl.children).forEach(child => resizeObserver?.observe(child));
    }

    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(() => {
        window.requestAnimationFrame(measure);
      });
      mutationObserver.observe(bodyEl, { childList: true, subtree: true });
    }

    window.addEventListener('resize', measure);
    window.addEventListener('transitionend', measure);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('transitionend', measure);
    };
  }, [ref, children]);

  useEffect(() => {
    const bodyEl = ref.current;
    const topEl = topScrollRef.current;
    if (!bodyEl || !topEl) return;

    const onTopScroll = () => {
      if (syncLockRef.current === 'body') return;
      syncLockRef.current = 'top';
      bodyEl.scrollLeft = topEl.scrollLeft;
      window.requestAnimationFrame(() => {
        if (syncLockRef.current === 'top') syncLockRef.current = null;
      });
    };

    const onBodyScroll = () => {
      if (syncLockRef.current === 'top') return;
      syncLockRef.current = 'body';
      topEl.scrollLeft = bodyEl.scrollLeft;
      window.requestAnimationFrame(() => {
        if (syncLockRef.current === 'body') syncLockRef.current = null;
      });
    };

    topEl.addEventListener('scroll', onTopScroll, { passive: true });
    bodyEl.addEventListener('scroll', onBodyScroll, { passive: true });
    return () => {
      topEl.removeEventListener('scroll', onTopScroll);
      bodyEl.removeEventListener('scroll', onBodyScroll);
    };
  }, [ref, hasHorizontalOverflow, hideTopScrollbar]);

  const wrapperVisibilityClass = className.includes('erp-desktop-only') ? 'erp-desktop-only' : '';
  const hasFlexSizing = /\bflex-1\b|\bh-full\b|\bmin-h-0\b/.test(className);
  const wrapperFlexClass = hasFlexSizing ? 'flex flex-col flex-1 min-h-0 overflow-hidden' : '';
  const wrapperHeightClass = className.includes('h-full') ? 'h-full' : '';

  const handleStripPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const bodyEl = ref.current;
    if (!bodyEl) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const stripEl = e.currentTarget;
    const startX = e.clientX;
    const initialScrollLeft = bodyEl.scrollLeft;
    stripEl.style.cursor = 'grabbing';

    const onMove = (moveEvent: PointerEvent) => {
      const walkX = moveEvent.clientX - startX;
      bodyEl.scrollLeft = initialScrollLeft - walkX;
    };
    const onUp = () => {
      stripEl.style.cursor = 'grab';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return React.createElement(
    'div',
    {
      className: `relative w-full max-w-full min-w-0 ${wrapperFlexClass} ${wrapperHeightClass} ${wrapperVisibilityClass}`.trim()
    },
    hasHorizontalOverflow
      ? React.createElement(
          'div',
          {
            onPointerDown: handleStripPointerDown,
            title: 'Drag horizontally or use scrollbar to scroll Left / Right',
            className:
              'shrink-0 mb-1.5 flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-blue-50/90 hover:bg-blue-100/90 border border-blue-200 text-[11px] font-black text-blue-800 select-none cursor-grab active:cursor-grabbing touch-none print:hidden'
          },
          React.createElement('span', { className: 'font-mono text-blue-600' }, '<'),
          React.createElement('span', { className: 'truncate' }, '< Drag Left or Right to Scroll >'),
          React.createElement('span', { className: 'font-mono text-blue-600' }, '>')
        )
      : null,
    !hideTopScrollbar
      ? React.createElement(
          'div',
          {
            ref: topScrollRef,
            'aria-hidden': !hasHorizontalOverflow,
            className:
              'shrink-0 overflow-x-auto overflow-y-hidden h-3 mb-1 rounded-full bg-slate-100/90 border border-slate-200/80 print:hidden [&::-webkit-scrollbar]:h-2.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400 hover:[&::-webkit-scrollbar-thumb]:bg-slate-500 [&::-webkit-scrollbar-track]:bg-slate-100',
            style: { display: hasHorizontalOverflow ? 'block' : 'none' }
          },
          React.createElement('div', {
            style: { width: `${contentWidth}px`, height: '1px' }
          })
        )
      : null,
    React.createElement('div', { ref, className, ...rest }, children)
  );
};
