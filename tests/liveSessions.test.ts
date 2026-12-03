import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { app } from "../src/server/index";
import { startLivePollScheduler } from "../src/server/services/livePollScheduler";
import { queryAdminLiveSessions, reconcileRoomSnapshot, setBilibiliLiveFetcherForTest, upsertLiveSessions } from "../src/server/services/liveSessions";
import { createTestDb } from "./helpers/testDb";

afterEach(() => setBilibiliLiveFetcherForTest());
const snapshot = { liveStatus: 1, streamerUid: "2132180406", roomId: "25034104", title: "原题", area: "游戏", parentArea: null, coverUrl: null, liveTimeMs: 1000000 };
it("filters inclusive date ranges before limiting, including single-sided and keyword queries", async () => {
  const test = createTestDb();
  try {
    const db = test.db;
    const make = (date: string, title = "普通") => {
      const startMs = Date.parse(`${date}T04:00:00Z`);
      return { liveId: date, title, startMs, stopMs: startMs + 600000 };
    };
    const newer = Array.from({ length: 55 }, (_, i) => {
      const date = new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10);
      return make(date);
    });
    await upsertLiveSessions(db, [make("2020-01-01"), make("2020-01-02", "关键词"), make("2020-01-03"), make("2020-01-04", "关键词"), ...newer]);
    const ids = async (params: Parameters<typeof queryAdminLiveSessions>[1]) => (await queryAdminLiveSessions(db, params)).map(r => r.liveId);
    expect(await ids({ dateFrom: "2020-01-02", dateTo: "2020-01-03" })).toEqual(["2020-01-03", "2020-01-02"]);
    expect(await ids({ dateFrom: "2020-01-02", dateTo: "2020-01-02" })).toEqual(["2020-01-02"]);
    expect(await ids({ dateFrom: "2025-02-23" })).toEqual(["2025-02-24", "2025-02-23"]);
    expect(await ids({ dateTo: "2020-01-02" })).toEqual(["2020-01-02", "2020-01-01"]);
    expect(await ids({ dateFrom: "2020-01-01", dateTo: "2020-01-03", q: "关键词" })).toEqual(["2020-01-02"]);
    expect(await ids({ date: "2020-01-02" })).toEqual(["2020-01-02", "2020-01-03", "2020-01-01"]);
  } finally { test.close(); }
});
it("rejects invalid date range query parameters", async () => {
  const test = createTestDb();
  try {
    const env = { db: test.db, sqlite: test.sqlite, DEV_BYPASS_ACCESS: "true" };
    for (const query of ["dateFrom=2020-02-30", "dateTo=not-a-date", "dateFrom=2020-01-03&dateTo=2020-01-02"]) {
      expect((await app.request(`/api/admin/danmakus/lives?${query}`, {}, env)).status).toBe(400);
    }
  } finally { test.close(); }
});
it("reconciles changes, reconnect and completion, and searches history", async () => {
  const test = createTestDb();
  try {
    const db = test.db;
    const first = await reconcileRoomSnapshot(db, snapshot, 1000000);
    await reconcileRoomSnapshot(db, { ...snapshot, title: "新题" }, 1300000);
    await reconcileRoomSnapshot(db, { ...snapshot, liveStatus: 0 }, 1360000);
    const again = await reconcileRoomSnapshot(db, { ...snapshot, liveTimeMs: 1400000, title: "新题" }, 1400000);
    expect(again.liveId).toBe(first.liveId);
    await reconcileRoomSnapshot(db, { ...snapshot, liveStatus: 0 }, 1500000);
    expect(await queryAdminLiveSessions(db, { q: "原题" })).toMatchObject([{ liveId: first.liveId, durationSec: 500, titleHistory: [{ title: "原题" }, { title: "新题" }] }]);
  } finally { test.close(); }
});
it("imports locally, degrades on poll failure and authenticates webhooks", async () => {
  const test = createTestDb();
  try {
    const env = { db: test.db, sqlite: test.sqlite, DEV_BYPASS_ACCESS: "true", LIVE_INGEST_TOKEN: "secret" };
    const post = (path: string, data: unknown, headers: Record<string, string> = {}) => app.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(data) }, env);
    const data = { data: { lives: [{ liveId: "x", title: "标题", area: "游戏", versions: [{ title: "旧版" }], isFinish: true, startDate: 1000000, stopDate: 1400000 }] } };
    expect(await (await post("/api/admin/live-sessions/import", data)).json()).toMatchObject({ imported: 1 });
    const imported = test.sqlite.prepare("SELECT raw_json, title_history_json FROM live_sessions WHERE live_id = ?").get("x") as { raw_json: string; title_history_json: string };
    expect(JSON.parse(imported.raw_json)).not.toHaveProperty("versions");
    expect(JSON.parse(imported.title_history_json)).toEqual([{ title: "标题", area: "游戏", at: 1000000 }]);
    expect(await (await post("/api/admin/live-sessions/import", data)).json()).toMatchObject({ updated: 1 });
    const created = await post("/api/admin/streams", { title: "存档", streamDate: "1970-01-01", externalLiveId: "x" });
    const stream = await created.json() as { item: { id: string } };
    expect(await (await app.request("/api/admin/live-sessions", {}, env)).json()).toMatchObject({ items: [{ liveId: "x", existingStreamId: stream.item.id }] });
    setBilibiliLiveFetcherForTest((async () => new Response("", { status: 412 })) as typeof fetch);
    expect(await (await post("/api/admin/live-sessions/poll", {})).json()).toMatchObject({ ok: false });
    expect(await (await app.request("/api/admin/danmakus/lives?refresh=1", {}, env)).json()).toMatchObject({ ok: true, warning: expect.stringContaining("412"), items: [{ liveId: "x" }] });
    expect((await post("/api/ingest/live-webhook", { event: "live_start" })).status).toBe(401);
    expect((await app.request("/api/ingest/live-webhook", { method: "POST" }, { db: test.db, sqlite: test.sqlite })).status).toBe(503);
    expect((await post("/api/ingest/live-webhook", { event: "live_start", title: "直播" }, { Authorization: "Bearer secret" })).status).toBe(200);
    expect((await post("/api/ingest/live-webhook", { EventType: "SessionEnded", EventData: { RoomId: 25034104 } }, { Authorization: "Bearer secret" })).status).toBe(200);
    expect((await post("/api/ingest/live-webhook", { EventType: "SessionStarted", EventTimestamp: "2026-01-01T00:00:00Z", EventData: { RoomId: 25034104, Title: "录播姬" } }, { Authorization: "Bearer secret" })).status).toBe(200);
  } finally { test.close(); }
});
it("preserves omitted webhook metadata and records merged title history", async () => {
  const test = createTestDb();
  try {
    const env = { db: test.db, sqlite: test.sqlite, LIVE_INGEST_TOKEN: "secret" };
    const post = (payload: unknown) => app.request("/api/ingest/live-webhook", { method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer secret" }, body: JSON.stringify(payload) }, env);
    expect((await post({ event: "live_start", title: "原题", area: "子分区", parentArea: "主分区", coverUrl: "https://example.com/cover" })).status).toBe(200);
    expect((await post({ event: "live_update", title: "新题" })).status).toBe(200);
    const row = () => test.sqlite.prepare("SELECT title, area, parent_area, cover_url, title_history_json FROM live_sessions").get() as { title: string; area: string; parent_area: string; cover_url: string; title_history_json: string };
    expect(row()).toMatchObject({ title: "新题", area: "子分区", parent_area: "主分区", cover_url: "https://example.com/cover" });
    expect(JSON.parse(row().title_history_json)).toMatchObject([{ title: "原题", area: "子分区" }, { title: "新题", area: "子分区" }]);
    expect((await post({ event: "live_update" })).status).toBe(200);
    expect(row()).toMatchObject({ title: "新题", area: "子分区", parent_area: "主分区", cover_url: "https://example.com/cover" });
    expect(JSON.parse(row().title_history_json)).toHaveLength(2);
  } finally { test.close(); }
});
it("uses webhook end time and persists the final snapshot after a long interval", async () => {
  const test = createTestDb();
  const startMs = Date.parse("2026-01-01T00:00:00Z"), stopMs = startMs + 10800000;
  const clock = spyOn(Date, "now").mockReturnValue(startMs);
  try {
    const env = { db: test.db, sqlite: test.sqlite, LIVE_INGEST_TOKEN: "secret" };
    const post = (payload: unknown) => app.request("/api/ingest/live-webhook", { method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer secret" }, body: JSON.stringify(payload) }, env);
    expect((await post({ event: "live_start", startMs, title: "原题", area: "原分区", parentArea: "原主分区", coverUrl: "https://example.com/cover" })).status).toBe(200);
    clock.mockReturnValue(stopMs);
    expect((await post({ event: "live_end", stopMs, title: "最终标题", area: "最终分区", parentArea: "最终主分区" })).status).toBe(200);
    const row = test.sqlite.prepare("SELECT * FROM live_sessions").get() as { stop_ms: number; duration_sec: number; last_seen_ms: number; title: string; area: string; parent_area: string; cover_url: string; title_history_json: string };
    expect(row).toMatchObject({ stop_ms: stopMs, duration_sec: 10800, last_seen_ms: stopMs, title: "最终标题", area: "最终分区", parent_area: "最终主分区", cover_url: "https://example.com/cover" });
    expect(JSON.parse(row.title_history_json)).toEqual([{ title: "原题", area: "原分区", at: startMs }, { title: "最终标题", area: "最终分区", at: stopMs }]);
  } finally { clock.mockRestore(); test.close(); }
});
it("keeps last-seen stop time and metadata when polling discovers a stale offline session", async () => {
  const test = createTestDb();
  try {
    const db = test.db, startMs = 1000000, lastSeenMs = startMs + 600000;
    await reconcileRoomSnapshot(db, snapshot, startMs);
    await reconcileRoomSnapshot(db, snapshot, lastSeenMs);
    await reconcileRoomSnapshot(db, { ...snapshot, liveStatus: 0, title: "离线标题", area: "离线分区", parentArea: "离线主分区" }, lastSeenMs + 3600000);
    expect(test.sqlite.prepare("SELECT stop_ms, duration_sec, last_seen_ms, title, area, parent_area FROM live_sessions").get()).toMatchObject({ stop_ms: lastSeenMs, duration_sec: 600, last_seen_ms: lastSeenMs, title: "原题", area: "游戏", parent_area: null });
  } finally { test.close(); }
});
it("excludes short sessions and orders matching date before adjacent dates", async () => {
  const test = createTestDb();
  try {
    const env = { db: test.db, sqlite: test.sqlite, DEV_BYPASS_ACCESS: "true" };
    const lives = ["2026-01-01", "2026-01-02", "2026-01-03"].map(date => ({ liveId: date, title: date, isFinish: true, startDate: `${date}T04:00:00Z`, stopDate: `${date}T05:00:00Z` }));
    lives.push({ liveId: "short", title: "short", isFinish: true, startDate: "2026-01-02T06:00:00Z", stopDate: "2026-01-02T06:04:59Z" });
    await app.request("/api/admin/live-sessions/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lives }) }, env);
    const result = await (await app.request("/api/admin/live-sessions?date=2026-01-02", {}, env)).json() as { items: Array<{ liveId: string }> };
    expect(result.items.map(x => x.liveId)).toEqual(["2026-01-02", "2026-01-03", "2026-01-01"]);
  } finally { test.close(); }
});
it("scheduler runs, skips concurrent polls and releases the lock after errors", async () => {
  const test = createTestDb();
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const poll = mock(async () => { await pending; });
  const onError = mock(() => {});
  const scheduler = startLivePollScheduler(test.db, { intervalMs: 0, poll, onError });
  try {
    const first = scheduler.runOnce();
    expect(await scheduler.runOnce()).toBe(false);
    expect(poll).toHaveBeenCalledTimes(1);
    expect(poll).toHaveBeenCalledWith(test.db);
    release();
    expect(await first).toBe(true);
    poll.mockImplementationOnce(async () => { throw new Error("poll failed"); });
    expect(await scheduler.runOnce()).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(await scheduler.runOnce()).toBe(true);
    expect(poll).toHaveBeenCalledTimes(3);
  } finally { scheduler.stop(); test.close(); }
});

it("scheduler stop clears its timer", () => {
  const test = createTestDb();
  const clear = spyOn(globalThis, "clearInterval");
  const scheduler = startLivePollScheduler(test.db, { intervalMs: 60000 });
  try {
    scheduler.stop();
    expect(clear).toHaveBeenCalledTimes(1);
  } finally { clear.mockRestore(); test.close(); }
});
