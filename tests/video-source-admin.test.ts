import { afterEach, expect, it } from "bun:test";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { createSqliteConnection, runMigrations } from "../src/server/db";
import { blocklist, streamVideos, streams, streamWorks, trackedUps, works } from "../src/server/db/schema";
import { siteConfig } from "../src/config/site.config";
import { app } from "../src/server/index";
import { setBilibiliFetcherForTest } from "../src/server/services/bilibili";
import { createTestDb } from "./helpers/testDb";

afterEach(() => setBilibiliFetcherForTest());
const date = "2026-01-02";
const timestamps = { createdAt: date, updatedAt: date };

function fixture() {
  const connection = createTestDb();
  const { db, sqlite } = connection;
  const addStream = (id: string, durationSec: number | null) => db.insert(streams).values({
    id, streamDate: date, title: `直播 ${id}`, durationSec, status: "published", ...timestamps,
  }).run();
  const addVideo = (id: string, video: Partial<typeof streamVideos.$inferInsert> = {}) => db.insert(streamVideos).values({
    id, bvid: `BV${id}`, streamId: "a", title: id, uploaderName: "录播员", uploaderUid: "42", ...timestamps, ...video,
  }).run();
  const request = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(`/api${path}`, {
      method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    }, { db, sqlite, DEV_BYPASS_ACCESS: "true" });
    return { status: response.status, data: await response.json() as any };
  };
  return { ...connection, addStream, addVideo, request };
}

it("adds recording metadata to existing rows through the startup migrator", () => {
  const { db, sqlite, close } = createSqliteConnection(":memory:");
  try {
    const migrations = readMigrationFiles({ migrationsFolder: "drizzle" });
    const index = migrations.findIndex(migration => migration.sql.some(sql => sql.includes("ADD `incomplete_note`")));
    expect(index).toBeGreaterThan(0);
    // Seed the same migration journal and database shape an existing installation has.
    sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC)");
    for (const migration of migrations.slice(0, index)) {
      for (const sql of migration.sql) sqlite.exec(sql);
      sqlite.run("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)", [migration.hash, migration.folderMillis]);
    }
    sqlite.run("INSERT INTO streams (id, stream_date, title, created_at, updated_at) VALUES ('s', ?, 'Existing stream', ?, ?)", [date, date, date]);
    sqlite.run("INSERT INTO stream_videos (id, stream_id, bvid, title, uploader_name, created_at, updated_at) VALUES ('v', 's', 'BVold', 'Existing video', 'UP', ?, ?)", [date, date]);
    runMigrations(db);
    runMigrations(db);
    expect(db.select().from(streamVideos).get()).toMatchObject({
      id: "v", title: "Existing video", sortOrder: null, isIncomplete: 0, incompleteNote: null,
    });
  } finally { close(); }
});

