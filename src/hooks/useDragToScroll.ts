import React, { useRef, useEffect } from 'react';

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
      startX = e.pageX - el.offsetLeft;
      startY = e.pageY - el.offsetTop;
      initialScrollLeft = el.scrollLeft;
      initialScrollTop = el.scrollTop;
      el.style.cursor = 'grabbing';
      el.style.userSelect = 'none';
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isDown) return;
      const x = e.pageX - el.offsetLeft;
      const y = e.pageY - el.offsetTop;
      const walkX = x - startX;
      const walkY = y - startY;

      // 5px threshold: only scroll if dragged > 5px
      if (Math.abs(walkX) > 5 || Math.abs(walkY) > 5) {
        hasMoved = true;
        suppressNextClick = true;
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
      if (suppressNextClick) {
        window.setTimeout(() => {
          suppressNextClick = false;
        }, 60);
      }
    };

    const onClickCapture = (e: MouseEvent) => {
      if (suppressNextClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressNextClick = false;
      }
    };

    // Default hover cursor
    el.style.cursor = 'grab';

    el.addEventListener('mousedown', onMouseDown);
    el.addEventListener('click', onClickCapture, true);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', finishDrag);
    el.addEventListener('mouseleave', finishDrag);

    return () => {
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('click', onClickCapture, true);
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
}

/**
 * Drop-in replacement for <div className="overflow-x-auto ..."> that gives every table
 * its own independent click-and-drag horizontal/vertical scrolling without needing separate hooks.
 */
export const DragScrollDiv: React.FC<DragScrollDivProps> = ({
  disabled,
  children,
  className = '',
  ...rest
}) => {
  const ref = useDragToScroll<HTMLDivElement>({ disabled });
  return React.createElement('div', { ref, className, ...rest }, children);
};
