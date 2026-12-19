import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

interface PullToRefreshProps {
  onRefresh: () => void | Promise<void>;
  disabled?: boolean;
  className?: string;
  scrollClassName?: string;
  onScroll?: React.UIEventHandler<HTMLDivElement>;
  children: React.ReactNode;
}

const PULL_THRESHOLD = 62;
const MAX_PULL = 96;
const REST_PULL = 48;
const MIN_SPIN_MS = 380;

export const PullToRefresh: React.FC<PullToRefreshProps> = ({
  onRefresh,
  disabled = false,
  className = 'flex-1 min-h-0 flex flex-col',
  scrollClassName = 'flex-1 overflow-y-auto explorer-scroll',
  onScroll,
  children,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [pullY, setPullY] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const refreshingRef = useRef(refreshing);
  refreshingRef.current = refreshing;

  const gestureRef = useRef<{
    startX: number;
    startY: number;
    locked: 'pull' | 'reject' | null;
    pullY: number;
    hapticFired: boolean;
  } | null>(null);

  const triggerRefresh = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    setPullY(REST_PULL);
    const start = Date.now();
    try {
      await Promise.resolve(onRefreshRef.current());
    } catch {
      // Keep UI responsive even if refresh fails
    } finally {
      const elapsed = Date.now() - start;
      const wait = Math.max(0, MIN_SPIN_MS - elapsed);
      window.setTimeout(() => {
        setRefreshing(false);
        refreshingRef.current = false;
        setPullY(0);
      }, wait);
    }
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const onTouchStart = (e: TouchEvent) => {
      if (disabledRef.current || refreshingRef.current || e.touches.length !== 1) {
        gestureRef.current = null;
        return;
      }
      if (el.scrollTop > 1) {
        gestureRef.current = null;
        return;
      }
      if (document.querySelector('.drag-pop-active, .item-drag-source')) {
        gestureRef.current = null;
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [data-no-pull-refresh]')) {
        gestureRef.current = null;
        return;
      }
      gestureRef.current = {
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        locked: null,
        pullY: 0,
        hapticFired: false,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const g = gestureRef.current;
      if (!g || disabledRef.current || refreshingRef.current || e.touches.length !== 1) return;

      if (document.querySelector('.drag-pop-active, .item-drag-source')) {
        g.locked = 'reject';
        if (g.pullY !== 0) {
          g.pullY = 0;
          setPullY(0);
        }
        return;
      }

      const dx = e.touches[0].clientX - g.startX;
      const dy = e.touches[0].clientY - g.startY;

      if (!g.locked) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (dy > 0 && el.scrollTop <= 1 && Math.abs(dy) > Math.abs(dx) * 1.25) {
          g.locked = 'pull';
        } else {
          g.locked = 'reject';
          return;
        }
      }

      if (g.locked !== 'pull') return;

      if (dy <= 0) {
        g.pullY = 0;
        setPullY(0);
        return;
      }

      // Prevent native overscroll / browser pull-to-refresh while actively pulling
      if (e.cancelable) e.preventDefault();

      // Smooth rubber-band resistance
      const next = Math.min(MAX_PULL, dy * 0.48);
      g.pullY = next;
      setPullY(next);

      if (next >= PULL_THRESHOLD && !g.hapticFired) {
        g.hapticFired = true;
        try {
          navigator.vibrate?.(10);
        } catch {
          // Ignore environments without vibration API
        }
      } else if (next < PULL_THRESHOLD) {
        g.hapticFired = false;
      }
    };

    const finishGesture = () => {
      const g = gestureRef.current;
      gestureRef.current = null;
      if (!g) return;
      if (g.locked === 'pull' && g.pullY >= PULL_THRESHOLD && !refreshingRef.current) {
        void triggerRefresh();
      } else if (g.pullY > 0 && !refreshingRef.current) {
        setPullY(0);
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', finishGesture, { passive: true });
    el.addEventListener('touchcancel', finishGesture, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', finishGesture);
      el.removeEventListener('touchcancel', finishGesture);
    };
  }, [triggerRefresh]);

  const progress = Math.min(1, pullY / PULL_THRESHOLD);
  const ready = pullY >= PULL_THRESHOLD;
  const active = pullY > 0 || refreshing;
  const isDraggingPull = pullY > 0 && !refreshing;

  // Offset the floating spinner smoothly from just above the top edge
  const indicatorY = refreshing ? 14 : Math.max(-44, pullY * 0.85 - 40);
  const iconRotate = refreshing ? 0 : progress * 240;

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {/* Floating pull-to-refresh indicator */}
      <div
        aria-hidden={!active}
        className="pointer-events-none absolute left-1/2 top-0 z-30 flex items-center justify-center"
        style={{
          transform: `translate3d(-50%, ${indicatorY}px, 0) scale(${refreshing ? 1 : 0.72 + progress * 0.28})`,
          opacity: refreshing ? 1 : Math.min(1, progress * 1.15),
          transition: isDraggingPull
            ? 'none'
            : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease',
        }}
      >
        <div
          className={`w-9 h-9 rounded-full bg-white dark:bg-[#1E242D] border shadow-md flex items-center justify-center transition-colors ${
            ready || refreshing
              ? 'border-[#1D6FD8]/40 text-[#1D6FD8]'
              : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300'
          }`}
        >
          <RefreshCw
            className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
            style={refreshing ? undefined : { transform: `rotate(${iconRotate}deg)` }}
          />
        </div>
      </div>

      {/* Scrollable viewport */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className={`${scrollClassName} overscroll-y-contain`}
        style={
          active
            ? {
                transform: `translate3d(0, ${pullY * 0.55}px, 0)`,
                transition: isDraggingPull
                  ? 'none'
                  : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
            : undefined
        }
      >
        {children}
      </div>
    </div>
  );
};