it("applies global and manual order to public and admin reads, rejects cross-stream IDs, and audits resets", async () => {
  const ctx = fixture();
  try {
    ctx.addStream("a", 3600);
    ctx.addStream("b", 3600);
    ctx.db.insert(works).values({ id: "work", slug: "work", category: "game", title: "游戏", ...timestamps }).run();
    ctx.db.insert(streamWorks).values({ streamId: "a", workId: "work", ...timestamps }).run();
    ctx.addVideo("first", { coverUrl: "https://example.com/first.jpg" });
    ctx.addVideo("second", { uploaderUid: "99", coverUrl: "https://example.com/second.jpg" });
    ctx.addVideo("foreign", { streamId: "b", availability: "broken" });
    const { request } = ctx;
    const order = "/admin/streams/a/videos/order";
    const official = { uid: siteConfig.streamerUid, name: siteConfig.streamerName };
    ctx.db.insert(trackedUps).values([
      { uid: "42", name: "录播员", rolesJson: '["archiver"]', sourcePriority: 1, ...timestamps },
      { uid: "99", name: "优先", rolesJson: '["archiver"]', sourcePriority: 2, ...timestamps },
      { ...official, name: "跟踪表昵称", rolesJson: '["archiver"]', ...timestamps },
      { uid: "50", name: "屏蔽", rolesJson: '["archiver"]', ...timestamps },
      { uid: "51", name: "切片", rolesJson: '["clipper"]', ...timestamps },
    ]).run();
    ctx.db.insert(blocklist).values({ targetType: "uid", targetValue: "50", createdAt: date }).run();
    expect((await request("PUT", "/admin/tracked-ups/priority", { uids: ["99"] })).status).toBe(200);
    const priority = [official, { uid: "99", name: "优先" }, { uid: "42", name: "录播员" }];
    const publicDetail = async () => (await request("GET", "/public/streams/a")).data.item;
    const adminDetail = async () => (await request("GET", "/admin/streams/a")).data.item;
    const primaryWorkVideo = async () => (await request("GET", "/public/works/work")).data.item.streams[0].primaryVideo;
    const summary = async () => (await request("GET", "/public/streams")).data.items.find((item: any) => item.id === "a");
    expect(await publicDetail()).toMatchObject({ videoSourcePriority: priority, videos: [{ id: "second", sortOrder: null }, { id: "first" }] });
    expect(await adminDetail()).toMatchObject({ videoSourcePriority: priority, videos: [{ id: "second" }, { id: "first" }] });
    expect((await primaryWorkVideo()).id).toBe("second");
    expect(await summary()).toMatchObject({ firstVideoCoverUrl: "https://example.com/second.jpg", allActiveVideosIncomplete: false });
    expect((await request("GET", "/public/streams")).data.items.find((item: any) => item.id === "b").allActiveVideosIncomplete).toBe(false);
    expect((await request("PUT", order, { groupOrders: [{ videoIds: ["first"], sortOrder: 0 }, { videoIds: ["foreign"], sortOrder: 1 }] })).status).toBe(404);
    expect((await publicDetail()).videos.map((video: any) => video.sortOrder)).toEqual([null, null]);
    expect((await request("PUT", order, { groupOrders: [{ videoIds: ["first", "first"], sortOrder: 0 }] })).status).toBe(400);
    expect((await request("PUT", order, { groupOrders: [{ videoIds: ["first"], sortOrder: 0 }] })).data.updatedCount).toBe(1);
    expect((await publicDetail()).videos[0]).toMatchObject({ id: "first", sortOrder: 0 });
    expect((await primaryWorkVideo()).id).toBe("first");
    expect(await summary()).toMatchObject({ firstVideoCoverUrl: "https://example.com/first.jpg" });
    expect((await request("PUT", order, { reset: true })).data.updatedCount).toBe(1);
    expect((await adminDetail()).videos[0]).toMatchObject({ id: "second", sortOrder: null });
    expect(ctx.sqlite.query("SELECT target_label FROM admin_audit_logs WHERE action = 'stream.video_order'").all())
      .toEqual([{ target_label: "直播 a" }, { target_label: "直播 a" }]);
    ctx.addVideo("official", { uploaderUid: official.uid, uploaderName: official.name });
    expect((await publicDetail()).videos.map((video: any) => video.id)).toEqual(["official", "second", "first"]);
    expect((await adminDetail()).videos[0].id).toBe("official");
    expect((await request("PUT", order, { groupOrders: [{ videoIds: ["first"], sortOrder: 0 }] })).status).toBe(200);
    expect((await adminDetail()).videos[0].id).toBe("first");
    expect(ctx.db.select().from(streams).all()[0]).toMatchObject({ title: "直播 a", status: "published", updatedAt: date });
  } finally { ctx.close(); }
});

