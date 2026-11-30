import { afterEach, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { setWorkLookupFetcherForTest } from "../src/worker/services/workLookup";
import { lookupExternalWorks } from "../src/worker/services/workLookup";
import { createTestD1 } from "./helpers/d1Mock";

afterEach(() => setWorkLookupFetcherForTest());
it("aggregates providers, handles fallback, and marks existing references", async () => {
  const test = createTestD1();
  try {
    const calls: string[] = [];
    setWorkLookupFetcherForTest((async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); calls.push(url);
      if (url.includes("storesearch")) return Response.json({ items: [{ id: 1, name: "One" }, { id: 2, name: "Two" }] });
      if (init?.method === "HEAD") return new Response(null, { status: url.includes("/1/") ? 200 : 404 });
      if (url.includes("api.bgm.tv")) return Response.json({ list: [{ id: 42, name_cn: "作品", name: "Original", images: { common: "http://lain.bgm.tv/a.jpg" } }] });
      if (url.includes("themoviedb")) return Response.json({ results: [{ id: 7, title: "Movie", original_title: "Original", poster_path: "/p.jpg" }] });
      throw new Error("unexpected");
    }) as typeof fetch);
    const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true", TMDB_API_TOKEN: "token" };
    const create = await app.request("/api/admin/works", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Saved", category: "game", externalRef: "bgm:42" }) }, env);
    const saved = await create.json() as any;
    const lookup = async (path: string, bindings = env) => (await app.request(`/api/admin/works/lookup?${path}`, {}, bindings)).json() as Promise<any>;
    const game = await lookup("q=test&category=game");
    expect(game.items.map((x: any) => x.provider)).toEqual(["steam", "steam", "bangumi"]);
    expect(game.items[0].coverUrl).toContain("library_600x900.jpg");
    expect(game.items[1].coverUrl).toContain("header.jpg");
    expect(game.items[2]).toMatchObject({ existingWorkId: saved.item.id, coverUrl: "https://lain.bgm.tv/a.jpg" });
    const movie = await lookup("q=test&category=movie");
    expect(movie.items[0].externalRef).toBe("tmdb:movie:7");
    const without = await lookup("q=test&category=movie", { ...env, TMDB_API_TOKEN: "" });
    expect(without.tmdbConfigured).toBe(false); expect(without.items[0].provider).toBe("bangumi");
    setWorkLookupFetcherForTest((async (input: RequestInfo | URL) => {
      if (String(input).includes("storesearch")) throw new Error("offline");
      return Response.json({ list: [] });
    }) as typeof fetch);
    const partial = await lookup("q=test&category=game");
    expect(partial.ok).toBe(true); expect(partial.warnings).toHaveLength(1);
    expect(calls.some((x) => x.includes("type=4"))).toBe(true);
  } finally { test.sqlite.close(); }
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
      { id: 3, media_type: "tv", name: "TV", first_air_date: "2025-02-28" },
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
  expect(result.items.map((item) => [item.externalRef, item.category, item.categoryEditable])).toEqual([
    ["bgm:2", "anime", false], ["steam:9", "game", false], ["bgm:6", "drama", true],
    ["bgm:4", "game", false], ["tmdb:movie:2", "movie", false], ["tmdb:tv:3", "drama", true],
  ]);
  expect(result.items[0].releaseDate).toBeNull();
  expect(result.items[4].releaseDate).toBeNull();
  expect(result.items[5].releaseDate).toBe("2025-02-28");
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
  const test = createTestD1();
  try {
    const calls: string[] = [];
    setWorkLookupFetcherForTest((async (input: RequestInfo | URL) => {
      calls.push(String(input)); return Response.json(String(input).includes("storesearch") ? { items: [] } : { list: [] });
    }) as typeof fetch);
    const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true" };
    for (const suffix of ["", "&category=", "&category=all"]) {
      const response = await app.request(`/api/admin/works/lookup?q=test${suffix}`, {}, env);
      expect(response.status).toBe(200);
    }
    expect(calls.filter((url) => url.includes("storesearch"))).toHaveLength(3);
    expect((await app.request("/api/admin/works/lookup?q=test&category=bad", {}, env)).status).toBe(400);
  } finally { test.sqlite.close(); }
});
