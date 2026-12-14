import { afterEach, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { app } from "../src/server/index";
import { DEFAULT_ABOUT_PAGE_CONFIG } from "../src/config/site.config";
import { formatMentionToken, parseAboutRichText, sanitizeAboutLinkHref } from "../src/shared/aboutRichText";
import { setBilibiliFetcherForTest } from "../src/server/services/bilibili";
import { createTestDb } from "./helpers/testDb";
import { adminUsers, blocklist, clips, contributors, streams, streamVideos, trackedUps, works } from "../src/server/db/schema";
import { createSessionCookieHeader } from "../src/server/middleware/auth";

afterEach(() => setBilibiliFetcherForTest());

it("parses safe rich text and leaves unsafe links inert", () => {
  const blocks = parseAboutRichText("**粗体**\n[链接](https://example.com)\n[坏](javascript:alert)\n@[昵称](uid:123)\n@小明，BV1234567890\n\n第二段", [{ name: "小", uid: "2" }, { name: "小明", uid: "123" }]);
  expect(blocks).toHaveLength(2);
  expect(blocks[0].lines[0][0]).toEqual({ type: "strong", text: "粗体" });
  expect(blocks[0].lines[1][0]).toMatchObject({ type: "link", external: true });
  expect(blocks[0].lines[2][0].type).toBe("text");
  expect(blocks[0].lines[3][0]).toMatchObject({ type: "mention", uid: "123" });
  expect(blocks[0].lines[4].map(x => x.type)).toEqual(["mention", "text", "bvid"]);
  expect(sanitizeAboutLinkHref("//evil.example")).toBeNull();
  expect(sanitizeAboutLinkHref("/works/example")).toEqual({ href: "/works/example", external: false });
  expect(formatMentionToken("a[b]", "123")).toBe("@[ab](uid:123)");
});

it("persists and resets about settings and serves validated assets", async () => {
  const testDb = createTestDb();
  const dir = await mkdtemp(join(tmpdir(), "midori-about-"));
  const env = { db: testDb.db, sqlite: testDb.sqlite, DEV_BYPASS_ACCESS: "true", DATA_DIR: dir };
  try {
    const request = (path: string, init?: RequestInit) => app.request(path, init, env);
    const config = { ...DEFAULT_ABOUT_PAGE_CONFIG, pageTitle: "测试" };
    const saved = await request("/api/admin/settings/about-page", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(config) });
    expect(saved.status).toBe(200);
    const about = await (await request("/api/public/about")).json() as any;
    expect(about.config.pageTitle).toBe("测试");
    expect(about.stats.publishedStreamCount).toBe(0);
    const form = new FormData();
    form.set("file", new File([new Uint8Array([137,80,78,71,13,10,26,10])], "test.png", { type: "image/png" }));
    const upload = await request("/api/admin/settings/about-assets", { method: "POST", body: form });
    expect(upload.status).toBe(200);
    const url = ((await upload.json()) as any).url;
    const image = await request(url);
    expect(image.status).toBe(200);
    expect(image.headers.get("x-content-type-options")).toBe("nosniff");
    const fake = new FormData(); fake.set("file", new File(["not a png"], "fake.png", { type: "image/png" }));
    expect((await request("/api/admin/settings/about-assets", { method: "POST", body: fake })).status).toBe(400);
    const svg = new FormData(); svg.set("file", new File(["<svg/>"], "fake.svg", { type: "image/svg+xml" }));
    expect((await request("/api/admin/settings/about-assets", { method: "POST", body: svg })).status).toBe(400);
    expect((await request("/api/media/assets/%2e%2e%2fsecret")).status).toBeOneOf([400, 404]);
    expect((await request("/api/admin/settings/about-page", { method: "DELETE" })).status).toBe(200);
    expect(((await (await request("/api/admin/settings/about-page")).json()) as any).customized).toBe(false);
  } finally { testDb.close(); await rm(dir, { recursive: true, force: true }); }
});

it("validates and looks up Bilibili users", async () => {
  const testDb = createTestDb();
  const env = { db: testDb.db, sqlite: testDb.sqlite, DEV_BYPASS_ACCESS: "true" };
  try {
    setBilibiliFetcherForTest(async () => Response.json({ code: 0, data: { card: { name: "昵称", face: "https://example.com/a.png" } } }));
    const response = await app.request("/api/admin/bilibili/user?input=space.bilibili.com%2F123", {}, env);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ item: { uid: "123", name: "昵称" }, blocked: false });
    expect((await app.request("/api/admin/bilibili/user?input=bad", {}, env)).status).toBe(400);
  } finally { testDb.close(); }
});

