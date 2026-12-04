import { afterEach, describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CoverMedia } from "../src/web/components/CoverMedia";
import { useProgressiveReveal } from "../src/web/hooks/useInViewLoad";
import { WorkArtworkModal } from "../src/web/pages/admin/WorkArtworkModal";

// A minimal hook dispatcher exercises updates without adding a DOM dependency.
function hookHarness<T>(render: () => T) {
  const internals = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
    .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const slots: any[] = [];
  let cursor = 0;
  let effects: Array<() => void> = [];
  const changed = (a: unknown[] | undefined, b: unknown[]) => !a || a.length !== b.length || b.some((v, i) => !Object.is(v, a[i]));
  const dispatcher = {
    useState(initial: unknown) {
      const i = cursor++;
      if (!slots[i]) slots[i] = { value: typeof initial === "function" ? (initial as () => unknown)() : initial };
      return [slots[i].value, (value: unknown) => {
        slots[i].value = typeof value === "function" ? (value as (v: unknown) => unknown)(slots[i].value) : value;
      }];
    },
    useRef(initial: unknown) {
      const i = cursor++;
      return slots[i] ??= { current: initial };
    },
    useCallback(callback: unknown, deps: unknown[]) {
      const i = cursor++;
      if (!slots[i] || changed(slots[i].deps, deps)) slots[i] = { value: callback, deps };
      return slots[i].value;
    },
    useEffect(effect: () => void | (() => void), deps: unknown[]) {
      const i = cursor++;
      if (!slots[i] || changed(slots[i].deps, deps)) {
        const previous = slots[i];
        const next: { deps: unknown[]; cleanup?: () => void } = { deps };
        slots[i] = next;
        effects.push(() => { previous?.cleanup?.(); next.cleanup = effect() || undefined; });
      }
    },
  };
  return {
    render() {
      cursor = 0;
      effects = [];
      const previous = internals.H;
      internals.H = dispatcher;
      try {
        const result = render();
        effects.forEach((effect) => effect());
        return result;
      } finally {
        internals.H = previous;
      }
    },
    cleanup() { slots.forEach((slot) => slot?.cleanup?.()); },
  };
}

class ObserverMock {
  static instances: ObserverMock[] = [];
  disconnected = false;
  constructor(private callback: IntersectionObserverCallback, public options?: IntersectionObserverInit) {
    ObserverMock.instances.push(this);
  }
  observe() {}
  disconnect() { this.disconnected = true; }
  trigger() { this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
}

const originalObserver = globalThis.IntersectionObserver;
afterEach(() => {
  if (originalObserver === undefined) delete (globalThis as { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver;
  else globalThis.IntersectionObserver = originalObserver;
  ObserverMock.instances = [];
});

function images(node: unknown): Array<Record<string, any>> {
  if (Array.isArray(node)) return node.flatMap(images);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Record<string, any>;
  return [...(node.type === "img" ? [props] : []), ...images(props.children)];
}

describe("viewport image loading", () => {
  it("renders images on the server without IntersectionObserver", () => {
    delete (globalThis as { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver;
    const html = renderToStaticMarkup(React.createElement(CoverMedia, { posterUrl: "https://example.com/poster.jpg" }));
    expect(html).toContain("<img");
  });

  it("waits for intersection and loads the blurred background lazily", () => {
    globalThis.IntersectionObserver = ObserverMock as unknown as typeof IntersectionObserver;
    const harness = hookHarness(() => CoverMedia({ posterUrl: "https://example.com/poster.jpg" }));
    let element = harness.render();
    expect(images(element)).toHaveLength(0);
    (element.props as { ref: (node: Element) => void }).ref({} as Element);
    element = harness.render();
    expect(ObserverMock.instances[0]?.options?.rootMargin).toBe("320px 0px");
    ObserverMock.instances[0]!.trigger();
    element = harness.render();
    const renderedImages = images(element);
    expect(renderedImages).toHaveLength(2);
    expect(renderedImages[0]).toMatchObject({ loading: "lazy", fetchPriority: "low" });
    const html = renderToStaticMarkup(element);
    expect(html).toMatch(/<img[^>]*loading="lazy"[^>]*fetchPriority="low"/);
    expect(ObserverMock.instances[0]!.disconnected).toBe(true);
    harness.cleanup();
  });

  it("loads priority images immediately with high fetch priority", () => {
    globalThis.IntersectionObserver = ObserverMock as unknown as typeof IntersectionObserver;
    const html = renderToStaticMarkup(React.createElement(CoverMedia, { coverUrl: "https://example.com/a.jpg", priority: true }));
    expect(html).toContain("<img");
    expect(html).toContain('fetchPriority="high"');
    expect(ObserverMock.instances).toHaveLength(0);
  });
});

describe("progressive reveal", () => {
  it("increments, clamps, resets synchronously and rechecks the sentinel", () => {
    globalThis.IntersectionObserver = ObserverMock as unknown as typeof IntersectionObserver;
    let key = "first";
    const harness = hookHarness(() => useProgressiveReveal({ total: 60, resetKey: key }));
    let value = harness.render();
    expect(value.visibleCount).toBe(24);
    value.sentinelRef({} as Element);
    value = harness.render();
    expect(ObserverMock.instances[0]?.options?.rootMargin).toBe("400px 0px");
    ObserverMock.instances[0]!.trigger();
    value = harness.render();
    expect(value.visibleCount).toBe(48);
    expect(ObserverMock.instances).toHaveLength(2);
    ObserverMock.instances[1]!.trigger();
    value = harness.render();
    expect(value.visibleCount).toBe(60);
    expect(value.hasMore).toBe(false);
    key = "second";
    value = harness.render();
    expect(value.visibleCount).toBe(24);
    value.showMore();
    expect(harness.render().visibleCount).toBe(48);
    harness.cleanup();
  });

  it("keeps the artwork modal export available", () => {
    expect(typeof WorkArtworkModal).toBe("function");
  });
});
