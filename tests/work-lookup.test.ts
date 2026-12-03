import { afterEach, expect, it } from "bun:test";
import { app } from "../src/server/index";
import { setWorkLookupFetcherForTest } from "../src/server/services/workLookup";
import { lookupExternalWorks } from "../src/server/services/workLookup";
import { createTestDb } from "./helpers/testDb";
import { mergeWorkLookupConfig } from "../src/server/services/siteSettings";

afterEach(() => setWorkLookupFetcherForTest());
it("aggregates providers, handles fallback, and marks existing references", async () => {
  const test = createTestDb();
  try {
    const calls: string[] = [];
    setWorkLookupFetcherForTest((async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); calls.push(url);
      if (url.includes("storesearch")) return Response.json({ items: [{ id: 1, name: "One" }, { id: 2, name: "Two" }] });
      if (init?.method === "HEAD") return new Response(null, { status: url.includes("/1/") || (url.includes("/2/") && url.endsWith("/header.jpg")) ? 200 : 404 });
      if (url.includes("api.bgm.tv")) return Response.json({ list: [{ id: 42, name_cn: "作品", name: "Original", images: { common: "http://lain.bgm.tv/a.jpg" } }] });
      if (url.includes("themoviedb")) return Response.json({ results: [
        { id: 7, title: "Movie", original_title: "Original", backdrop_path: "/b.jpg", poster_path: "/p.jpg" },
        { id: 8, title: "Fallback", poster_path: "/p.jpg" },
      ] });
      throw new Error("unexpected");
    }) as typeof fetch);
    const env = { db: test.db, sqlite: test.sqlite, DEV_BYPASS_ACCESS: "true", TMDB_API_TOKEN: "token" };
    const create = await app.request("/api/admin/works", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Saved", category: "game", externalRef: "bgm:42" }) }, env);
    const saved = await create.json() as any;
    const lookup = async (path: string, bindings = env) => (await app.request(`/api/admin/works/lookup?${path}`, {}, bindings)).json() as Promise<any>;
    const game = await lookup("q=test&category=game");
    expect(game.items.map((x: any) => x.provider).sort()).toEqual(["bangumi", "steam", "steam"]);
    const one = game.items.find((x: any) => x.externalRef === "steam:1");
    const two = game.items.find((x: any) => x.externalRef === "steam:2");
    expect(one.coverUrl).toContain("capsule_616x353.jpg");
    expect(two.coverUrl).toContain("header.jpg");
    expect(game.items.find((x: any) => x.provider === "bangumi")).toMatchObject({ existingWorkId: saved.item.id, coverUrl: null, posterUrl: "https://lain.bgm.tv/a.jpg" });
    expect(one.posterUrl).toContain("library_600x900_2x.jpg");
    expect(two.posterUrl).toBeNull();
    const movie = await lookup("q=test&category=movie");
    const movieWithBackdrop = movie.items.find((x: any) => x.externalRef === "tmdb:movie:7");
    const posterOnly = movie.items.find((x: any) => x.externalRef === "tmdb:movie:8");
    expect(movieWithBackdrop.coverUrl).toBe("https://image.tmdb.org/t/p/w780/b.jpg");
    expect(movieWithBackdrop.posterUrl).toBe("https://image.tmdb.org/t/p/w500/p.jpg");
    expect(posterOnly.coverUrl).toBeNull();
    expect(posterOnly.posterUrl).toBe("https://image.tmdb.org/t/p/w500/p.jpg");
    const without = await lookup("q=test&category=movie", { ...env, TMDB_API_TOKEN: "" });
    expect(without.tmdbConfigured).toBe(false); expect(without.items[0].provider).toBe("bangumi");
    setWorkLookupFetcherForTest((async (input: RequestInfo | URL) => {
      if (String(input).includes("storesearch")) throw new Error("offline");
      return Response.json({ list: [] });
    }) as typeof fetch);
    const partial = await lookup("q=test&category=game");
    expect(partial.ok).toBe(true); expect(partial.warnings).toHaveLength(1);
    expect(calls.some((x) => x.includes("type=4"))).toBe(true);
  } finally { test.close(); }
});

