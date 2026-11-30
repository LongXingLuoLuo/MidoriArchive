import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { siteConfig } from "../src/config/site.config";
import { app } from "../src/worker/index";
import type { AppBindings } from "../src/worker/env";
import type { ThemeId } from "../src/shared/types";
import { getThemeSnapshot, setThemeStore, subscribeTheme } from "../src/web/hooks/useTheme";

describe("M1 foundation", () => {
  it("synchronizes all theme subscribers and rejects invalid themes", () => {
    setThemeStore("neutral-mint");
    const first = vi.fn(() => getThemeSnapshot());
    const second = vi.fn(() => getThemeSnapshot());
    const unsubscribeFirst = subscribeTheme(first);
    const unsubscribeSecond = subscribeTheme(second);
    try {
      setThemeStore("warm-paper");
      expect(getThemeSnapshot()).toBe("warm-paper");
      expect(first).toHaveReturnedWith("warm-paper");
      expect(second).toHaveReturnedWith("warm-paper");
      setThemeStore("invalid-theme" as ThemeId);
      expect(getThemeSnapshot()).toBe("warm-paper");
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribeFirst();
      unsubscribeSecond();
      setThemeStore("neutral-mint");
    }
  });
  it("serves health, public metadata, and JSON 404", async () => {
    const first = vi.fn().mockResolvedValue({ 1: 1 });
    const prepare = vi.fn().mockReturnValue({ first });
    const env = { DB: { prepare } as unknown as NonNullable<AppBindings["DB"]> };
    const response = await app.request("/api/health", undefined, env);
    expect(response.status).toBe(200);
    const health = await response.json();
    expect(health).toMatchObject({
      ok: true, service: siteConfig.name, phase: siteConfig.phase,
      timestamp: expect.any(String), d1: { connected: true, latencyMs: expect.any(Number) },
    });
    expect(Number.isNaN(Date.parse(health.timestamp))).toBe(false);
    expect(prepare).toHaveBeenCalledWith("SELECT 1");
    const missing = await app.request("/api/health", undefined, {});
    expect(missing.status).toBe(200);
    expect(await missing.json()).toMatchObject({ ok: true, d1: { connected: false, error: expect.any(String) } });
    const meta = await app.request("/api/public/meta", undefined, {});
    expect(meta.status).toBe(200);
    expect(await meta.json()).toEqual({
      name: siteConfig.name, subtitle: siteConfig.subtitle, streamerName: siteConfig.streamerName,
      timezone: siteConfig.timezone, phase: siteConfig.phase, defaultTheme: siteConfig.defaultTheme,
    });
    const notFound = await app.request("/api/unknown", undefined, {});
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toEqual({ ok: false, error: "Not Found" });
  });

  it("contains all required configuration dictionaries and default theme", () => {
    expect(siteConfig.themes.map((theme) => theme.id)).toContain(siteConfig.defaultTheme);
    expect(Object.keys(siteConfig.streamCategories).sort()).toEqual(["game", "movie", "anime", "tokusatsu", "chat", "singing", "watch_together", "dream_flower", "radio", "collab", "special"].sort());
    expect(Object.keys(siteConfig.workCategories).sort()).toEqual(["game", "anime", "movie", "tokusatsu", "drama", "book", "other"].sort());
    expect(Object.keys(siteConfig.sourceTypes).sort()).toEqual(["official", "archive_group", "wild_backup", "clip"].sort());
    expect(Object.keys(siteConfig.workStatuses).sort()).toEqual(["planned", "in_progress", "completed", "paused", "dropped"].sort());
    expect(Object.keys(siteConfig.segmentTypes).sort()).toEqual(["opening", "chat", "main", "interaction", "break", "collab", "ending"].sort());
    for (const dictionary of [siteConfig.streamCategories, siteConfig.segmentTypes, siteConfig.workCategories, siteConfig.sourceTypes, siteConfig.workStatuses]) {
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
      expect(source, file).not.toMatch(hex);
      expect(source, file).not.toMatch(palette);
    }
  });
});
