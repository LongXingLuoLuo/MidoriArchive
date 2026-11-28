import { useSyncExternalStore } from "react";
import { siteConfig, THEME_STORAGE_KEY } from "../../config/site.config";
import type { ThemeId } from "../../shared/types";

function isThemeId(value: unknown): value is ThemeId {
  return siteConfig.themes.some((theme) => theme.id === value);
}

function readTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemeId(saved)) return saved;
  } catch {
    // Storage can be unavailable in private or restricted browsing contexts.
  }
  if (typeof document !== "undefined" && isThemeId(document.documentElement.dataset.theme)) {
    return document.documentElement.dataset.theme;
  }
  return siteConfig.defaultTheme;
}

let currentTheme = readTheme();
const listeners = new Set<() => void>();

function applyTheme(next: ThemeId) {
  const changed = currentTheme !== next;
  currentTheme = next;
  if (typeof document !== "undefined") document.documentElement.dataset.theme = next;
  if (changed) listeners.forEach((listener) => listener());
}

export function getThemeSnapshot(): ThemeId {
  return currentTheme;
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setThemeStore(next: ThemeId): void {
  if (!isThemeId(next)) return;
  const changed = currentTheme !== next;
  currentTheme = next;
  if (typeof document !== "undefined") document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // The current tab still works when storage is unavailable.
  }
  if (changed) listeners.forEach((listener) => listener());
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    if (event.newValue === null) {
      applyTheme(siteConfig.defaultTheme);
    } else if (isThemeId(event.newValue)) {
      applyTheme(event.newValue);
    }
  });
}

export function useTheme(): {
  theme: ThemeId;
  setTheme: (next: ThemeId) => void;
  themes: typeof siteConfig.themes;
} {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, () => siteConfig.defaultTheme);
  return { theme, setTheme: setThemeStore, themes: siteConfig.themes };
}
