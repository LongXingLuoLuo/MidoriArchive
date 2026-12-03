import { afterEach, expect, it } from "bun:test";
import { app } from "../src/server/index";
import { lookupWorkArtwork, setWorkArtworkFetcherForTest } from "../src/server/services/workArtwork";
import { mergeWorkLookupConfig } from "../src/server/services/siteSettings";
import { createTestDb } from "./helpers/testDb";

afterEach(() => setWorkArtworkFetcherForTest());

it("uses the AniList image base override for banner and cover", async () => {
  const config = mergeWorkLookupConfig({ providers: { anilist: { imageBaseUrl: "https://images.example/base" }, tmdb: { enabled: false }, bangumi: { enabled: false } } });
  const fetcher = (async () => Response.json({ data: { Page: { media: [{ bannerImage: "https://s4.anilist.co/banner/a.jpg", coverImage: { extraLarge: "https://s4.anilist.co/cover/b.jpg" } }] } } })) as typeof fetch;
  const result = await lookupWorkArtwork({ title: "Anime", aliases: [], category: "anime", externalRef: null, config, fetcher });
  expect(result.landscapes[0].url).toBe("https://images.example/base/banner/a.jpg");
  expect(result.portraits[0].url).toBe("https://images.example/base/cover/b.jpg");
});

it("returns independent artwork candidates, supports custom search and preserves metadata on image edits", async () => {
  const db = createTestDb(); const calls: string[] = [];
  try {
    setWorkArtworkFetcherForTest((async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); calls.push(url);
      if (url.includes("/images?")) return Response.json({ backdrops: [
        { file_path: "/a.jpg", width: 1920, height: 1080 }, { file_path: "/a.jpg", width: 1920, height: 1080 },
        { file_path: "/b.jpg", width: 1280, height: 720 },
      ], posters: [{ file_path: "/p.jpg", width: 500, height: 750 }] });
      if (url.includes("themoviedb.org/3/search")) return Response.json({ results: [{ id: 12, name: "Search result" }] });
      if (url.includes("graphql.anilist")) return Response.json({ data: { Page: { media: [
        { bannerImage: "https://anilist.test/banner.jpg", coverImage: { extraLarge: "https://anilist.test/poster.jpg" } },
      ] } } });
      if (url.includes("api.bgm.tv")) return Response.json({ list: [{ images: { large: "http://lain.bgm.tv/poster.jpg" } }] });
      if (init?.method === "HEAD") return new Response(null, { status: 200 });
      throw new Error(`unexpected ${url}`);
    }) as typeof fetch);
    const env = { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true", TMDB_API_TOKEN: "token" };
    const request = async (method: string, path: string, data?: unknown) => {
      const response = await app.request(`/api/admin${path}`, { method, ...(data === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(data) }) }, env);
      return { response, data: await response.json() as any };
    };
    const created = await request("POST", "/works", { title: "Anime 第一季", category: "anime", externalRef: "tmdb:tv:9", totalEpisodes: 12, coverUrl: "old", posterUrl: "old-poster" });
    expect(created.response.status).toBe(201); const id = created.data.item.id;
    const artwork = await request("GET", `/works/${id}/artwork`);
    expect(artwork.response.status).toBe(200);
    expect(artwork.data.item.landscapes.map((x: any) => x.url)).toEqual([
      "https://image.tmdb.org/t/p/w780/a.jpg", "https://image.tmdb.org/t/p/w780/b.jpg", "https://anilist.test/banner.jpg",
    ]);
    expect(artwork.data.item.portraits.map((x: any) => x.url)).toEqual([
      "https://image.tmdb.org/t/p/w500/p.jpg", "https://anilist.test/poster.jpg", "https://lain.bgm.tv/poster.jpg",
    ]);
    expect(calls.some((url) => url.includes("/tv/9/images?"))).toBe(true);
    const custom = await request("GET", `/works/${id}/artwork?q=custom`);
    expect(custom.response.status).toBe(200);
    expect(calls.some((url) => url.includes("/search/tv?query=custom"))).toBe(true);
    expect(calls.some((url) => url.includes("/tv/12/images?"))).toBe(true);
    const patched = await request("PATCH", `/works/${id}`, { coverUrl: "new-cover", posterUrl: "new-poster" });
    expect(patched.data.item).toMatchObject({ title: "Anime 第一季", totalEpisodes: 12, coverUrl: "new-cover", posterUrl: "new-poster" });
    expect((await request("GET", "/works/missing/artwork")).response.status).toBe(404);
  } finally { db.close(); }
});

