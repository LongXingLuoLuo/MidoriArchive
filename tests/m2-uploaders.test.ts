import { afterEach, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { setBilibiliFetcherForTest } from "../src/worker/services/bilibili";
import { createTestD1 } from "./helpers/d1Mock";
import { normalizeBilibiliUid } from "../src/shared/bilibili";

const databases: ReturnType<typeof createTestD1>[] = [];
afterEach(() => { setBilibiliFetcherForTest(); for (const db of databases.splice(0)) db.sqlite.close(); });
function setup() {
  const test = createTestD1(); databases.push(test);
  const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true" };
  const request = async (method: string, path: string, data?: unknown, expected = 200) => {
    const response = await app.request(`/api/admin${path}`, { method, ...(data === undefined ? {} : {
      headers: { "content-type": "application/json" }, body: JSON.stringify(data),
    }) }, env);
    const result = await response.json() as Record<string, any>;
    expect(response.status, JSON.stringify(result)).toBe(expected); return result;
  };
  return { request };
}
it("manages uploaders and source relationships", async () => {
  const { request } = setup();
  const a = (await request("POST", "/uploaders", { name: "Alpha", uid: "123", defaultSourceType: "archive_group" }, 201)).item;
  const b = (await request("POST", "/uploaders", { name: "Beta", uid: "456", defaultSourceType: "official" }, 201)).item;
  const c = (await request("POST", "/uploaders", { name: "Retired", uid: "789", status: "retired", defaultSourceType: "official" }, 201)).item;
  await request("POST", "/uploaders", { name: "Bad", uid: "abc" }, 400);
  await request("POST", "/uploaders", { name: "Duplicate", uid: "123" }, 409);
  await request("PATCH", `/uploaders/${b.id}`, { uid: "123" }, 409);
  expect((await request("GET", "/uploaders")).items.map((x: any) => x.id)).toEqual([b.id, a.id, c.id]);
  for (const q of ["alpha", "123"]) expect((await request("GET", `/uploaders?q=${q}`)).items[0].id).toBe(a.id);
  expect((await request("GET", "/uploaders?status=retired")).items).toHaveLength(1);
  expect((await request("GET", `/uploaders/${a.id}`)).item.uid).toBe("123");
  expect((await request("PATCH", `/uploaders/${a.id}`, { isTracked: false })).item.isTracked).toBe(false);
  await request("PATCH", `/uploaders/${a.id}`, { notes: "no longer supported" }, 400);
  const stream = (await request("POST", "/streams", { title: "Stream", streamDate: "2026-01-01" }, 201)).item;
  const sourceData = { bvid: "BV1234567890", title: "Video", uploaderName: "Snapshot", uploaderUid: "123", sourceType: "official" };
  await request("POST", `/streams/${stream.id}/sources`, { ...sourceData, uploaderId: "missing" }, 400);
  const source = (await request("POST", `/streams/${stream.id}/sources`, { ...sourceData, uploaderId: a.id }, 201)).item;
  await request("PATCH", `/sources/${source.id}`, { uploaderId: "missing" }, 400);
  await request("DELETE", `/uploaders/${a.id}`);
  expect((await request("GET", `/streams/${stream.id}`)).item.sources[0]).toMatchObject({ uploaderId: null, uploaderName: "Snapshot", uploaderUid: "123" });
  await request("GET", `/uploaders/${a.id}`, undefined, 404);
});
it("looks up metadata, matches only by uid, and maps errors", async () => {
  const { request } = setup();
  const uploader = (await request("POST", "/uploaders", { name: "Uploader", uid: "42", defaultSourceType: "official" }, 201)).item;
  const mock = (body: unknown, status = 200) => setBilibiliFetcherForTest((async () => new Response(JSON.stringify(body), { status })) as typeof fetch);
  const video = (name: string, mid?: number) => ({ code: 0, data: { bvid: "BV1234567890", title: "Title", owner: { name, mid }, pubdate: 1, pages: [{ page: 1, part: "Part", duration: 2.6 }] } });
  mock(video("Uploader", 42));
  const item = (await request("GET", "/bilibili/video?bvid=BV1234567890")).item;
  expect(item).toMatchObject({ matchedUploader: { id: uploader.id }, suggestedSourceType: "official", pubDate: "1970-01-01T00:00:01.000Z", pages: [{ page: 1, part: "Part", durationSec: 3 }] });
  expect(item).not.toHaveProperty("matchedBy"); expect(item).not.toHaveProperty("suggestedPriority");
  mock(video("Uploader"));
  expect((await request("GET", "/bilibili/video?bvid=BV1234567890")).item).toMatchObject({ matchedUploader: null, suggestedSourceType: "wild_backup" });
  for (const [body, status, expected] of [[{ code: -352 }, 200, 502], [{}, 412, 502], [{ code: -404 }, 200, 404]] as const) {
    mock(body, status);
    expect((await request("GET", "/bilibili/video?bvid=BV1234567890", undefined, expected)).error).toContain("B 站");
  }
  await request("GET", "/bilibili/video?bvid=bad", undefined, 400);
});

it("normalizes numeric UIDs and space links", () => {
  for (const [input, result] of [
    [" 123 ", "123"], ["space.bilibili.com/123", "123"], ["https://space.bilibili.com/123/video?x=1", "123"],
    ["SPACE.BILIBILI.COM/456/?foo=bar", "456"], ["space.bilibili.com/7#top", "7"],
    ["", null], ["abc", null], ["123456789012345678901", null], ["space.bilibili.com/123x", null],
  ]) expect(normalizeBilibiliUid(input!)).toBe(result);
});

it("fetches uploader names on creation and normalizes UID updates", async () => {
  const { request } = setup(); const calls: string[] = [];
  setBilibiliFetcherForTest((async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(String(input)); expect(new Headers(init?.headers).get("referer")).toMatch(/^https:\/\/space\.bilibili\.com\//);
    return Response.json({ code: 0, data: { card: { name: "  昵称  " } } });
  }) as typeof fetch);
  for (const uid of ["123", "https://space.bilibili.com/456/video?x=1"]) {
    const item = (await request("POST", "/uploaders", { uid }, 201)).item;
    expect(item).toMatchObject({ uid: uid === "123" ? "123" : "456", name: "昵称" });
  }
  expect(calls).toEqual(["https://api.bilibili.com/x/web-interface/card?mid=123", "https://api.bilibili.com/x/web-interface/card?mid=456"]);
  const item = (await request("POST", "/uploaders", { uid: "111", name: "manual" }, 201)).item;
  expect((await request("PATCH", `/uploaders/${item.id}`, { uid: "space.bilibili.com/789/" })).item.uid).toBe("789");
  await request("PATCH", `/uploaders/${item.id}`, { uid: "" }, 400);
  await request("PATCH", `/uploaders/${item.id}`, { uid: "invalid" }, 400);
  setBilibiliFetcherForTest((async () => Response.json({ code: -352 })) as typeof fetch);
  expect((await request("POST", "/uploaders", { uid: "999" }, 502)).error).toContain("风控");
  expect((await request("GET", "/uploaders?q=999")).items).toHaveLength(0);
  await request("POST", "/uploaders", { uid: "", name: " " }, 400);
  await request("POST", "/uploaders", { name: "manual" }, 400);
  expect((await request("POST", "/uploaders", { uid: "999", name: "手动填写" }, 201)).item.name).toBe("手动填写");
});

it("updates a UID-matched uploader name", async () => {
  const { request } = setup();
  const old = (await request("POST", "/uploaders", { name: "Old Name", uid: "42" }, 201)).item;
  setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: {
    title: "video", owner: { name: " New Name ", mid: 42 }, pages: [],
  } })) as typeof fetch);
  for (let i = 0; i < 2; i++) {
    const item = (await request("GET", "/bilibili/video?bvid=BV1234567890")).item;
    expect(item.matchedUploader).toMatchObject({ id: old.id, name: "New Name" });
    expect(item.matchedUploader).not.toHaveProperty("aliases");
  }
  expect((await request("GET", `/uploaders/${old.id}`)).item.name).toBe("New Name");
});

