import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';

interface UseLazyVisibleCountOptions {
  initialCount?: number;
  step?: number;
  resetKey?: string | number | boolean | null;
}

export function useLazyVisibleCount(
  totalCount: number,
  options: UseLazyVisibleCountOptions = {}
) {
  const { initialCount = 40, step = 40, resetKey } = options;
  const [visibleCount, setVisibleCount] = useState(initialCount);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    setVisibleCount(initialCount);
  }, [resetKey, initialCount]);

  const clampedVisible = Math.min(visibleCount, totalCount);
  const hasMore = totalCount > clampedVisible;
  const remaining = Math.max(0, totalCount - clampedVisible);

  const loadMore = useCallback(() => {
    if (loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setVisibleCount(prev => Math.min(totalCount, prev + step));
    window.requestAnimationFrame(() => {
      loadingMoreRef.current = false;
    });
  }, [totalCount, step]);

  const onScroll = useCallback(
    (e: React.UIEvent<HTMLElement>) => {
      if (!hasMore) return;
      const el = e.currentTarget;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 280) {
        loadMore();
      }
    },
    [hasMore, loadMore]
  );

  return {
    visibleCount: clampedVisible,
    hasMore,
    remaining,
    loadMore,
    onScroll
  };
}

interface LazyLoadFooterProps {
  visibleCount: number;
  totalCount: number;
  hasMore: boolean;
  onLoadMore: () => void;
  label?: string;
  asTableRow?: boolean;
  colSpan?: number;
}

export const LazyLoadFooter: React.FC<LazyLoadFooterProps> = ({
  visibleCount,
  totalCount,
  hasMore,
  onLoadMore,
  label = 'items',
  asTableRow = false,
  colSpan = 5
}) => {
  if (!hasMore) return null;
  const remaining = Math.max(0, totalCount - visibleCount);

  const inner = React.createElement(
    'div',
    { className: 'px-3 py-3 flex items-center justify-center' },
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: onLoadMore,
        className:
          'inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold cursor-pointer'
      },
      React.createElement(Loader2, { className: 'w-3.5 h-3.5 opacity-70' }),
      React.createElement('span', null, `Show more ${label} (${remaining} remaining)`)
    )
  );

  if (asTableRow) {
    return React.createElement(
      'tr',
      null,
      React.createElement(
        'td',
        { colSpan, className: 'bg-slate-50/60 border-t border-slate-100' },
        inner
      )
    );
  }

  return React.createElement(
    'div',
    { className: 'bg-slate-50/60 border-t border-slate-100' },
    inner
  );
};