it("uses batched Steam hashed assets and shares the landscape with matching Bangumi games", async () => {
  const calls: string[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input); calls.push(url);
    if (init?.method === "HEAD") return new Response(null, { status: 404 });
    if (url.includes("storesearch")) return Response.json({ items: [{ id: 4348910, name: "深空当铺：可能是偷的" }] });
    if (url.includes("api.bgm.tv")) return Response.json({ list: [{ id: 42, type: 4, name: "深空当铺：可能是偷的", images: { common: "http://lain.bgm.tv/portrait.jpg" } }] });
    if (url.includes("IStoreBrowseService")) return Response.json({ response: { store_items: [{
      appid: 4348910, assets: { asset_url_format: "steam/apps/4348910/${FILENAME}?t=123",
        main_capsule: "hash123/capsule_616x353_schinese.jpg", library_capsule_2x: "hash123/library_capsule_schinese_2x.jpg" },
    }] } });
    throw new Error(url);
  }) as typeof fetch;
  const result = await lookupExternalWorks({ query: "深空当铺", category: "game", fetcher });
  const steam = result.items.find((x) => x.provider === "steam")!;
  const bangumi = result.items.find((x) => x.provider === "bangumi")!;
  expect(steam.coverUrl).toBe("https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/4348910/hash123/capsule_616x353_schinese.jpg?t=123");
  expect(steam.posterUrl).toContain("/hash123/library_capsule_schinese_2x.jpg?t=123");
  expect(bangumi.coverUrl).toBe(steam.coverUrl);
  expect(bangumi.posterUrl).toBe("https://lain.bgm.tv/portrait.jpg");
  const batch = calls.filter((url) => url.includes("IStoreBrowseService"));
  expect(batch).toHaveLength(1);
  expect(JSON.parse(new URL(batch[0]).searchParams.get("input_json")!).ids).toEqual([{ appid: 4348910 }]);
});

it("enriches up to eight Bangumi anime in a single optional AniList request", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input); calls.push({ url, init });
    if (url.includes("api.bgm.tv")) return Response.json({ list: Array.from({ length: 10 }, (_, id) => ({
      id, type: 2, name_cn: `中文${id}`, name: `Japanese ${id}`, images: { common: `http://lain.bgm.tv/${id}.jpg` },
    })) });
    return Response.json({ data: { m0: { bannerImage: "https://img.example/banner.jpg" },
      m1: null, m2: { bannerImage: "http://insecure.example/a.jpg" } }, errors: [{ message: "partial" }] });
  }) as typeof fetch;
  const result = await lookupExternalWorks({ query: "anime", category: "anime", fetcher });
  const requests = calls.filter((call) => call.url === "https://graphql.anilist.co");
  expect(requests).toHaveLength(1);
  expect(requests[0].init?.method).toBe("POST");
  expect(new Headers(requests[0].init?.headers).get("content-type")).toBe("application/json");
  expect(new Headers(requests[0].init?.headers).get("accept")).toBe("application/json");
  expect(requests[0].init?.signal).toBeInstanceOf(AbortSignal);
  const body = JSON.parse(String(requests[0].init?.body));
  expect(body.variables).toEqual(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`q${i}`, `Japanese ${i}`])));
  expect(body.query).toContain("m7: Media(search: $q7, type: ANIME)");
  expect(result.items[0].coverUrl).toBe("https://img.example/banner.jpg");
  expect(result.items[1].coverUrl).toBeNull();
  expect(result.items[2].coverUrl).toBeNull();
  expect(result.items[8].coverUrl).toBeNull();
  expect(result.items[1].posterUrl).toBe("https://lain.bgm.tv/1.jpg");
  expect(result.warnings).toEqual([]);
});

it.each(["error", "timeout", "http500"])("silently retains Bangumi covers when AniList has %s", async (failure) => {
  const fetcher = (async (input: RequestInfo | URL) => {
    if (String(input).includes("api.bgm.tv")) return Response.json({ list: [
      { id: 1, type: 2, name: "Anime", images: { common: "http://lain.bgm.tv/cover.jpg" } },
    ] });
    if (failure === "http500") return new Response(null, { status: 500 });
    throw new DOMException("failed", failure === "timeout" ? "TimeoutError" : "NetworkError");
  }) as typeof fetch;
  const result = await lookupExternalWorks({ query: "anime", category: "anime", fetcher });
  expect(result.items[0].coverUrl).toBeNull();
  expect(result.items[0].posterUrl).toBe("https://lain.bgm.tv/cover.jpg");
  expect(result.warnings).toEqual([]);
});

