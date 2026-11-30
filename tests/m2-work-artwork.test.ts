import { afterEach, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { setWorkArtworkFetcherForTest } from "../src/worker/services/workArtwork";
import { createTestD1 } from "./helpers/d1Mock";

afterEach(() => setWorkArtworkFetcherForTest());

it("returns independent artwork candidates, supports custom search and preserves metadata on image edits", async () => {
  const db = createTestD1(); const calls: string[] = [];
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
    const env = { DB: db.d1, DEV_BYPASS_ACCESS: "true", TMDB_API_TOKEN: "token" };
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
  } finally { db.sqlite.close(); }
});

it("probes Steam artwork and tolerates failing individual providers", async () => {
  const db = createTestD1();
  try {
    setWorkArtworkFetcherForTest((async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "HEAD") return new Response(null, { status: String(input).includes("header.jpg") ? 404 : 200 });
      if (String(input).includes("themoviedb")) throw new Error("offline");
      throw new Error("unexpected");
    }) as typeof fetch);
    const env = { DB: db.d1, DEV_BYPASS_ACCESS: "true", TMDB_API_TOKEN: "token" };
    const created = await app.request("/api/admin/works", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Game", category: "game", externalRef: "steam:123" }) }, env);
    const id = ((await created.json()) as any).item.id;
    const response = await app.request(`/api/admin/works/${id}/artwork`, {}, env);
    const result = await response.json() as any;
    expect(response.status).toBe(200); expect(result.item.warnings).toHaveLength(1);
    expect(result.item.landscapes).toHaveLength(2); expect(result.item.portraits).toHaveLength(2);
    expect(result.item.portraits[0]).toMatchObject({ width: 1200, height: 1800, provider: "steam" });
  } finally { db.sqlite.close(); }
});
