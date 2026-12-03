import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, mock } from "bun:test";
import { siteConfig } from "../src/config/site.config";
import { app } from "../src/server/index";
import { createTestDb } from "./helpers/testDb";
import type { ThemeId } from "../src/shared/types";
import { getThemeSnapshot, setThemeStore, subscribeTheme, toggleThemeStore } from "../src/web/hooks/useTheme";

describe("foundation", () => {
  it("synchronizes all theme subscribers and rejects invalid themes", () => {
    setThemeStore("light");
    const first = mock(() => getThemeSnapshot());
    const second = mock(() => getThemeSnapshot());
    const unsubscribeFirst = subscribeTheme(first);
    const unsubscribeSecond = subscribeTheme(second);
    try {
      setThemeStore("dark");
      expect(getThemeSnapshot()).toBe("dark");
      expect(first).toHaveReturnedWith("dark");
      expect(second).toHaveReturnedWith("dark");
      setThemeStore("invalid-theme" as ThemeId);
      setThemeStore("warm-paper" as ThemeId);
      expect(getThemeSnapshot()).toBe("dark");
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
      toggleThemeStore();
      expect(getThemeSnapshot()).toBe("light");
      expect(first).toHaveReturnedWith("light");
      expect(second).toHaveReturnedWith("light");
      expect(first).toHaveBeenCalledTimes(2);
      expect(second).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribeFirst();
      unsubscribeSecond();
      setThemeStore("light");
    }
  });
  it("serves health, public metadata, and JSON 404", async () => {
    const test = createTestDb();
    try {
    const response = await app.request("/api/health", undefined, { db: test.db, sqlite: test.sqlite });
    expect(response.status).toBe(200);
    const health = await response.json();
    expect(Number.isNaN(Date.parse(health.timestamp))).toBe(false);
    expect(health).toMatchObject({
      ok: true, service: siteConfig.name, phase: siteConfig.phase,
      timestamp: expect.any(String), runtime: "bun", db: "ok", latencyMs: expect.any(Number),
    });
    const missing = await app.request("/api/health", undefined, {});
    expect(missing.status).toBe(503);
    expect(await missing.json()).toMatchObject({ ok: false, runtime: "bun", db: "error", error: expect.any(String) });
    const meta = await app.request("/api/public/meta", undefined, {});
    expect(meta.status).toBe(200);
    expect(await meta.json()).toEqual({
      name: siteConfig.name, subtitle: siteConfig.subtitle, streamerName: siteConfig.streamerName,
      timezone: siteConfig.timezone, phase: siteConfig.phase, defaultTheme: siteConfig.defaultTheme,
    });
    const notFound = await app.request("/api/unknown", undefined, {});
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toEqual({ ok: false, error: "Not Found" });
    } finally { test.close(); }
  });

  it("contains all required configuration dictionaries and default theme", () => {
    expect(siteConfig.defaultTheme).toBe("light");
    expect(siteConfig.themes.map((theme) => theme.id)).toEqual(["light", "dark"]);
    expect(siteConfig.themes.map((theme) => theme.id)).toContain(siteConfig.defaultTheme);
    expect(Object.keys(siteConfig.workCategories).sort()).toEqual(["game", "anime", "movie", "series", "other"].sort());
    expect(Object.keys(siteConfig.workStatuses).sort()).toEqual(["in_progress", "completed", "completed_offline", "recurring", "tried", "paused", "dropped"].sort());
    for (const dictionary of [siteConfig.workCategories, siteConfig.workStatuses, siteConfig.watchStatuses, siteConfig.gameStatuses]) {
      for (const entry of Object.values(dictionary)) expect(entry.label).toBeTruthy();
    }
  });

  it("does not use hard-coded colors or Tailwind palette classes in web sources", async () => {
    async function sources(dir: string): Promise<string[]> {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      }
      const files = await Promise.all(entries.map((entry) => {
        const path = join(dir, entry.name);
        return entry.isDirectory() ? sources(path) : Promise.resolve(/\.(ts|tsx)$/.test(entry.name) ? [path] : []);
      }));
      return files.flat();
    }
    const files = await sources(join(process.cwd(), "src", "web"));
    const hex = /#[\da-fA-F]{3}(?:[\da-fA-F]{3})?(?![\da-fA-F])/;
    const palette = /\b(?:bg|text|border|ring)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+\b/;
    for (const file of files) {
      const source = await readFile(file, "utf8");
      expect({ file, match: source.match(hex) }).toEqual({ file, match: null });
      expect({ file, match: source.match(palette) }).toEqual({ file, match: null });
    }
  });
});
