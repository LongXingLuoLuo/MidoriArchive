import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FavoriteWorkButton } from "../src/web/components/domain/FavoriteWorkButton";
import {
  clearFavoriteWorks,
  getFavoriteWorkIds,
  isFavoriteWork,
  toggleFavoriteWork,
} from "../src/web/hooks/useFavoriteWorks";

const originalWindow = globalThis.window;
const key = "midori:favorite-works";
let data: Map<string, string>;
let dispatchStorage: (event: Partial<StorageEvent>) => void;

beforeEach(() => {
  data = new Map();
  let listener: (event: StorageEvent) => void = () => {};
  const localStorage = {
    getItem: (name: string) => data.get(name) ?? null,
    setItem: (name: string, value: string) => { data.set(name, value); },
  };
  globalThis.window = {
    localStorage,
    addEventListener: (_type: string, callback: (event: StorageEvent) => void) => { listener = callback; },
  } as unknown as Window & typeof globalThis;
  dispatchStorage = (event) => listener(event as StorageEvent);
});

afterAll(() => { globalThis.window = originalWindow; });

describe("favorite works", () => {
  test("reads and normalizes stored IDs", () => {
    data.set(key, JSON.stringify(["a", "", "b", "a", 12, "  "]));
    expect(getFavoriteWorkIds()).toEqual(["a", "b"]);
    expect(isFavoriteWork("a")).toBe(true);
    expect(getFavoriteWorkIds()).toBe(getFavoriteWorkIds());
  });

  test("toggles favorites in newest-first order and returns their state", () => {
    expect(toggleFavoriteWork("a")).toBe(true);
    expect(toggleFavoriteWork("b")).toBe(true);
    expect(toggleFavoriteWork("a")).toBe(false);
    expect(toggleFavoriteWork("a")).toBe(true);
    expect(getFavoriteWorkIds()).toEqual(["a", "b"]);
    expect(JSON.parse(data.get(key)!)).toEqual(["a", "b"]);
  });

  test("handles invalid storage and storage events", () => {
    data.set(key, "{broken");
    expect(getFavoriteWorkIds()).toEqual([]);
    dispatchStorage({ key, newValue: '{"not":"an array"}' });
    expect(getFavoriteWorkIds()).toEqual([]);
    dispatchStorage({ key, newValue: '["other","other"]' });
    expect(getFavoriteWorkIds()).toEqual(["other"]);
    dispatchStorage({ key: null, newValue: null });
    expect(getFavoriteWorkIds()).toEqual([]);
  });

  test("clears favorites", () => {
    toggleFavoriteWork("a");
    clearFavoriteWorks();
    expect(getFavoriteWorkIds()).toEqual([]);
    expect(JSON.parse(data.get(key)!)).toEqual([]);
    expect(isFavoriteWork("a")).toBe(false);
  });

  test("renders FavoriteWorkButton overlay and button variants on SSR", () => {
    const overlayMarkup = renderToStaticMarkup(createElement(FavoriteWorkButton, { workId: "favorite-ssr" }));
    expect(overlayMarkup).toContain('aria-label="收藏作品"');
    expect(overlayMarkup).toContain('aria-pressed="false"');
    const overlayClasses = overlayMarkup.match(/<button[^>]*class="([^"]+)"/)?.[1].split(" ");
    expect(overlayClasses).toEqual(expect.arrayContaining(["top-2", "right-2", "size-8"]));

    const buttonMarkup = renderToStaticMarkup(createElement(FavoriteWorkButton, { workId: "favorite-ssr", variant: "button" }));
    expect(buttonMarkup).toContain('aria-pressed="false"');
    expect(buttonMarkup).toContain(">收藏</span>");
  });
});