it("routes all-category searches across providers and preserves real types", async () => {
  const urls: string[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input)); urls.push(url.toString());
    if (init?.method === "HEAD") return new Response(null, { status: 200 });
    if (url.hostname === "store.steampowered.com") return Response.json({ items: [{ id: 9, name: "Game" }] });
    if (url.hostname === "api.themoviedb.org") return Response.json({ results: [
      { id: 1, media_type: "person", name: "Person" },
      { id: 2, media_type: "movie", title: "Film", release_date: "2025-02-30" },
      { id: 3, media_type: "tv", name: "TV", genre_ids: [16], first_air_date: "2025-02-28" },
    ] });
    const type = Number(url.searchParams.get("type"));
    return Response.json({ list: [
      { id: type, type, name: `type ${type}`, air_date: "0000-00-00" },
      { id: 99, type: 2, name: "" },
      ...(type === 4 ? [{ id: 2, type: 2, name: "duplicate" }] : []),
    ] });
  }) as typeof fetch;
  const result = await lookupExternalWorks({ query: "test", category: "all", tmdbToken: "token", fetcher });
  expect(urls.filter((url) => url.includes("api.bgm.tv")).map((url) => {
    const params = new URL(url).searchParams; return [params.get("type"), params.get("max_results")];
  })).toEqual([["2", "10"], ["6", "6"], ["4", "5"]]);
  expect(result.items.map((item) => [item.externalRef, item.category, item.categoryEditable])).toEqual(expect.arrayContaining([
    ["tmdb:movie:2", "movie", false], ["tmdb:tv:3", "series", true], ["steam:9", "game", false],
    ["bgm:2", "anime", false], ["bgm:6", "series", true], ["bgm:4", "game", false],
  ]));
  expect(result.items.find((x) => x.externalRef === "tmdb:movie:2")?.releaseDate).toBeNull();
  expect(result.items.find((x) => x.externalRef === "bgm:2")?.releaseDate).toBeNull();
  expect(result.items.find((x) => x.externalRef === "tmdb:tv:3")?.releaseDate).toBe("2025-02-28");
});

it("prioritizes matching TMDB backdrops for Bangumi seasons before AniList fallback", async () => {
  const bodies: any[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("api.bgm.tv")) return Response.json({ list: [
      { id: 1, type: 2, name_cn: "美好世界 第一季", name: "Wonderful World Season 1", images: { common: "http://lain.bgm.tv/1.jpg" } },
      { id: 2, type: 2, name_cn: "美好世界 第四季", name: "Wonderful World Season 4", images: { common: "http://lain.bgm.tv/2.jpg" } },
      { id: 3, type: 2, name_cn: "其他番剧", images: { common: "http://lain.bgm.tv/3.jpg" } },
    ] });
    if (url.includes("themoviedb")) return Response.json({ results: [
      { id: 1, name: "美好世界", original_name: "Wonderful World", backdrop_path: "/wide.jpg" },
    ] });
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({ data: { m0: { bannerImage: "https://example.com/backup.jpg" } } });
  }) as typeof fetch;
  const result = await lookupExternalWorks({ query: "test", category: "anime", tmdbToken: "token", fetcher });
  expect(result.items.map((item) => item.provider)).toEqual(["bangumi", "bangumi", "bangumi", "tmdb"]);
  expect(result.items[0].coverUrl).toBe("https://image.tmdb.org/t/p/w780/wide.jpg");
  expect(result.items[1].coverUrl).toBe("https://image.tmdb.org/t/p/w780/wide.jpg");
  expect(result.items[1].posterUrl).toBe("https://lain.bgm.tv/2.jpg");
  expect(result.items[2].coverUrl).toBe("https://example.com/backup.jpg");
  expect(bodies).toHaveLength(1);
  expect(bodies[0].variables).toEqual({ q0: "其他番剧" });
});

