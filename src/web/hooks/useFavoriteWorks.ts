import { useSyncExternalStore } from "react";

const STORAGE_KEY = "midori:favorite-works";
const MAX_FAVORITES = 200;
const EMPTY_IDS: readonly string[] = Object.freeze([]);
const listeners = new Set<() => void>();
let snapshot: readonly string[] = EMPTY_IDS;
let initializedWindow: Window | undefined;

function parseIds(raw: string | null): readonly string[] {
  try {
    const value: unknown = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(value)) return EMPTY_IDS;
    const ids = [...new Set(value.filter((id): id is string =>
      typeof id === "string" && id.trim().length > 0,
    ))].slice(0, MAX_FAVORITES);
    return ids.length ? Object.freeze(ids) : EMPTY_IDS;
  } catch {
    return EMPTY_IDS;
  }
}

function updateSnapshot(next: readonly string[]): void {
  if (snapshot.length === next.length && snapshot.every((id, index) => id === next[index])) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function initialize(): void {
  if (typeof window === "undefined" || initializedWindow === window) return;
  initializedWindow = window;
  try {
    updateSnapshot(parseIds(window.localStorage.getItem(STORAGE_KEY)));
  } catch {
    updateSnapshot(EMPTY_IDS);
  }
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    try {
      if (event.storageArea && event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    updateSnapshot(parseIds(event.key === null ? null : event.newValue));
  });
}

export function getFavoriteWorkIds(): readonly string[] {
  initialize();
  return snapshot;
}

export function isFavoriteWork(workId: string): boolean {
  return getFavoriteWorkIds().includes(workId);
}

function save(next: readonly string[]): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Keep favorites usable in this tab when storage is unavailable.
  }
  updateSnapshot(next.length ? Object.freeze([...next]) : EMPTY_IDS);
}

export function toggleFavoriteWork(workId: string): boolean {
  const ids = getFavoriteWorkIds();
  if (!workId.trim()) return false;
  const isFavorite = ids.includes(workId);
  save(isFavorite ? ids.filter((id) => id !== workId) : [workId, ...ids].slice(0, MAX_FAVORITES));
  return !isFavorite;
}

export function clearFavoriteWorks(): void {
  initialize();
  save(EMPTY_IDS);
}

function subscribe(listener: () => void): () => void {
  initialize();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function getServerSnapshot(): readonly string[] {
  return EMPTY_IDS;
}

export function useFavoriteWorks(): {
  favoriteIds: readonly string[];
  isFavorite: (workId: string) => boolean;
  toggleFavorite: (workId: string) => boolean;
  clearFavorites: () => void;
} {
  const favoriteIds = useSyncExternalStore(subscribe, getFavoriteWorkIds, getServerSnapshot);
  return {
    favoriteIds,
    isFavorite: (workId) => favoriteIds.includes(workId),
    toggleFavorite: toggleFavoriteWork,
    clearFavorites: clearFavoriteWorks,
  };
}