it("caches and synchronizes avatars and exposes them on video sources", async () => {
  const { request } = setup();
  let name = "First"; let face = "http://example.com/a.jpg";
  setBilibiliFetcherForTest((async (input: RequestInfo | URL) => String(input).includes("/card?")
    ? Response.json({ code: 0, data: { card: { name, face } } })
    : Response.json({ code: 0, data: { title: "Video", owner: { name, mid: 22, face }, pages: [] } })) as typeof fetch);
  const uploader = (await request("POST", "/uploaders", { uid: "22" }, 201)).item;
  expect(uploader.avatarUrl).toBe("https://example.com/a.jpg");
  name = "Synced"; face = "http://example.com/b.jpg";
  expect((await request("POST", `/uploaders/${uploader.id}/sync`)).item).toMatchObject({ name, avatarUrl: "https://example.com/b.jpg" });
  name = "From Video"; face = "http://example.com/c.jpg";
  expect((await request("GET", "/bilibili/video?bvid=BV1234567890")).item).toMatchObject({ uploaderAvatarUrl: "https://example.com/c.jpg", matchedUploader: { name, avatarUrl: "https://example.com/c.jpg" } });
  const stream = (await request("POST", "/streams", { title: "S", streamDate: "2026-01-01" }, 201)).item;
  await request("POST", `/streams/${stream.id}/sources`, { bvid: "BV1234567890", title: "V", uploaderName: "Snapshot", sourceType: "official", uploaderId: uploader.id }, 201);
  expect((await request("GET", `/streams/${stream.id}`)).item.sources[0].uploaderAvatarUrl).toBe("https://example.com/c.jpg");
});