it.each(["movie", "series"] as const)("places TMDB before Bangumi and upgrades matching %s covers", async (category) => {
  const fetcher = (async (input: RequestInfo | URL) => {
    if (String(input).includes("api.bgm.tv")) return Response.json({ list: [
      { id: 1, type: 6, name_cn: "假面骑士 第四部", images: { common: "http://lain.bgm.tv/1.jpg" } },
    ] });
    return Response.json({ results: [category === "movie" ?
      { id: 7, title: "假面骑士", backdrop_path: "/wide.jpg" } :
      { id: 7, name: "假面骑士", backdrop_path: "/wide.jpg" }] });
  }) as typeof fetch;
  const result = await lookupExternalWorks({ query: "rider", category, tmdbToken: "token", fetcher });
  expect(result.items.map((item) => item.provider).sort()).toEqual(["bangumi", "tmdb"]);
  expect(result.items.find((item) => item.provider === "bangumi")?.coverUrl).toBe("https://image.tmdb.org/t/p/w780/wide.jpg");
});

it("returns more than eight results for a specific Bangumi category", async () => {
  const fetcher = (async (input: RequestInfo | URL) => {
    expect(new URL(String(input)).searchParams.get("max_results")).toBe("16");
    return Response.json({ list: Array.from({ length: 12 }, (_, id) => ({ id, type: 2, name: `Season ${id}` })) });
  }) as typeof fetch;
  const result = await lookupExternalWorks({ query: "anime", category: "anime", fetcher });
  expect(result.items).toHaveLength(12);
  expect(result.items.every((item) => item.category === "anime" && item.categoryEditable === false)).toBe(true);
});

it("defaults missing and empty category to all and rejects invalid categories", async () => {
  const test = createTestDb();
  try {
    const calls: string[] = [];
    setWorkLookupFetcherForTest((async (input: RequestInfo | URL) => {
      calls.push(String(input)); return Response.json(String(input).includes("storesearch") ? { items: [] } : { list: [] });
    }) as typeof fetch);
    const env = { db: test.db, sqlite: test.sqlite, DEV_BYPASS_ACCESS: "true" };
    for (const suffix of ["", "&category=", "&category=all"]) {
      const response = await app.request(`/api/admin/works/lookup?q=test${suffix}`, {}, env);
      expect(response.status).toBe(200);
    }
    expect(calls.filter((url) => url.includes("storesearch"))).toHaveLength(3);
    expect((await app.request("/api/admin/works/lookup?q=test&category=bad", {}, env)).status).toBe(400);
  } finally { test.close(); }
});

it("ranks relevant and complete works above unrelated noise", async () => {
  const config = mergeWorkLookupConfig({ providers: { anilist: { enabled: false }, tmdb: { enabled: false } } });
  const fetcher = (async () => Response.json({ list: [
    { id: 1, type: 2, name: "星空 第一季" }, { id: 2, type: 2, name: "无关电影" },
    { id: 3, type: 2, name: "星空 第四季", eps: 12 },
  ] })) as typeof fetch;
  const result = await lookupExternalWorks({ query: "星空", category: "anime", fetcher, config });
  expect(result.items.map((x) => x.externalRef)).toEqual(["bgm:3", "bgm:1", "bgm:2"]);
});

it("enriches TMDB TV episodes and quietly skips failed details", async () => {
  const calls: string[] = [];
  const config = mergeWorkLookupConfig({ providers: { bangumi: { enabled: false } } });
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input); calls.push(url);
    if (url.includes("/search/")) return Response.json({ results: [
      { id: 1, name: "Example" }, { id: 2, name: "Example 2" },
    ] });
    if (url.includes("/tv/1?")) return Response.json({ number_of_episodes: 25 });
    return new Response(null, { status: 500 });
  }) as typeof fetch;
  const result = await lookupExternalWorks({ query: "Example", category: "anime", tmdbToken: "token", fetcher, config });
  expect(result.items.find((x) => x.externalRef === "tmdb:tv:1")?.totalEpisodes).toBe(25);
  expect(result.items.find((x) => x.externalRef === "tmdb:tv:2")?.totalEpisodes).toBeNull();
  expect(result.warnings).toEqual([]); expect(calls.some((url) => url.includes("/tv/2?"))).toBe(true);
});
