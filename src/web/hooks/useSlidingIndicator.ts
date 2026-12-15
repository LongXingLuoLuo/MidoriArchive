import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";

export interface UseSlidingIndicatorOptions {
  activeSelector?: string;
  deps?: readonly unknown[];
}

export interface UseSlidingIndicatorResult<T extends HTMLElement = HTMLDivElement> {
  containerRef: RefObject<T | null>;
  indicatorStyle: CSSProperties | null;
  ready: boolean;
}

export function useSlidingIndicator<T extends HTMLElement = HTMLDivElement>({
  activeSelector = '[data-sliding-active="true"]',
  deps = [],
}: UseSlidingIndicatorOptions = {}): UseSlidingIndicatorResult<T> {
  const containerRef = useRef<T | null>(null);
  const readyRef = useRef(false);
  const [indicatorStyle, setIndicatorStyle] = useState<CSSProperties | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      readyRef.current = false;
      setReady(false);
      setIndicatorStyle(null);
      return;
    }

    let frameId: number | null = null;
    let observedActive: HTMLElement | null = null;
    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(measure)
      : null;

    function cancelReadyFrame() {
      if (frameId === null) return;
      window.cancelAnimationFrame(frameId);
      frameId = null;
    }

    function measure() {
      if (!container) return;
      const active = container.querySelector<HTMLElement>(activeSelector);
      if (active !== observedActive) {
        if (observedActive) observer?.unobserve(observedActive);
        if (active) observer?.observe(active);
        observedActive = active;
      }

      if (!active) {
        cancelReadyFrame();
        readyRef.current = false;
        setReady(false);
        setIndicatorStyle(null);
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      const left = activeRect.left - containerRect.left + container.scrollLeft - container.clientLeft;
      const width = `${activeRect.width}px`;
      const transform = `translate3d(${left}px, 0, 0)`;
      setIndicatorStyle((previous) =>
        previous?.width === width && previous.transform === transform
          ? previous
          : { width, transform },
      );

      if (!readyRef.current && frameId === null) {
        frameId = window.requestAnimationFrame(() => {
          frameId = null;
          readyRef.current = true;
          setReady(true);
        });
      }
    }

    observer?.observe(container);
    measure();
    window.addEventListener("resize", measure);
    return () => {
      cancelReadyFrame();
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [activeSelector, deps]);

  return { containerRef, indicatorStyle, ready };
}
