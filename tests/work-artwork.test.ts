import { afterEach, expect, it } from "bun:test";
import { app } from "../src/server/index";
import { enrichCandidatesArtwork, lookupWorkArtwork, setWorkArtworkFetcherForTest } from "../src/server/services/workArtwork";
import { mergeWorkLookupConfig } from "../src/server/services/siteSettings";
import { createTestDb } from "./helpers/testDb";
import { encode as encodePng } from "fast-png";
import jpeg from "jpeg-js";
import { computeDHash, dedupeArtworkOptionsStructurally, dedupeArtworkOptionsVisually, hammingDistance } from "../src/server/services/imageDedupe";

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
  const config = mergeWorkLookupConfig({ providers: { steam: { imageBaseUrl: "https://images.example" }, tmdb: { enabled: false }, bangumi: { enabled: false }, vndb: { enabled: false } } });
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
  const config = mergeWorkLookupConfig({ providers: { tmdb: { enabled: false }, bangumi: { enabled: false }, vndb: { enabled: false } } });
  const result = await lookupWorkArtwork({ title: "Game", aliases: [], category: "game", externalRef: "steam:123", fetcher, config });
  expect(result.landscapes).toHaveLength(1);
  expect(result.landscapes[0].url).toContain("/123/header.jpg");
  expect(result.warnings).toEqual([]);
});

it("probes Steam artwork and tolerates failing individual providers", async () => {
  const db = createTestDb();
  try {
    setWorkArtworkFetcherForTest((async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("api.vndb.org")) return Response.json({ results: [] });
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
    expect(result.item.landscapes).toHaveLength(2); expect(result.item.portraits).toHaveLength(1);
    expect(result.item.portraits[0]).toMatchObject({ width: 1200, height: 1800, provider: "steam" });
  } finally { db.close(); }
});

it("searches a Latin alias for Steam and retrieves SteamGridDB and IGDB art", async () => {
  const seen: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input); seen.push(url);
    if (url.includes("id.twitch.tv")) return Response.json({ access_token: "a", expires_in: 3600 });
    if (url.includes("api.igdb.com")) return Response.json([{ id: 1, name: "Star Game", cover: { image_id: "abc" }, screenshots: [{ image_id: "shot" }], external_games: [{ category: 1, uid: "123" }] }]);
    if (url.includes("storesearch")) return Response.json({ items: url.includes("Star%20Game") ? [{ id: 123 }] : [] });
    if (url.includes("IStoreBrowseService")) return Response.json({ response: { store_items: [{ appid: 123, assets: { asset_url_format: "steam/apps/123/${FILENAME}", header: "header.jpg", library_capsule_2x: "library_capsule_2x.jpg" } }] } });
    if (url.includes("/games/steam/")) return Response.json({ data: { id: 99 } });
    if (url.includes("/heroes/")) return Response.json({ data: [{ url: "https://cdn2.steamgriddb.com/hero.png", width: 1920, height: 620 }] });
    if (url.includes("dimensions=600x900")) return Response.json({ data: [{ url: "https://cdn2.steamgriddb.com/grid.png", width: 600, height: 900 }] });
    if (url.includes("/grids/")) return Response.json({ data: [] });
    if (url.includes("api.vndb.org")) return Response.json({ results: [{ id: "v1", image: { url: "https://t.vndb.org/a.jpg" }, screenshots: [{ url: "https://t.vndb.org/b.jpg" }] }] });
    return Response.json({ list: [] });
  }) as typeof fetch;
  const result = await lookupWorkArtwork({ title: "星之游戏", aliases: ["Star Game"], category: "game", externalRef: null, fetcher,
    igdbClientId: "art-client", igdbClientSecret: "art-secret", steamGridDbApiKey: "key" });
  expect(seen.some((url) => url.includes("term=Star%20Game"))).toBe(true);
  for (const provider of ["steam", "igdb", "steamgriddb", "vndb"]) {
    expect(result.landscapes.some((x) => x.provider === provider)).toBe(true);
    expect(result.portraits.some((x) => x.provider === provider)).toBe(true);
  }
  expect(result.igdbConfigured).toBe(true);
  expect(result.steamGridDbConfigured).toBe(true);
});

it("deduplicates actual PNG and JPEG pixels using dHash", async () => {
  const width = 18, height = 16, data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, value = x * 14;
    data[i] = data[i + 1] = data[i + 2] = value; data[i + 3] = 255;
  }
  const png = encodePng({ width, height, data, channels: 4, depth: 8 });
  const jpg = jpeg.encode({ width, height, data }, 95).data;
  expect(computeDHash(png)).not.toBeNull();
  expect(hammingDistance(computeDHash(png)!, computeDHash(jpg)!)).toBeLessThanOrEqual(5);
  const items = [
    { url: "https://example.test/a", provider: "bangumi" as const, label: "small", width: 18, height: 16 },
    { url: "https://example.test/b", provider: "steam" as const, label: "large", width: 180, height: 160 },
  ];
  const fetcher = (async (input: RequestInfo | URL) => new Response(String(input).endsWith("/a") ? png : jpg)) as typeof fetch;
  expect(await dedupeArtworkOptionsVisually(items, { fetcher })).toEqual([items[1]]);
  expect(computeDHash(new Uint8Array([1, 2, 3]))).toBeNull();
});