it("limits the entire streamed multipart body independently of Content-Length", async () => {
  const testDb = createTestDb();
  const env = { db: testDb.db, sqlite: testDb.sqlite, DEV_BYPASS_ACCESS: "true" };
  try {
    for (const declared of [undefined, "10"]) {
      let cancelled = false;
      let sent = 0;
      const prefix = new TextEncoder().encode('--boundary\r\nContent-Disposition: form-data; name="other"\r\n\r\n');
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent++ === 0) controller.enqueue(prefix);
          else if (sent <= 9) controller.enqueue(new Uint8Array(1024 * 1024));
          else controller.close();
        },
        cancel() { cancelled = true; },
      });
      const headers: Record<string, string> = { "content-type": "multipart/form-data; boundary=boundary" };
      if (declared) headers["content-length"] = declared;
      const request = new Request("http://localhost/api/admin/settings/about-assets", { method: "POST", headers, body: stream });
      const response = await app.request(request, undefined, env);
      expect(response.status).toBe(413);
      expect(cancelled).toBe(true);
    }
    const response = await app.request("/api/admin/settings/about-assets", {
      method: "POST", headers: { "content-type": "multipart/form-data; boundary=x", "content-length": String(6 * 1024 * 1024 + 1) }, body: "x",
    }, env);
    expect(response.status).toBe(413);
    const form = new FormData();
    const bytes = new Uint8Array(5 * 1024 * 1024 + 1);
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
    form.set("file", new File([bytes], "large.png", { type: "image/png" }));
    expect((await app.request("/api/admin/settings/about-assets", { method: "POST", body: form }, env)).status).toBe(413);
  } finally { testDb.close(); }
});

it("rejects editor access to owner-only about settings and uploads", async () => {
  const testDb = createTestDb();
  const env = { db: testDb.db, sqlite: testDb.sqlite, ADMIN_OWNER_UIDS: "1", SESSION_SECRET: "0123456789abcdef0123456789abcdef" };
  try {
    const now = new Date().toISOString();
    testDb.db.insert(adminUsers).values({ uid: "2", name: "editor", role: "editor", isActive: 1, createdAt: now, updatedAt: now }).run();
    const cookie = createSessionCookieHeader({ uid: "2", authMode: "bilibili-qr" }, env).split(";")[0];
    for (const [method, path] of [["GET", "about-page"], ["PUT", "about-page"], ["DELETE", "about-page"], ["POST", "about-assets"]]) {
      const response = await app.request(`/api/admin/settings/${path}`, { method, headers: { Cookie: cookie } }, env);
      expect(response.status).toBe(403);
    }
  } finally { testDb.close(); }
});

it("computes published, active and blocklist-filtered public totals", async () => {
  const testDb = createTestDb();
  const env = { db: testDb.db, sqlite: testDb.sqlite };
  const stamp = { createdAt: "2026-01-01", updatedAt: "2026-01-01" };
  try {
    testDb.db.insert(works).values([
      { id: "w", slug: "w", category: "anime", title: "w", status: "completed", ...stamp },
      { id: "g", slug: "g", category: "game", title: "g", ...stamp },
    ]).run();
    testDb.db.insert(streams).values([
      { id: "p", title: "p", streamDate: "2026-01-02", status: "published", ...stamp },
      { id: "d", title: "d", streamDate: "2025-01-01", status: "draft", ...stamp },
    ]).run();
    testDb.db.insert(streamVideos).values([
      { id: "v1", streamId: "p", bvid: "BV0000000001", title: "v", uploaderName: "v", ...stamp },
      { id: "v2", streamId: "p", bvid: "BV0000000002", title: "v", uploaderName: "v", uploaderUid: "99", ...stamp },
      { id: "v3", streamId: "d", bvid: "BV0000000003", title: "v", uploaderName: "v", ...stamp },
    ]).run();
    testDb.db.insert(clips).values([
      { id: "c1", bvid: "BV0000000004", title: "c", uploaderName: "c", ...stamp },
      { id: "c2", bvid: "BV0000000005", title: "c", uploaderName: "c", streamId: "d", ...stamp },
      { id: "c3", bvid: "BV0000000006", title: "c", uploaderName: "c", ...stamp },
    ]).run();
    testDb.db.insert(blocklist).values([{ targetType: "uid", targetValue: "99", createdAt: stamp.createdAt }, { targetType: "bvid", targetValue: "BV0000000006", createdAt: stamp.createdAt }]).run();
    testDb.db.insert(trackedUps).values([{ uid: "99", name: "hidden", rolesJson: JSON.stringify(["archiver"]), ...stamp }, { uid: "88", name: "visible", rolesJson: JSON.stringify(["archiver", "clipper"]), ...stamp }]).run();
    testDb.db.insert(contributors).values([{ id: "a", uid: "99", name: "hidden", ...stamp }, { id: "b", uid: "88", name: "visible", ...stamp }]).run();
    const data = await (await app.request("/api/public/about", {}, env)).json() as any;
    expect(data.stats).toEqual({ watchWorkCount: 1, gameWorkCount: 1, completedWorkCount: 1, publishedStreamCount: 1,
      activeVideoCount: 1, activeClipCount: 1, earliestStreamDate: "2026-01-02", latestStreamDate: "2026-01-02" });
    expect(data.trackedUps).toMatchObject([{ uid: "88", roles: ["archiver", "clipper"] }]);
    expect(data.trackedUps[0]).not.toHaveProperty("role");
    expect(data.contributors.map((x: any) => x.uid)).toEqual(["88"]);
  } finally { testDb.close(); }
});
