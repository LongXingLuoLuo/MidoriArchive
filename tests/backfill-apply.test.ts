import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createSqliteConnection, runMigrations } from "../src/server/db";
import { applyBackfillLocal } from "../scripts/backfill/apply";
import type { BackfillManifest, BackfillVideoSpec } from "../scripts/backfill/types";

const paths: string[] = [];
afterEach(async () => { for (const p of paths.splice(0)) {
  try { await rm(p, { recursive: true, force: true }); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== "EBUSY") throw e; }
} });
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "backfill-test-")); paths.push(dir);
  const dbPath = join(dir, "db.sqlite"), cache = join(dir, "cache"); await mkdir(cache);
  const video: BackfillVideoSpec = { bvid: "BV1bJZ4BqEEw", title: "录像", partIndex: 1, availability: "broken", uploaderUid: "123", uploaderName: "UP", coverUrl: null, pages: [], works: [
    { title: "动画", category: "anime", anchor: { level: 0 }, episodeEnd: 3 },
    { title: "游戏", category: "game", anchor: { level: 0 }, episodeEnd: 9 },
  ] };
  const startDate = 1700000000000;
  const stream = (id: string, videos: BackfillVideoSpec[]) => ({ id, title: id, startDate, stopDate: startDate + 3600000, quickTags: ["tag"], videos });
  const manifest: BackfillManifest = { works: [
    { title: "动画", category: "anime", status: "in_progress", aliases: [] },
    { title: "游戏", category: "game", status: "in_progress", aliases: [] },
  ], streams: [stream("good", [video]), stream("empty", []), stream("missing", [video]), stream("invalid", [video])],
    anomalies: [{ type: "missing_bvid", raw: "", streamId: "missing" }, { type: "invalid_bvid", raw: "", streamId: "invalid" }, { type: "broken_bvid", raw: video.bvid, streamId: "good" }],
    trackedUps: [{ uid: "123", name: "UP" }], contributors: [{ uid: "456", name: "作者" }] };
  await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
  await writeFile(join(cache, "ukamnads-channel.json"), JSON.stringify({ lives: [{ liveId: "good", startDate, stopDate: startDate + 3600000, title: "直播" }] }));
  return { dir, dbPath };
}
describe("backfill local apply", () => {
  test("dry-run does not create or mutate database", async () => {
    const { dir, dbPath } = await fixture();
    const result = await applyBackfillLocal({ dir, dbPath, withCredits: true, publishMatched: true });
    expect(result).toMatchObject({ dryRun: true, worksCreated: 2, streamsCreated: 4, videosInserted: 3, streamsPublished: 1, trackedUpsInserted: 1, contributorsInserted: 1 });
    expect(await Bun.file(dbPath).exists()).toBe(false);
    const c = createSqliteConnection(dbPath); runMigrations(c.db); c.close();
    const before = await readFile(dbPath);
    await applyBackfillLocal({ dir, dbPath });
    expect(await readFile(dbPath)).toEqual(before);
  });
  test("dry-run handles an uninitialized database", async () => {
    const { dir, dbPath } = await fixture();
    const c = createSqliteConnection(dbPath); c.sqlite.exec("CREATE TABLE placeholder (id INTEGER)"); c.close();
    const before = await readFile(dbPath);
    const result = await applyBackfillLocal({ dir, dbPath });
    expect(result).toMatchObject({ worksCreated: 2, streamsCreated: 4 });
    expect(await readFile(dbPath)).toEqual(before);
  });
  test("applies, publishes only eligible streams and is idempotent", async () => {
    const { dir, dbPath } = await fixture();
    const first = await applyBackfillLocal({ dir, dbPath, apply: true, withCredits: true, publishMatched: true });
    expect(first).toMatchObject({ worksCreated: 2, streamsCreated: 4, streamsPublished: 1, videosInserted: 3, videosMarkedBroken: 1, liveSessions: 1, trackedUpsInserted: 1, contributorsInserted: 1 });
    const second = await applyBackfillLocal({ dir, dbPath, apply: true, withCredits: true, publishMatched: true });
    expect(second).toMatchObject({ worksCreated: 0, streamsCreated: 0, videosInserted: 0, trackedUpsInserted: 0, contributorsInserted: 0 });
    const c = createSqliteConnection(dbPath);
    try {
      const get = (sql: string) => c.sqlite.query(sql).all() as Record<string, unknown>[];
      expect(get("select title,current_episode,total_episodes from works order by title")).toEqual(expect.arrayContaining([
        { title: "动画", current_episode: 3, total_episodes: null }, { title: "游戏", current_episode: null, total_episodes: null },
      ]));
      expect(get("select external_live_id,status from streams")).toEqual(expect.arrayContaining([
        { external_live_id: "good", status: "published" }, { external_live_id: "empty", status: "draft" }, { external_live_id: "missing", status: "draft" }, { external_live_id: "invalid", status: "draft" },
      ]));
      expect(get("select availability from stream_videos").every(x => x.availability === "broken")).toBe(true);
      expect(get("select * from stream_works")).toHaveLength(6);
      expect(get("select uid, roles_json from tracked_ups")).toEqual([
        { uid: "123", roles_json: JSON.stringify(["archiver"]) },
      ]);
    } finally { c.close(); }
  });
  test("preserves manually published stream and links", async () => {
    const { dir, dbPath } = await fixture();
    await applyBackfillLocal({ dir, dbPath, apply: true });
    const c = createSqliteConnection(dbPath);
    c.sqlite.run("update streams set status='published', title='manual', quick_tags_json='[\"manual\"]' where external_live_id='good'");
    const before = c.sqlite.query("select * from stream_works where stream_id=(select id from streams where external_live_id='good')").all(); c.close();
    await applyBackfillLocal({ dir, dbPath, apply: true });
    const after = createSqliteConnection(dbPath);
    try {
      expect(after.sqlite.query("select title,quick_tags_json from streams where external_live_id='good'").get()).toEqual({ title: "manual", quick_tags_json: '["manual"]' });
      expect(after.sqlite.query("select * from stream_works where stream_id=(select id from streams where external_live_id='good')").all()).toEqual(before);
    } finally { after.close(); }
  });
});