it("scans at stream and uploader granularity and applies completeness changes atomically", async () => {
  const ctx = fixture();
  const pages = (durationSec: number) => JSON.stringify([{ page: 1, part: "录播", durationSec }]);
  try {
    ctx.addStream("a", 6000);
    ctx.addStream("long", 44000);
    ctx.addStream("unknown", null);
    ctx.addVideo("part1", { partIndex: 1, pagesJson: pages(1000) });
    ctx.addVideo("part3", { partIndex: 3, pagesJson: pages(800), partLabel: "前半段" });
    ctx.addVideo("backup", { pagesJson: pages(600) });
    ctx.addVideo("broken", { partIndex: 4, availability: "broken", pagesJson: pages(6000) });
    ctx.addVideo("complete", { uploaderUid: "99", pagesJson: pages(6000) });
    ctx.addVideo("long", { streamId: "long", pagesJson: pages(1200) });
    ctx.addVideo("keyword", { streamId: "unknown", title: "仅录" });
    const { request } = ctx;
    const scan = "/admin/videos/incomplete-scan";
    const batch = "/admin/videos/batch-incomplete";
    const firstScan = await request("GET", scan);
    expect(firstScan.data).toMatchObject({ scannedStreams: 3, scannedGroups: 4 });
    expect(firstScan.data.candidates).toMatchObject([
      { streamId: "a", videoIds: ["backup", "broken", "part1", "part3"], totalVideoDurationSec: 2400,
        coverageRatio: 0.4, alreadyMarkedIncomplete: false, reasons: [
          "录播 40分 / 直播 100分 (40%)", "标题或分段标签含“前半段”", "缺 #2", "有 1 段录播已失效",
        ] },
      { streamId: "unknown", totalVideoDurationSec: null, coverageRatio: null },
    ]);
    expect((await request("GET", `${scan}?maxStreamDurationSec=0`)).data.candidates.map((candidate: any) => candidate.streamId))
      .toEqual(["a", "long", "unknown"]);
    expect((await request("GET", `${scan}?minRatio=0.1&minGapSec=7200`)).data.candidates[0].reasons).not.toContain("录播 40分 / 直播 100分 (40%)");
    for (const query of ["minRatio=1", "minGapSec=59", "maxStreamDurationSec=-1", "includeAlreadyMarked=yes"]) {
      expect((await request("GET", `${scan}?${query}`)).status).toBe(400);
    }
    expect((await request("POST", batch, { items: [
      { videoIds: ["part1"], isIncomplete: true }, { videoIds: ["missing"], isIncomplete: true },
    ] })).status).toBe(404);
    expect(ctx.db.select().from(streamVideos).all().every(video => video.isIncomplete === 0)).toBe(true);
    expect((await request("POST", batch, { items: [
      { videoIds: ["backup", "part1", "part3", "broken", "complete"], isIncomplete: true, incompleteNote: " 缺尾 " },
    ] })).data).toEqual({ ok: true, updatedCount: 5 });
    expect((await request("GET", scan)).data.candidates.map((candidate: any) => candidate.streamId)).toEqual(["unknown"]);
    expect((await request("GET", `${scan}?includeAlreadyMarked=true`)).data.candidates[0]).toMatchObject({ streamId: "a", alreadyMarkedIncomplete: true });
    expect((await request("GET", "/public/streams")).data.items.find((item: any) => item.id === "a").allActiveVideosIncomplete).toBe(true);
    expect(ctx.sqlite.query("SELECT target_type, target_label FROM admin_audit_logs WHERE action = 'video.batch_incomplete'").all())
      .toEqual([{ target_type: "video", target_label: "批量更新 5 条录播完整性标记" }]);
    expect((await request("POST", batch, { items: [{ videoIds: ["part1"], isIncomplete: false }] })).data.updatedCount).toBe(1);
    expect(ctx.db.select().from(streamVideos).all().find(video => video.id === "part1")).toMatchObject({ isIncomplete: 0, incompleteNote: null });
  } finally { ctx.close(); }
});

it("accepts recording metadata on create and patch", async () => {
  const ctx = fixture();
  try {
    ctx.addStream("a", 3600);
    setBilibiliFetcherForTest((async () => Response.json({
      code: 0, data: { title: "录播", pubdate: 1, owner: { name: "录播员", mid: 42 }, pages: [] },
    })) as typeof fetch);
    const path = "/admin/streams/a/videos";
    const created = await ctx.request("POST", path, { bvid: "BV1xx411c7mD", sortOrder: 0, isIncomplete: true, incompleteNote: "缺开头" });
    expect(created.status).toBe(201);
    expect(created.data.item).toMatchObject({ sortOrder: 0, isIncomplete: true, incompleteNote: "缺开头" });
    const patched = await ctx.request("PATCH", `${path}/${created.data.item.id}`, { sortOrder: null, isIncomplete: false, incompleteNote: null });
    expect(patched.data.item).toMatchObject({ sortOrder: null, isIncomplete: false, incompleteNote: null });
  } finally { ctx.close(); }
});
