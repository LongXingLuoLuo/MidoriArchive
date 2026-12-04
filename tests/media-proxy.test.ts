import { afterEach, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mediaRoutes } from "../src/server/routes/media";
import { isPrivateOrReservedHost, pruneImageCache, resolveMediaImage, setMediaProxyFetcherForTest } from "../src/server/services/mediaProxy";
import { resolveArtworkDisplayUrl } from "../src/shared/mediaProxy";

const dirs: string[] = [];
async function directory() { const dir = await mkdtemp(join(tmpdir(), "midori-media-")); dirs.push(dir); return dir; }
afterEach(async () => { setMediaProxyFetcherForTest(); await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });

it("rewrites only allowed secure artwork and identifies reserved hosts", () => {
  expect(resolveArtworkDisplayUrl(" https://image.tmdb.org/a ")).toBe("/api/media/proxy?url=https%3A%2F%2Fimage.tmdb.org%2Fa");
  expect(resolveArtworkDisplayUrl("https://i0.hdslb.com/a")).toBe("https://i0.hdslb.com/a");
  expect(resolveArtworkDisplayUrl("https://image.tmdb.org.evil.test/a")).toBe("https://image.tmdb.org.evil.test/a");
  for (const host of ["images.igdb.com", "cdn2.steamgriddb.com", "cdn.steamgriddb.com", "t.vndb.org"]) {
    const url = `https://${host}/a.jpg`;
    expect(resolveArtworkDisplayUrl(url)).toBe(`/api/media/proxy?url=${encodeURIComponent(url)}`);
  }
  for (const host of ["127.0.0.1", "10.1.2.3", "100.64.0.1", "172.16.1.1", "192.168.1.1", "169.254.1.1", "[::1]", "[::ffff:127.0.0.1]", "localhost"]) expect(isPrivateOrReservedHost(host)).toBe(true);
});

it("deduplicates cold fetches, caches, and prunes", async () => {
  const cacheDir = await directory(); let calls = 0;
  setMediaProxyFetcherForTest(async () => { calls++; await Bun.sleep(10); return new Response("image", { headers: { "content-type": "image/png; x=y" } }); });
  const results = await Promise.all(Array.from({ length: 8 }, () => resolveMediaImage("https://image.tmdb.org/a", { cacheDir })));
  expect(calls).toBe(1); expect(results[0].contentType).toBe("image/png");
  await resolveMediaImage("https://image.tmdb.org/a", { cacheDir }); expect(calls).toBe(1);
  await pruneImageCache(cacheDir, 1);
  await resolveMediaImage("https://image.tmdb.org/a", { cacheDir }); expect(calls).toBe(2);
});

it("rejects forbidden hosts, redirects, nonimages and oversized streams", async () => {
  const cacheDir = await directory();
  await expect(resolveMediaImage("https://127.0.0.1/", { cacheDir })).rejects.toMatchObject({ status: 403 });
  await expect(resolveMediaImage("http://image.tmdb.org/", { cacheDir })).rejects.toMatchObject({ status: 400 });
  setMediaProxyFetcherForTest(async () => new Response(null, { status: 302, headers: { location: "https://127.0.0.1/" } }));
  await expect(resolveMediaImage("https://image.tmdb.org/a", { cacheDir })).rejects.toMatchObject({ status: 403 });
  setMediaProxyFetcherForTest(async () => new Response("html", { headers: { "content-type": "text/html" } }));
  await expect(resolveMediaImage("https://image.tmdb.org/a", { cacheDir })).rejects.toMatchObject({ status: 502 });
  setMediaProxyFetcherForTest(async () => new Response(new Uint8Array(10 * 1024 * 1024 + 1), { headers: { "content-type": "image/png" } }));
  await expect(resolveMediaImage("https://image.tmdb.org/a", { cacheDir })).rejects.toMatchObject({ status: 413 });
});

it("blocks hotlinks and serves etags", async () => {
  const dir = await directory(); const old = process.env.DATA_DIR; process.env.DATA_DIR = dir;
  try {
    setMediaProxyFetcherForTest(async () => new Response("image", { headers: { "content-type": "image/png" } }));
    const path = "/proxy?url=" + encodeURIComponent("https://image.tmdb.org/a");
    expect((await mediaRoutes.request(path, { headers: { referer: "https://evil.test/" } })).status).toBe(403);
    expect((await mediaRoutes.request(path, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    const response = await mediaRoutes.request(path);
    expect(response.status).toBe(200);
    expect((await mediaRoutes.request(path, { headers: { "if-none-match": response.headers.get("etag")! } })).status).toBe(304);
  } finally { if (old === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = old; }
});