it("deduplicates Steam timestamps and lower-resolution hashed capsule paths", () => {
  const high = { url: "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1/hash/library_capsule_schinese_2x.jpg?t=1", provider: "steam" as const, label: "high", width: 1200, height: 1800 };
  const low = { ...high, url: "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1/hash/library_capsule_schinese.jpg?t=2", width: 600, height: 900 };
  expect(dedupeArtworkOptionsStructurally([low, high, { ...high, url: high.url.replace("t=1", "t=2") }])).toEqual([high]);
});

it("reuses the Steam search app ID for a Chinese Bangumi work and tolerates a failed hero request", async () => {
  const calls: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input); calls.push(url);
    if (url.includes("storesearch")) return Response.json({ items: [{ id: 3470560 }] });
    if (url.includes("IStoreBrowseService")) return Response.json({ response: { store_items: [] } });
    if (url.includes("/games/steam/3470560")) return Response.json({ data: { id: 99 } });
    if (url.includes("/heroes/")) return new Response(null, { status: 404 });
    if (url.includes("dimensions=600x900")) return Response.json({ data: [{ url: "https://cdn2.steamgriddb.com/grid.png" }] });
    if (url.includes("/grids/")) return Response.json({ data: [] });
    if (url.includes("api.vndb.org")) return Response.json({ results: [] });
    if (url.includes("api.bgm.tv")) return Response.json({});
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  const result = await lookupWorkArtwork({ title: "千禧梦", aliases: [], category: "game", externalRef: "bgm:1", steamGridDbApiKey: "key", fetcher });
  expect(calls.filter((url) => url.includes("storesearch"))).toHaveLength(1);
  expect(calls.some((url) => url.includes("/games/steam/3470560"))).toBe(true);
  expect(calls.some((url) => url.includes("/search/autocomplete/"))).toBe(false);
  expect(result.portraits.some((item) => item.url === "https://cdn2.steamgriddb.com/grid.png")).toBe(true);
  expect(result.warnings).not.toContain("SteamGridDB 查询失败");
});

it("falls back from an unknown Steam ID through two autocomplete terms", async () => {
  const calls: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input); calls.push(url);
    if (url.includes("/games/steam/")) return new Response(null, { status: 404 });
    if (url.includes("/search/autocomplete/English")) return Response.json({ data: [] });
    if (url.includes("/search/autocomplete/")) return Response.json({ data: [{ id: 88 }] });
    if (url.includes("/heroes/")) return Response.json({ data: [{ url: "https://cdn.steamgriddb.com/a.png" }] });
    if (url.includes("/grids/")) return Response.json({ data: [] });
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  const config = mergeWorkLookupConfig({ providers: { bangumi: { enabled: false }, vndb: { enabled: false }, steam: { enabled: false } } });
  const result = await lookupWorkArtwork({ title: "中文", aliases: ["English"], category: "game", externalRef: "steam:123", steamGridDbApiKey: "key", fetcher, config });
  expect(calls.filter((url) => url.includes("/search/autocomplete/"))).toHaveLength(2);
  expect(result.landscapes[0].url).toBe("https://cdn.steamgriddb.com/a.png");
});

it("samples thumbnails for visual dedupe while returning original URLs", async () => {
  const bytes = encodePng({ width: 9, height: 8, channels: 4, depth: 8, data: new Uint8Array(9 * 8 * 4).fill(255) });
  const calls: string[] = [];
  const items = [
    { url: "https://example.test/original1", provider: "steamgriddb" as const, label: "one", width: 100, height: 100 },
    { url: "https://example.test/original2", provider: "steam" as const, label: "two", width: 200, height: 200 },
  ];
  const result = await dedupeArtworkOptionsVisually(items, {
    fetcher: (async (url: RequestInfo | URL) => { calls.push(String(url)); return new Response(bytes); }) as typeof fetch,
    resolveSampleUrl: (item) => item.url.replace("original", "thumb"),
  });
  expect(calls).toEqual(["https://example.test/thumb1", "https://example.test/thumb2"]);
  expect(result).toEqual([items[1]]);
});

it("enriches missing game artwork from SteamGridDB by original name", async () => {
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/search/autocomplete/")) return Response.json({ data: [{ id: 8 }] });
    if (url.includes("/heroes/")) return Response.json({ data: [{ url: "https://cdn.steamgriddb.com/hero.jpg" }] });
    if (url.includes("dimensions=600x900")) return Response.json({ data: [{ url: "https://cdn.steamgriddb.com/grid.jpg" }] });
    return Response.json({ data: [] });
  }) as typeof fetch;
  const candidate = { provider: "bangumi" as const, externalRef: "bgm:1", title: "游戏", originalTitle: "Game", aliases: [], category: "game" as const,
    releaseDate: null, totalEpisodes: null, coverUrl: null as string | null, posterUrl: null as string | null, existingWorkId: null };
  await enrichCandidatesArtwork([candidate], { steamGridDbApiKey: "key", fetcher });
  expect(candidate.coverUrl).toBe("https://cdn.steamgriddb.com/hero.jpg");
  expect(candidate.posterUrl).toBe("https://cdn.steamgriddb.com/grid.jpg");
});
