import { useCallback, useEffect, useRef, useState } from "react";

export interface UseInViewLoadOptions {
  eager?: boolean;
  rootMargin?: string;
}

export function useInViewLoad({ eager = false, rootMargin = "320px 0px" }: UseInViewLoadOptions = {}): {
  ref: (node: Element | null) => void;
  shouldLoad: boolean;
} {
  const [node, setNode] = useState<Element | null>(null);
  const [inView, setInView] = useState(() => eager || typeof IntersectionObserver === "undefined");

  useEffect(() => {
    if (eager) {
      setInView(true);
      return;
    }
    if (inView || !node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setInView(true);
        observer.disconnect();
      }
    }, { rootMargin });
    observer.observe(node);
    return () => observer.disconnect();
  }, [eager, inView, node, rootMargin]);

  return { ref: setNode, shouldLoad: eager || inView || typeof IntersectionObserver === "undefined" };
}

export interface UseInfiniteScrollSentinelOptions {
  enabled: boolean;
  loading?: boolean;
  onLoadMore: () => void;
  rootMargin?: string;
  recheckKey?: string | number;
}

export function useInfiniteScrollSentinel({
  enabled,
  loading = false,
  onLoadMore,
  rootMargin = "360px 0px",
  recheckKey,
}: UseInfiniteScrollSentinelOptions): (node: Element | null) => void {
  const [node, setNode] = useState<Element | null>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  useEffect(() => {
    if (!enabled || loading || !node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onLoadMoreRef.current();
    }, { rootMargin });
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, loading, node, rootMargin, recheckKey]);

  return setNode;
}

export interface UseProgressiveRevealOptions {
  total: number;
  initial?: number;
  step?: number;
  resetKey: string;
  rootMargin?: string;
}

export function useProgressiveReveal({
  total,
  initial = 24,
  step = 24,
  resetKey,
  rootMargin = "400px 0px",
}: UseProgressiveRevealOptions): {
  visibleCount: number;
  hasMore: boolean;
  showMore: () => void;
  sentinelRef: (node: Element | null) => void;
} {
  const [state, setState] = useState(() => ({ key: resetKey, count: initial }));
  const effectiveCount = state.key === resetKey ? state.count : initial;
  const visibleCount = Math.min(total, effectiveCount);
  const hasMore = visibleCount < total;
  const showMore = useCallback(() => {
    setState((previous) => ({
      key: resetKey,
      count: (previous.key === resetKey ? previous.count : initial) + step,
    }));
  }, [resetKey, initial, step]);
  const sentinelRef = useInfiniteScrollSentinel({
    enabled: hasMore,
    onLoadMore: showMore,
    rootMargin,
    recheckKey: visibleCount,
  });
  return { visibleCount, hasMore, showMore, sentinelRef };
}
