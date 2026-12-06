import { afterEach, describe, expect, it } from "bun:test";
import {
  getFilterPreferences,
  resetFilterPreferences,
  setHideCommentaryPreference,
  setHideNoActiveVideoPreference,
} from "../src/web/hooks/useFilterPreferences";

const originalWindow = globalThis.window;

function installMockWindow(initialRaw?: string) {
  const store = new Map<string, string>();
  if (initialRaw !== undefined) {
    store.set("midori:filter-preferences", initialRaw);
  }
  const storageListeners: Array<(event: StorageEvent) => void> = [];
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  const mockWindow = {
    localStorage,
    addEventListener: (type: string, listener: (event: StorageEvent) => void) => {
      if (type === "storage") storageListeners.push(listener);
    },
  } as unknown as Window;

  globalThis.window = mockWindow;
  return {
    store,
    emitStorage(key: string | null, newValue: string | null) {
      const event = { key, newValue, storageArea: localStorage } as unknown as StorageEvent;
      for (const listener of storageListeners) listener(event);
    },
  };
}

afterEach(() => {
  globalThis.window = originalWindow;
});

describe("useFilterPreferences store", () => {
  it("persists hideNoActiveVideo and hideCommentary to localStorage and supports reset", () => {
    const { store } = installMockWindow();
    expect(getFilterPreferences()).toEqual({
      hideNoActiveVideo: false,
      hideCommentary: false,
    });

    setHideNoActiveVideoPreference(true);
    expect(getFilterPreferences()).toEqual({
      hideNoActiveVideo: true,
      hideCommentary: false,
    });
    expect(JSON.parse(store.get("midori:filter-preferences")!)).toEqual({
      hideNoActiveVideo: true,
      hideCommentary: false,
    });

    setHideCommentaryPreference(true);
    expect(getFilterPreferences()).toEqual({
      hideNoActiveVideo: true,
      hideCommentary: true,
    });

    resetFilterPreferences();
    expect(getFilterPreferences()).toEqual({
      hideNoActiveVideo: false,
      hideCommentary: false,
    });
  });

  it("restores saved preferences and reacts to cross-tab storage events", () => {
    const { emitStorage } = installMockWindow(
      JSON.stringify({ hideNoActiveVideo: true, hideCommentary: false }),
    );
    expect(getFilterPreferences()).toEqual({
      hideNoActiveVideo: true,
      hideCommentary: false,
    });

    emitStorage(
      "midori:filter-preferences",
      JSON.stringify({ hideNoActiveVideo: false, hideCommentary: true }),
    );
    expect(getFilterPreferences()).toEqual({
      hideNoActiveVideo: false,
      hideCommentary: true,
    });

    emitStorage("midori:filter-preferences", "{invalid-json");
    expect(getFilterPreferences()).toEqual({
      hideNoActiveVideo: false,
      hideCommentary: false,
    });
  });
});