it("returns all hashed Steam assets using the configured image proxy in one batch", async () => {
  const calls: string[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input); calls.push(url);
    if (url.includes("IStoreBrowseService")) {
      expect(new Headers(init?.headers).get("accept")).toBe("application/json");
      return Response.json({ response: { store_items: [{ appid: 4348910, assets: {
        asset_url_format: "steam/apps/4348910/hash/${FILENAME}?t=1", main_capsule: "capsule_616x353_schinese.jpg",
        header: "header.jpg", library_hero: "hero.jpg", library_capsule_2x: "portrait2x.jpg", library_capsule: "portrait.jpg",
      } }] } });
    }
    throw new Error(`Unexpected ${url}`);
  }) as typeof fetch;
  const config = mergeWorkLookupConfig({ providers: { steam: { imageBaseUrl: "https://images.example" }, tmdb: { enabled: false }, bangumi: { enabled: false } } });
  const result = await lookupWorkArtwork({ title: "深空当铺", aliases: [], category: "game", externalRef: "steam:4348910", fetcher, config });
  expect(result.landscapes).toHaveLength(3); expect(result.portraits).toHaveLength(2);
  expect(result.landscapes[0]).toMatchObject({ url: "https://images.example/store_item_assets/steam/apps/4348910/hash/capsule_616x353_schinese.jpg?t=1", width: 616, height: 353 });
  expect(result.portraits[0]).toMatchObject({ width: 1200, height: 1800 });
  expect(calls).toHaveLength(1); expect(result.warnings).toEqual([]);
});

it.each(["500", "network"])("falls back to fixed Steam assets on %s", async (failure) => {
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("IStoreBrowseService")) {
      if (failure === "500") return new Response(null, { status: 500 });
      throw new Error("network");
    }
    if (init?.method === "HEAD") return new Response(null, { status: String(input).includes("header.jpg") ? 200 : 404 });
    throw new Error("unexpected");
  }) as typeof fetch;
  const config = mergeWorkLookupConfig({ providers: { tmdb: { enabled: false }, bangumi: { enabled: false } } });
  const result = await lookupWorkArtwork({ title: "Game", aliases: [], category: "game", externalRef: "steam:123", fetcher, config });
  expect(result.landscapes).toHaveLength(1);
  expect(result.landscapes[0].url).toContain("/123/header.jpg");
  expect(result.warnings).toEqual([]);
});

it("probes Steam artwork and tolerates failing individual providers", async () => {
  const db = createTestDb();
  try {
    setWorkArtworkFetcherForTest((async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "HEAD") return new Response(null, { status: String(input).includes("header.jpg") ? 404 : 200 });
      if (String(input).includes("themoviedb")) throw new Error("offline");
      throw new Error("unexpected");
    }) as typeof fetch);
    const env = { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true", TMDB_API_TOKEN: "token" };
    const created = await app.request("/api/admin/works", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Game", category: "game", externalRef: "steam:123" }) }, env);
    const id = ((await created.json()) as any).item.id;
    const response = await app.request(`/api/admin/works/${id}/artwork`, {}, env);
    const result = await response.json() as any;
    expect(response.status).toBe(200); expect(result.item.warnings).toHaveLength(1);
    expect(result.item.landscapes).toHaveLength(2); expect(result.item.portraits).toHaveLength(2);
    expect(result.item.portraits[0]).toMatchObject({ width: 1200, height: 1800, provider: "steam" });
  } finally { db.close(); }
});