it("extracts video covers and synchronizes source metadata, pages and linked uploader", async () => {
  const { request } = setup();
  setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: {
    title: "Updated title", pic: "http://example.com/cover.jpg",
    owner: { name: "Refreshed", mid: 42, face: "http://example.com/avatar.jpg" },
    pages: [{ page: 1, part: "Part one", duration: 11.6 }, { page: 2, part: "Part two", duration: 30 }],
  } })) as typeof fetch);
  expect((await request("GET", "/bilibili/video?bvid=BV1234567890")).item.coverUrl).toBe("https://example.com/cover.jpg");
  const uploader = (await request("POST", "/uploaders", { uid: "42", name: "Original" }, 201)).item;
  const stream = (await request("POST", "/streams", { title: "S", streamDate: "2026-01-01" }, 201)).item;
  const source = (await request("POST", `/streams/${stream.id}/sources`, { bvid: "BV1234567890", title: "Old", uploaderName: "Old",
    uploaderId: uploader.id, sourceType: "official", coverUrl: "http://example.com/old.jpg" }, 201)).item;
  expect(source.coverUrl).toBe("http://example.com/old.jpg");
  expect((await request("PATCH", `/sources/${source.id}`, { coverUrl: "https://example.com/edit.jpg" })).item.coverUrl).toBe("https://example.com/edit.jpg");
  await request("PATCH", `/sources/${source.id}`, { coverUrl: "javascript:alert(1)" }, 400);
  const synced = (await request("POST", `/sources/${source.id}/sync`)).item;
  expect(synced).toMatchObject({ title: "Updated title", coverUrl: "https://example.com/cover.jpg", uploaderName: "Refreshed", uploaderUid: "42",
    uploaderAvatarUrl: "https://example.com/avatar.jpg", lastCheckedAt: expect.any(String), pages: [
      { page: 1, part: "Part one", durationSec: 12 }, { page: 2, part: "Part two", durationSec: 30 },
    ] });
  expect((await request("GET", `/uploaders/${uploader.id}`)).item).toMatchObject({ name: "Refreshed", avatarUrl: "https://example.com/avatar.jpg" });
  await request("POST", `/streams/${stream.id}/sources`, { bvid: "BV1234567891", title: "Backup", uploaderName: "U", sourceType: "clip", coverUrl: "https://example.com/backup.jpg" }, 201);
  expect((await request("GET", "/streams")).items[0].coverUrl).toBe("https://example.com/cover.jpg");
  await request("POST", "/sources/not-found/sync", undefined, 404);
  expect((await request("PATCH", `/sources/${source.id}`, { coverUrl: "" })).item.coverUrl).toBeNull();
  expect((await request("GET", "/streams")).items[0].coverUrl).toBe("https://example.com/backup.jpg");
});

it("synchronizes an unlinked source's matching uploader without changing the source link", async () => {
  const { request } = setup();
  const uploader = (await request("POST", "/uploaders", { uid: "7", name: "Old" }, 201)).item;
  const stream = (await request("POST", "/streams", { title: "S", streamDate: "2026-01-01" }, 201)).item;
  const source = (await request("POST", `/streams/${stream.id}/sources`, { bvid: "BV1234567890", title: "Old", uploaderName: "Old", sourceType: "official" }, 201)).item;
  setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "V", pic: "javascript:bad", owner: { name: "Updated", mid: 7 }, pages: [] } })) as typeof fetch);
  expect((await request("POST", `/sources/${source.id}/sync`)).item).toMatchObject({ uploaderId: null, coverUrl: null, uploaderAvatarUrl: null });
  expect((await request("GET", `/uploaders/${uploader.id}`)).item.name).toBe("Updated");
});
