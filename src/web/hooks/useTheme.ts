import { useEffect, useSyncExternalStore } from "react";
import { siteConfig, THEME_STORAGE_KEY } from "../../config/site.config";
import type { ThemeId } from "../../shared/types";

function isThemeId(value: unknown): value is ThemeId {
  return siteConfig.themes.some((theme) => theme.id === value);
}

function normalizeStoredTheme(value: unknown): ThemeId | null {
  if (isThemeId(value)) return value;
  if (value === "midnight-tea") return "dark";
  if (value === "neutral-mint" || value === "warm-paper") return "light";
  return null;
}

let defaultThemePreference: ThemeId = siteConfig.defaultTheme;

function hasStoredThemePreference(): boolean {
  try {
    return normalizeStoredTheme(localStorage.getItem(THEME_STORAGE_KEY)) !== null;
  } catch {
    return false;
  }
}

function readTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    const normalized = normalizeStoredTheme(saved);
    if (normalized) {
      if (saved !== normalized) {
        try {
          localStorage.setItem(THEME_STORAGE_KEY, normalized);
        } catch {
          // Preserve the migrated theme even if writing is unavailable.
        }
      }
      return normalized;
    }
  } catch {
    // Storage can be unavailable in private or restricted browsing contexts.
  }
  if (typeof document !== "undefined" && isThemeId(document.documentElement.dataset.theme)) {
    return document.documentElement.dataset.theme;
  }
  return defaultThemePreference;
}

let currentTheme = readTheme();
if (typeof document !== "undefined") {
  document.documentElement.dataset.theme = currentTheme;
}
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

export function syncDefaultTheme(nextDefault: ThemeId): void {
  if (!isThemeId(nextDefault)) return;
  defaultThemePreference = nextDefault;
  if (!hasStoredThemePreference()) {
    applyTheme(nextDefault);
  }
}

export function toggleThemeStore(): void {
  setThemeStore(currentTheme === "dark" ? "light" : "dark");
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    if (event.newValue === null) {
      applyTheme(defaultThemePreference);
    } else {
      const normalized = normalizeStoredTheme(event.newValue);
      if (normalized) applyTheme(normalized);
    }
  });
}

export function useTheme(): {
  theme: ThemeId;
  setTheme: (next: ThemeId) => void;
  toggleTheme: () => void;
  themes: typeof siteConfig.themes;
} {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, () => siteConfig.defaultTheme);
  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = theme;
    }
  }, [theme]);
  return { theme, setTheme: setThemeStore, toggleTheme: toggleThemeStore, themes: siteConfig.themes };
}
