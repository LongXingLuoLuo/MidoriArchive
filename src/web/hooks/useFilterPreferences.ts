import { useSyncExternalStore } from "react";

export interface FilterPreferences {
  /** 是否屏蔽无可用录播（等价于仅看有可用录播） */
  hideNoActiveVideo: boolean;
  /** 是否屏蔽解说作品 */
  hideCommentary: boolean;
}

const STORAGE_KEY = "midori:filter-preferences";
const DEFAULT_PREFERENCES: FilterPreferences = Object.freeze({
  hideNoActiveVideo: false,
  hideCommentary: false,
});

const listeners = new Set<() => void>();
let snapshot: FilterPreferences = DEFAULT_PREFERENCES;
let initializedWindow: Window | undefined;

function parsePreferences(raw: string | null): FilterPreferences {
  if (!raw) return DEFAULT_PREFERENCES;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return DEFAULT_PREFERENCES;
    const record = parsed as Record<string, unknown>;
    const hideNoActiveVideo = record.hideNoActiveVideo === true;
    const hideCommentary = record.hideCommentary === true;
    if (!hideNoActiveVideo && !hideCommentary) return DEFAULT_PREFERENCES;
    return Object.freeze({ hideNoActiveVideo, hideCommentary });
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function updateSnapshot(next: FilterPreferences): void {
  if (
    snapshot.hideNoActiveVideo === next.hideNoActiveVideo &&
    snapshot.hideCommentary === next.hideCommentary
  ) {
    return;
  }
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function initialize(): void {
  if (typeof window === "undefined" || initializedWindow === window) return;
  initializedWindow = window;
  try {
    updateSnapshot(parsePreferences(window.localStorage.getItem(STORAGE_KEY)));
  } catch {
    updateSnapshot(DEFAULT_PREFERENCES);
  }
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    try {
      if (event.storageArea && event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    updateSnapshot(parsePreferences(event.key === null ? null : event.newValue));
  });
}

export function getFilterPreferences(): FilterPreferences {
  initialize();
  return snapshot;
}

function save(next: FilterPreferences): void {
  const normalized: FilterPreferences =
    !next.hideNoActiveVideo && !next.hideCommentary
      ? DEFAULT_PREFERENCES
      : Object.freeze({
          hideNoActiveVideo: next.hideNoActiveVideo,
          hideCommentary: next.hideCommentary,
        });
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch {
    // 存储不可用时仅在当前标签页生效
  }
  updateSnapshot(normalized);
}

export function setHideNoActiveVideoPreference(hideNoActiveVideo: boolean): void {
  const current = getFilterPreferences();
  save({ ...current, hideNoActiveVideo });
}

export function setHideCommentaryPreference(hideCommentary: boolean): void {
  const current = getFilterPreferences();
  save({ ...current, hideCommentary });
}

export function resetFilterPreferences(): void {
  initialize();
  save(DEFAULT_PREFERENCES);
}

function subscribe(listener: () => void): () => void {
  initialize();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getServerSnapshot(): FilterPreferences {
  return DEFAULT_PREFERENCES;
}

export function useFilterPreferences(): FilterPreferences & {
  setHideNoActiveVideo: (next: boolean) => void;
  setHideCommentary: (next: boolean) => void;
  resetPreferences: () => void;
} {
  const prefs = useSyncExternalStore(
    subscribe,
    getFilterPreferences,
    getServerSnapshot,
  );
  return {
    hideNoActiveVideo: prefs.hideNoActiveVideo,
    hideCommentary: prefs.hideCommentary,
    setHideNoActiveVideo: setHideNoActiveVideoPreference,
    setHideCommentary: setHideCommentaryPreference,
    resetPreferences: resetFilterPreferences,
  };
}
