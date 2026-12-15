import { afterEach, expect, it } from "bun:test";
import { app } from "../src/server/index";
import { setWorkLookupFetcherForTest } from "../src/server/services/workLookup";
import { setWorkArtworkFetcherForTest } from "../src/server/services/workArtwork";
import { DEFAULT_WORK_LOOKUP_CONFIG, WORK_LOOKUP_CONFIG_KEY } from "../src/server/services/siteSettings";
import { createTestDb } from "./helpers/testDb";

afterEach(() => { setWorkLookupFetcherForTest(); setWorkArtworkFetcherForTest(); });

it("validates and persists settings, applies proxy configuration to both APIs, and resets", async () => {
  const db = createTestDb(); const calls: string[] = [];
  try {
    const fetcher = (async (input: RequestInfo | URL) => {
      const url = String(input); calls.push(url);
      if (url.includes("/search/subject/")) return Response.json({ list: [{ id: 1, type: 2, name: "Series", images: { common: "http://lain.bgm.tv/a.jpg", large: "http://lain.bgm.tv/a.jpg" } }] });
      return Response.json({ list: [] });
    }) as typeof fetch;
    setWorkLookupFetcherForTest(fetcher); setWorkArtworkFetcherForTest(fetcher);
    const env = { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" };
    const request = async (method: string, path: string, value?: unknown) => {
      const response = await app.request(`/api/admin${path}`, { method, ...(value === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(value) }) }, env);
      return { status: response.status, data: await response.json() as any };
    };
    expect((await request("GET", "/settings/work-lookup")).data.customized).toBe(false);
    for (const url of ["http://example.com", "https://localhost", "https://127.0.0.1", "https://[::1]"]) {
      expect((await request("PUT", "/settings/work-lookup", { providers: { bangumi: { apiBaseUrl: url } } })).status).toBe(400);
    }
    const put = await request("PUT", "/settings/work-lookup", { providers: {
      bangumi: { apiBaseUrl: "https://proxy.example/", imageBaseUrl: "https://images.example/" }, anilist: { enabled: false }, tmdb: { enabled: false }, steam: { enabled: false },
    } });
    expect(put.status).toBe(200); expect(put.data.config.providers.bangumi.apiBaseUrl).toBe("https://proxy.example");
    expect(put.data.config.providers.bangumi.maxResults).toBe(16);
    const lookup = await request("GET", "/works/lookup?q=Series&category=anime");
    expect(lookup.data.items[0].posterUrl).toBe("https://images.example/a.jpg");
    expect(calls.some((url) => url.startsWith("https://proxy.example/search/subject/"))).toBe(true);
    const work = await request("POST", "/works", { title: "Series", category: "anime" });
    const artwork = await request("GET", `/works/${work.data.item.id}/artwork`);
    expect(artwork.data.item.portraits[0].url).toBe("https://images.example/a.jpg");
    expect(calls.every((url) => url.startsWith("https://proxy.example/"))).toBe(true);
    expect((await request("GET", "/settings/work-lookup")).data.customized).toBe(true);
    const orders = { game: ["steam"], movie: ["tmdb"], series: ["bangumi"], anime: ["bangumi", "tmdb"], video_series: ["bangumi"], other: [] };
    expect((await request("PUT", "/settings/work-lookup", { categoryProviders: orders })).data.config.categoryProviders).toMatchObject(orders);
    expect((await request("GET", "/settings/work-lookup")).data.config.categoryProviders).toMatchObject(orders);
    expect((await request("PUT", "/settings/work-lookup", { categoryProviders: { game: ["steam", "steam"] } })).status).toBe(400);
    expect((await request("PUT", "/settings/work-lookup", { categoryProviders: { commentary: ["bangumi", "bangumi"] } })).status).toBe(400);
    expect((await request("PUT", "/settings/work-lookup", { categoryProviders: { video_series: ["tmdb", "tmdb"] } })).status).toBe(400);
    const reset = await request("DELETE", "/settings/work-lookup");
    expect(reset.data).toMatchObject({ customized: false, updatedAt: null });
    expect(reset.data.config.categoryProviders.game).not.toEqual(orders.game);
    for (const [path, value, invalid] of [
      ["/settings/stream-quick-tags", ["Chat", "Game"], ["same", "same"]],
      ["/settings/clip-filter", { minDurationSec: 10, maxDurationSec: 60, minViews: 2, excludeKeywords: ["spoiler"] }, { minDurationSec: 60, maxDurationSec: 10 }],
    ] as const) {
      expect((await request("GET", path)).data.customized).toBe(false);
      expect((await request("PUT", path, invalid)).status).toBe(400);
      expect((await request("PUT", path, value)).data).toMatchObject({ config: value, customized: true });
      expect((await request("GET", path)).data).toMatchObject({ config: value, customized: true });
      expect((await request("DELETE", path)).data).toMatchObject({ customized: false, updatedAt: null });
      expect((await request("GET", path)).data.customized).toBe(false);
    }
  } finally { db.close(); }
});

it("ignores the old commentary key and fills omitted defaults in persisted work-lookup JSON", async () => {
  const db = createTestDb();
  try {
    const legacy = {
      providers: { bangumi: { enabled: false } },
      categoryProviders: {
        all: ["tmdb", "bangumi"],
        game: ["steam"],
        movie: ["tmdb"],
        series: ["bangumi"],
        anime: ["bangumi"],
        other: ["tmdb"],
        commentary: ["removed-provider"],
      },
    };
    db.sqlite.prepare("INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)")
      .run(WORK_LOOKUP_CONFIG_KEY, JSON.stringify(legacy), "2026-01-01T00:00:00.000Z");

    const response = await app.request("/api/admin/settings/work-lookup", {}, {
      db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true",
    });
    expect(response.status).toBe(200);
    const body = await response.json() as any;
    expect(body.customized).toBe(true);
    expect(body.config.providers.bangumi.enabled).toBe(false);
    const { commentary: _legacyCommentary, ...categoryProviders } = legacy.categoryProviders;
    expect(body.config.categoryProviders).toEqual({
      ...categoryProviders,
      video_series: DEFAULT_WORK_LOOKUP_CONFIG.categoryProviders.video_series,
    });
  } finally { db.close(); }
});
