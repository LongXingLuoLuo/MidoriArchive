import type { SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, setSystemTime } from "bun:test";
import { app } from "../src/server/index";
import { applyAvailabilityUpdates, getAvailabilityTargets, getIngestContext, resolveIngestWorks } from "../src/server/services/ingestReadResolve";
import { applyIngestSync, type IngestSyncPayload } from "../src/server/services/ingestSync";
import { setWorkLookupFetcherForTest } from "../src/server/services/workLookup";
import { createTestDb } from "./helpers/testDb";

const token = "tracker-test-token";
const authorization = `Bearer ${token}`;
const now = "2026-04-15T04:00:00.000Z";
const today = "2026-04-15";
const bv = (n: number) => `BV${String(n).padStart(10, "1")}`;
const video = (n: number, uploaderUid = String(100 + n)) => ({
  bvid: bv(n), title: `录播 ${n}`, uploaderUid, uploaderName: `归档 ${uploaderUid}`,
});
const clip = (n: number, uploaderUid = String(200 + n)) => ({
  bvid: bv(n), title: `切片 ${n}`, uploaderUid, uploaderName: `切片员 ${uploaderUid}`,
});
const stream = (externalLiveId = "live-1") => ({
  externalLiveId, streamDate: today, title: "原始直播标题", quickTags: ["原标签"],
});
type StreamInput = ReturnType<typeof stream> & {
  works?: Array<{ workId: string; episodeEnd?: number; progressNote?: string; sortOrder?: number }>;
  videos?: Array<ReturnType<typeof video> & Record<string, unknown>>;
  aiDraft?: { summary: string };
};
type ClipInput = ReturnType<typeof clip> & { workId?: string; streamId?: string; externalLiveId?: string };
const payload = (idempotencyKey: string, streams: StreamInput[] = [], clips: ClipInput[] = []) => ({
  idempotencyKey, jobType: "cron_sync", streams, clips, summary: { status: "succeeded" },
});

let test: ReturnType<typeof createTestDb>;
beforeEach(() => {
  test = createTestDb();
  
  setSystemTime(new Date(now));
});
afterEach(() => {
  setWorkLookupFetcherForTest();
  setSystemTime();
  test.close();
});

async function request(method: string, path: string, body?: unknown, auth: {
  token?: string; authorization?: string;
} = { token, authorization }) {
  const headers = new Headers();
  if (auth.authorization) headers.set("Authorization", auth.authorization);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const response = await app.request(path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  }, { db: test.db, sqlite: test.sqlite, LIVE_INGEST_TOKEN: auth.token, DEV_BYPASS_ACCESS: "true" });
  return { status: response.status, data: await response.json() };
}

async function ok(method: string, path: string, body?: unknown) {
  const result = await request(method, path, body);
  expect(result, `${method} ${path}`).toMatchObject({ status: 200, data: { ok: true } });
  return result.data;
}

const ingest = "/api/ingest";
const context = (query = "") => {
  const params = new URLSearchParams(query.replace(/^\?/, ""));
  const recentDays = params.has("recentDays") ? Number(params.get("recentDays")) : 30;
  return getIngestContext(test.db, { recentDays });
};
const sync = (body: ReturnType<typeof payload>) =>
  applyIngestSync(test.db, {
    ...body,
    streams: body.streams.map(s => ({
      ...s,
      works: s.works ?? [],
      videos: (s.videos ?? []).map(v => ({
        pages: [],
        workAnchors: {},
        ...v,
      })),
    })),
  } as IngestSyncPayload);
const resolve = (...candidates: Array<{
  queryTitle: string; category: "anime" | "game" | "other" | "video_series"; isCommentary?: boolean; autoCreate: boolean;
}>) => resolveIngestWorks(test.db, { candidates });
const rows = (sql: string, ...args: SQLInputValue[]) => test.sqlite.prepare(sql).all(...args);
const row = (sql: string, ...args: SQLInputValue[]) => {
  const result = rows(sql, ...args);
  expect(result, `${sql} (${args.join(", ")})`).toHaveLength(1);
  return result[0]!;
};
const storedVideo = (n: number) => row("SELECT * FROM stream_videos WHERE bvid = ?", bv(n));
const storedClip = (n: number) => row("SELECT * FROM clips WHERE bvid = ?", bv(n));
const storedStream = (externalLiveId = "live-1") => row("SELECT * FROM streams WHERE external_live_id = ?", externalLiveId);
const readJson = (column: unknown) => {
  expect(typeof column).toBe("string");
  return JSON.parse(column as string);
};

function seedWork(id = "watch", category = "anime", externalRef: string | null = null) {
  test.sqlite.prepare(`INSERT INTO works
    (id, slug, title, category, external_ref, current_episode, total_episodes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, id, id, category, externalRef, category === "game" ? null : 2, category === "game" ? null : 12, now, now);
}

function seedStream(id: string, date: string, opts: {
  status?: string; externalLiveId?: string | null; aiDraftJson?: string; startTime?: string; durationSec?: number;
} = {}) {
  test.sqlite.prepare(`INSERT INTO streams (id, external_live_id, stream_date, title, status,
    ai_draft_json, start_time, duration_sec, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, opts.externalLiveId === undefined ? id : opts.externalLiveId, date, id, opts.status ?? "draft",
      opts.aiDraftJson ?? null, opts.startTime ?? null, opts.durationSec ?? null, now, now);
}

function block(type: "uid" | "bvid", value: string) {
  test.sqlite.prepare("INSERT INTO blocklist (target_type, target_value, created_at) VALUES (?, ?, ?)").run(type, value, now);
}

function mockLookup() {
  const list = new Map([
    ["Orbit Saga", [{ id: 11, name: "Orbit Saga", type: 2, eps_count: 24 }]],
    ["Orbit Alt", [{ id: 11, name: "Orbit Alt", name_cn: "Orbit Saga", type: 2, eps_count: 24 }]],
    ["Forest Quest", [{ id: 12, name: "Forest Quest", type: 4, eps_count: 8 }]],
    ["New Series", [{ id: 13, name: "New Series", type: 2 }]],
    ["Blue Moon", [{ id: 14, name: "Unrelated Series", type: 2 }]],
    ["Twin Title", [
      { id: 15, name: "Twin Title", name_cn: "Winter Series", type: 2 },
      { id: 16, name: "Twin Title", name_cn: "Summer Series", type: 2 },
    ]],
  ]);
  setWorkLookupFetcherForTest(async input => {
    const url = new URL(String(input));
    const match = /^\/search\/subject\/([^/]+)$/.exec(url.pathname);
    if (url.hostname === "api.bgm.tv" && match) {
      return Response.json({ list: list.get(decodeURIComponent(match[1]!)) ?? [] });
    }
    return Response.json({}, { status: 404 });
  });
}

describe("ingest API authentication and retired sync routes", () => {
  it("POST /api/ingest/live-webhook requires a configured token and matching Bearer auth", async () => {
    expect(await request("POST", `${ingest}/live-webhook`, { event: "live_start" }, { authorization }))
      .toMatchObject({ status: 503, data: { ok: false } });
    for (const invalid of [undefined, "Bearer wrong-token"]) {
      expect(await request("POST", `${ingest}/live-webhook`, { event: "live_start" }, { token, authorization: invalid }))
        .toMatchObject({ status: 401, data: { ok: false } });
    }
  });

  it.each([
    ["GET", "/context"], ["POST", "/works/resolve"], ["POST", "/sync"],
    ["GET", "/availability-targets"], ["POST", "/availability"],
  ])("retires cross-repo HTTP route %s %s (404)", async (method, path) => {
    expect(await request(method, `${ingest}${path}`, method === "POST" ? {} : undefined))
      .toMatchObject({ status: 404, data: { ok: false } });
  });
});

describe("GET /api/ingest/context", () => {
  it("provides the tracker snapshot, including filtered streams/uploader history and effective settings", async () => {
    seedWork();
    seedWork("game", "game");
    seedWork("archive", "video_series");
    test.sqlite.prepare("UPDATE works SET is_commentary = 1 WHERE id IN ('archive', 'game')").run();
    seedStream("valid-draft", today, { status: "published", aiDraftJson: '{"summary":"AI summary"}', startTime: "12:00", durationSec: 3600 });
    seedStream("empty-draft", "2026-04-14", { aiDraftJson: '{"summary":""}' });
    seedStream("null-draft", "2026-04-13");
    seedStream("too-old", "2026-04-12");
    seedStream("archived", today, { status: "archived" });
    seedStream("manual", today, { externalLiveId: null });
    const insertLink = test.sqlite.prepare("INSERT INTO stream_works (stream_id, work_id, created_at, updated_at) VALUES (?, 'watch', ?, ?)");
    insertLink.run("valid-draft", now, now);
    insertLink.run("empty-draft", now, now);
    const insertVideo = test.sqlite.prepare(`INSERT INTO stream_videos
      (id, stream_id, bvid, title, uploader_name, availability, created_at, updated_at) VALUES (?, ?, ?, '录播', '归档', ?, ?, ?)`);
    insertVideo.run("v1", "valid-draft", bv(31), "active", now, now);
    insertVideo.run("v2", "valid-draft", bv(32), "active", now, now);
    insertVideo.run("v3", "empty-draft", bv(33), "broken", now, now);
    const insertUp = test.sqlite.prepare("INSERT INTO tracked_ups (uid, name, roles_json, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)");
    insertUp.run("201", "Active clipper", JSON.stringify(["clipper"]), 1, now, now);
    insertUp.run("202", "Inactive clipper", JSON.stringify(["clipper"]), 0, now, now);
    insertUp.run("203", "Blocked archiver", JSON.stringify(["archiver"]), 1, now, now);
    insertUp.run("204", "Active dual-role UP", JSON.stringify(["archiver", "clipper"]), 1, now, now);
    block("uid", "203");
    block("bvid", bv(39));
    const insertClip = test.sqlite.prepare(`INSERT INTO clips
      (id, bvid, work_id, title, uploader_uid, uploader_name, availability, created_at, updated_at)
      VALUES (?, ?, 'watch', '切片', ?, '切片员', ?, ?, ?)`);
    for (const [n, uid, availability] of [
      [34, "201", "active"], [35, "201", "active"], [36, "202", "broken"], [37, "203", "active"], [38, null, "active"],
      [39, "203", "broken"],
    ] as const) insertClip.run(`c${n}`, bv(n), uid, availability, now, now);

    const snapshot = await context("?recentDays=2");
    expect(snapshot).toMatchObject({
      streamer: { uid: "2132180406", roomId: "25034104", name: expect.any(String) },
      blocklist: { uids: ["203"], bvids: [bv(39)] },
      clipperHistoryCounts: { "201": 2 },
      settings: { streamQuickTags: expect.any(Array) },
    });
    expect(snapshot.clipperHistoryCounts).toEqual({ "201": 2 });
    expect(snapshot.trackedUps).toHaveLength(2);
    expect(snapshot.trackedUps).toEqual(expect.arrayContaining([
      { uid: "201", name: "Active clipper", roles: ["clipper"] },
      { uid: "204", name: "Active dual-role UP", roles: ["archiver", "clipper"] },
    ]));
    expect(snapshot.works).toHaveLength(3);
    expect(snapshot.works).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "watch", category: "anime", isCommentary: false, activeVideoStreamCount: 1, currentEpisode: 2, totalEpisodes: 12 }),
      expect.objectContaining({ id: "game", category: "game", isCommentary: false, activeVideoStreamCount: 0, currentEpisode: null, totalEpisodes: null }),
      expect.objectContaining({ id: "archive", category: "video_series", isCommentary: true }),
    ]));
    expect(snapshot.recentStreams).toMatchObject([
      { externalLiveId: "valid-draft", hasAiDraft: true, startTime: "12:00", durationSec: 3600, workIds: ["watch"],
        videoBvids: expect.arrayContaining([bv(31), bv(32)]) },
      { externalLiveId: "empty-draft", hasAiDraft: false, startTime: "00:00", durationSec: 0 },
      { externalLiveId: "null-draft", hasAiDraft: false, startTime: "00:00", durationSec: 0 },
    ]);
    expect((await context("?recentDays=3")).recentStreams).toMatchObject([
      { externalLiveId: "valid-draft" }, { externalLiveId: "empty-draft" },
      { externalLiveId: "null-draft" }, { externalLiveId: "too-old" },
    ]);
    expect(snapshot.existingClipBvids.sort()).toEqual([34, 35, 36, 37, 38, 39].map(bv).sort());
    const defaults = snapshot.settings.clipFilterConfig;
    expect(defaults).toEqual({
      minDurationSec: 20, maxDurationSec: 2700, minViews: null, maxPerWork: 12, maxPerStream: 8,
      excludeKeywords: expect.arrayContaining(["MMD"]),
      scoring: { minRuleScoreForAi: 25, autoPublishMinScore: 55, officialCredit: 35, trackedClipperCredit: 30,
        repeatUploaderCredit: 15, repeatUploaderMinClips: 2 },
    });
    expect(await request("PUT", "/api/admin/settings/clip-filter", { maxDurationSec: 10 }))
      .toMatchObject({ status: 400, data: { ok: false } });
    expect(rows("SELECT * FROM site_settings WHERE key = 'clip_filter_config'")).toEqual([]);
    const overrides = { minDurationSec: 45, minViews: 100, maxPerStream: 3, excludeKeywords: ["spoiler"], scoring: { autoPublishMinScore: 65 } };
    expect(await request("PUT", "/api/admin/settings/clip-filter", overrides))
      .toMatchObject({ status: 200, data: { customized: true, config: overrides } });
    expect((await context()).settings.clipFilterConfig).toEqual({
      ...defaults, ...overrides, scoring: { ...defaults.scoring, ...overrides.scoring },
    });
  });

  it("loads links and videos for 105 recent streams", async () => {
    seedWork();
    const insertLink = test.sqlite.prepare("INSERT INTO stream_works (stream_id, work_id, created_at, updated_at) VALUES (?, 'watch', ?, ?)");
    const insertVideo = test.sqlite.prepare(`INSERT INTO stream_videos
      (id, stream_id, bvid, title, uploader_name, created_at, updated_at) VALUES (?, ?, ?, '录播', '归档', ?, ?)`);
    const expected = Array.from({ length: 105 }, (_, i) => {
      const externalLiveId = `live-${i}`;
      const bvid = bv(1000 + i);
      seedStream(externalLiveId, today);
      insertLink.run(externalLiveId, now, now);
      insertVideo.run(`video-${i}`, externalLiveId, bvid, now, now);
      return { externalLiveId, workIds: ["watch"], videoBvids: [bvid] };
    });

    const { recentStreams } = await context("?recentDays=2");
    expect(recentStreams).toHaveLength(105);
    expect(recentStreams).toEqual(expect.arrayContaining(expected.map(item => expect.objectContaining(item))));
  });
});

describe("POST /api/ingest/works/resolve", () => {
  it("creates exact watch/game matches, reuses external refs within a batch and across calls", async () => {
    mockLookup();
    const watch = { queryTitle: "Orbit Saga", category: "anime", autoCreate: true } as const;
    const game = { queryTitle: "Forest Quest", category: "game", isCommentary: true, autoCreate: true } as const;
    const duplicate = { ...watch, queryTitle: "Orbit Alt" };
    const result = await resolve(watch, duplicate, game);
    const watchId = result.resolved[0]?.workId;
    const gameId = result.resolved[2]?.workId;
    expect(result).toMatchObject({ unresolved: [], resolved: [
      { queryTitle: watch.queryTitle, workId: expect.any(String), externalRef: "bgm:11", created: true },
      { queryTitle: duplicate.queryTitle, workId: watchId, externalRef: "bgm:11", created: false },
      { queryTitle: game.queryTitle, workId: expect.any(String), externalRef: "bgm:12", category: "game", isCommentary: false, created: true },
    ] });
    expect(row("SELECT is_commentary FROM works WHERE id = ?", gameId)).toEqual({ is_commentary: 0 });
    const persisted = rows("SELECT id, category, external_ref, current_episode, total_episodes FROM works ORDER BY external_ref");
    expect(persisted).toEqual([
      { id: watchId, category: "anime", external_ref: "bgm:11", current_episode: null, total_episodes: 24 },
      { id: gameId, category: "game", external_ref: "bgm:12", current_episode: null, total_episodes: null },
    ]);
    expect(await resolve(watch, game)).toMatchObject({ unresolved: [], resolved: [
      { workId: watchId, created: false }, { workId: gameId, created: false },
    ] });
    expect(rows("SELECT id FROM works ORDER BY external_ref")).toEqual([{ id: watchId }, { id: gameId }]);
  });

  it("dry-run returns existing works and previews new matches without writing", async () => {
    mockLookup();
    seedWork("existing", "anime", "bgm:11");
    const before = rows("SELECT * FROM works");
    const changes = row("SELECT total_changes() AS n");
    const existingTitle = "  Orbit Saga ";
    const newTitle = " New Series  ";
    expect(await resolve(
      { queryTitle: existingTitle, category: "anime", autoCreate: false },
      { queryTitle: newTitle, category: "anime", autoCreate: false },
    )).toMatchObject({
      resolved: [{ queryTitle: existingTitle, workId: "existing", externalRef: "bgm:11", created: false }],
      unresolved: [{ queryTitle: newTitle, reason: "auto_create_disabled", topCandidates: [
        { title: "New Series", externalRef: "bgm:13" },
      ] }],
    });
    expect(rows("SELECT * FROM works")).toEqual(before);
    expect(row("SELECT total_changes() AS n")).toEqual(changes);
  });

  it("leaves low-confidence, unmatched and ambiguous candidates unresolved without writing", async () => {
    mockLookup();
    const changes = row("SELECT total_changes() AS n");
    const result = await resolve(...["Blue Moon", "Unknown Title", "Twin Title"].map(queryTitle => ({
      queryTitle, category: "anime" as const, autoCreate: true,
    })));
    expect(result).toMatchObject({ resolved: [], unresolved: [
      { queryTitle: "Blue Moon", reason: "low_confidence", topCandidates: [{ externalRef: "bgm:14" }] },
      { queryTitle: "Unknown Title", reason: "no_external_match", topCandidates: [] },
      { queryTitle: "Twin Title", reason: "ambiguous", topCandidates: expect.arrayContaining([
        expect.objectContaining({ externalRef: "bgm:15" }), expect.objectContaining({ externalRef: "bgm:16" }),
      ]) },
    ] });
    expect(rows("SELECT * FROM works")).toEqual([]);
    expect(row("SELECT total_changes() AS n")).toEqual(changes);
  });

  it("resolves commentary and video_series candidates and preserves target category when match falls back to other", async () => {
    setWorkLookupFetcherForTest(async input => {
      const url = new URL(String(input));
      const match = /^\/search\/subject\/([^/]+)$/.exec(url.pathname);
      if (url.hostname === "api.bgm.tv" && match) {
        const query = decodeURIComponent(match[1]!);
        if (query === "Deep Commentary") {
          return Response.json({ list: [{ id: 101, name: "Deep Commentary", type: 1, eps_count: 10 }] });
        }
        if (query === "Archive Series") {
          return Response.json({ list: [{ id: 102, name: "Archive Series", type: 3, eps_count: 6 }] });
        }
        if (query === "Normal Anime") {
          return Response.json({ list: [{ id: 103, name: "Normal Anime", type: 2, eps_count: 12 }] });
        }
      }
      return Response.json({ list: [] });
    });

    const result = await resolve(
      { queryTitle: "Deep Commentary", category: "other", isCommentary: true, autoCreate: true },
      { queryTitle: "Archive Series", category: "video_series", autoCreate: true },
      { queryTitle: "Normal Anime", category: "other", autoCreate: true },
    );

    expect(result.unresolved).toEqual([]);
    expect(result.resolved).toMatchObject([
      { queryTitle: "Deep Commentary", externalRef: "bgm:101", category: "other", isCommentary: true, created: true },
      { queryTitle: "Archive Series", externalRef: "bgm:102", category: "video_series", isCommentary: false, created: true },
      { queryTitle: "Normal Anime", externalRef: "bgm:103", category: "anime", isCommentary: false, created: true },
    ]);

    const persisted = rows("SELECT external_ref, category, total_episodes, is_commentary FROM works ORDER BY external_ref");
    expect(persisted).toEqual([
      { external_ref: "bgm:101", category: "other", total_episodes: 10, is_commentary: 1 },
      { external_ref: "bgm:102", category: "video_series", total_episodes: 6, is_commentary: 0 },
      { external_ref: "bgm:103", category: "anime", total_episodes: 12, is_commentary: 0 },
    ]);

    expect(await resolve(
      { queryTitle: "Deep Commentary", category: "other", isCommentary: false, autoCreate: false },
      { queryTitle: "Archive Series", category: "video_series", isCommentary: true, autoCreate: false },
    )).toMatchObject({
      unresolved: [],
      resolved: [
        { externalRef: "bgm:101", category: "other", isCommentary: true, created: false },
        { externalRef: "bgm:102", category: "video_series", isCommentary: false, created: false },
      ],
    });
  });
});

describe("POST /api/ingest/sync", () => {
  it("creates a draft, advances only watch episodes, and parses or ignores Scheme A chapter notes per video", async () => {
    seedWork();
    seedWork("game", "game");
    block("uid", "999");
    const pages = [{ page: 1, part: "正片", durationSec: 100 }];
    const workAnchors = { watch: { level: 4, page: 1, startSec: 5 } };
    const raw = { authorName: "课代表", authorUid: "300", rawText: "00:01 开场\n00:30 正片" };
    const items = [{ page: 2, startSec: 10, title: "预解析" }, { page: 2, startSec: 20, title: "回顾" }];
    const result = await sync(payload("chapters-1", [{
      ...stream(), works: [{ workId: "watch", episodeEnd: 6 }, { workId: "game", episodeEnd: 4, progressNote: "第二章" }],
      videos: [
        { ...video(1), pages, workAnchors: { watch: { ...workAnchors.watch, startSec: 4.6 } }, chapterNotes: raw },
        { ...video(2), chapterNotes: { ...raw, rawText: "00:01 开场\n12:99 无效" } },
        { ...video(3), chapterNotes: { ...raw, authorUid: "999" } },
        { ...video(4), chapterNotes: { authorName: "预解析作者", authorUid: "301", items, rawText: raw.rawText } },
        { ...video(5), chapterNotes: { ...raw, rawText: `${raw.rawText}\n${"x".repeat(16_000)}\n00:45 截断范围外` } },
      ],
    }]));
    expect(result.stats).toMatchObject({ streamsCreated: 1, videosInserted: 5 });
    const created = storedStream();
    expect(created).toMatchObject({ status: "draft", title: stream().title });
    expect(readJson(created.quick_tags_json)).toEqual(stream().quickTags);
    expect(rows("SELECT work_id, episode_end, progress_note FROM stream_works WHERE stream_id = ? ORDER BY work_id", created.id)).toEqual([
      { work_id: "game", episode_end: null, progress_note: "第二章" },
      { work_id: "watch", episode_end: 6, progress_note: null },
    ]);
    expect(rows("SELECT id, current_episode, total_episodes FROM works ORDER BY id")).toEqual([
      { id: "game", current_episode: null, total_episodes: null }, { id: "watch", current_episode: 6, total_episodes: 12 },
    ]);
    expect(readJson(storedVideo(1).pages_json)).toEqual(pages);
    expect(readJson(storedVideo(1).work_anchors_json)).toEqual(workAnchors);
    const parsed = { authorName: raw.authorName, authorUid: raw.authorUid, items: [
      { page: 1, startSec: 1, title: "开场" }, { page: 1, startSec: 30, title: "正片" },
    ] };
    expect(readJson(storedVideo(1).chapter_notes_json)).toEqual(parsed);
    expect(storedVideo(2).chapter_notes_json).toBeNull();
    expect(storedVideo(3).chapter_notes_json).toBeNull();
    expect(readJson(storedVideo(4).chapter_notes_json)).toEqual({ authorName: "预解析作者", authorUid: "301", items });
    expect(readJson(storedVideo(5).chapter_notes_json)).toEqual(parsed);
    await sync(payload("chapters-2", [{
      ...stream(), videos: [{ ...video(1), chapterNotes: { authorName: "替换作者", items } }],
    }]));
    expect(readJson(storedVideo(1).chapter_notes_json)).toEqual(parsed);
  });

  it("accepts absent aiDraft, stores a later valid draft and preserves it when omitted again", async () => {
    const aiDraft = { summary: "识别完毕" };
    await sync(payload("ai-1", [stream()]));
    expect(storedStream().ai_draft_json).toBeNull();
    expect((await context()).recentStreams).toMatchObject([{ externalLiveId: "live-1", hasAiDraft: false }]);
    await sync(payload("ai-2", [{ ...stream(), aiDraft }]));
    expect(readJson(storedStream().ai_draft_json)).toEqual(aiDraft);
    expect((await context()).recentStreams).toMatchObject([{ externalLiveId: "live-1", hasAiDraft: true }]);
    await sync(payload("ai-3", [stream()]));
    expect(readJson(storedStream().ai_draft_json)).toEqual(aiDraft);
    expect((await context()).recentStreams).toMatchObject([{ externalLiveId: "live-1", hasAiDraft: true }]);
  });

  it("normalizes Bilibili cover URLs and distinguishes four uploader grouping cases", async () => {
    await sync(payload("multipart", [{
      ...stream(), videos: [
        { ...video(1), partIndex: 1, partLabel: "", coverUrl: "http://i0.hdslb.com/bfs/archive/abc.jpg@640w.webp" },
        { ...video(2), partIndex: 1, partLabel: "上" },
        { ...video(3), partIndex: 2, partLabel: "" },
        { ...video(4, "555"), partIndex: 1, partLabel: "" },
        { ...video(5, "555"), partIndex: 1, partLabel: "" },
      ],
    }]));
    expect(storedVideo(1)).toMatchObject({ cover_url: "https://i0.hdslb.com/bfs/archive/abc.jpg", part_index: null, part_label: null });
    expect(storedVideo(2)).toMatchObject({ part_index: 1, part_label: "上" });
    expect(storedVideo(3)).toMatchObject({ part_index: 2, part_label: null });
    // Both group members claim index 1 with no label: distinct BVIDs alone must preserve their indexes.
    expect(storedVideo(4)).toMatchObject({ part_index: 1, part_label: null });
    expect(storedVideo(5)).toMatchObject({ part_index: 1, part_label: null });
  });

  it("protects published metadata and filled video fields but accepts new videos and fills empty fields", async () => {
    seedWork();
    seedWork("another-work");
    const originalNotes = { authorName: "审核作者", items: [{ page: 1, startSec: 5, title: "审核章节" }] };
    const newNotes = { authorName: "新作者", items: [{ page: 1, startSec: 42, title: "新落点" }] };
    const originalAnchors = { watch: { level: 4, page: 1, startSec: 5 } };
    const newAnchors = { watch: { level: 4, page: 1, startSec: 42 } };
    await sync(payload("publish-1", [{
      ...stream(), aiDraft: { summary: "原 AI 草稿" }, works: [{ workId: "watch", episodeEnd: 5 }],
      videos: [{ ...video(1), chapterNotes: originalNotes, workAnchors: originalAnchors }, video(2)],
    }]));
    test.sqlite.prepare("UPDATE streams SET status = 'published' WHERE external_live_id = ?").run("live-1");
    const originalStream = storedStream();
    const originalLinks = rows("SELECT * FROM stream_works");
    const originalWorks = rows("SELECT * FROM works ORDER BY id");
    const originalVideo = storedVideo(1);
    expect(storedVideo(2)).toMatchObject({ chapter_notes_json: null, work_anchors_json: "{}" });
    setSystemTime(new Date("2026-04-15T05:00:00.000Z"));
    const result = await sync(payload("publish-2", [{
      ...stream(), title: "禁止覆盖", quickTags: ["新标签"], aiDraft: { summary: "禁止覆盖 AI 草稿" },
      works: [{ workId: "watch", episodeEnd: 10 }, { workId: "another-work", episodeEnd: 8 }],
      videos: [
        { ...video(1), chapterNotes: newNotes, workAnchors: newAnchors },
        { ...video(2), chapterNotes: newNotes, workAnchors: newAnchors },
        { ...video(3), chapterNotes: newNotes, workAnchors: { ...newAnchors, "another-work": { level: 1 } } },
      ],
    }]));
    expect(result.stats).toMatchObject({ streamsProtected: 1, videosInserted: 1, videosUpdated: 1 });
    expect(storedStream()).toEqual(originalStream);
    expect(rows("SELECT * FROM stream_works")).toEqual(originalLinks);
    expect(rows("SELECT * FROM works ORDER BY id")).toEqual(originalWorks);
    expect(storedVideo(1)).toEqual(originalVideo);
    for (const n of [2, 3]) {
      const persisted = storedVideo(n);
      expect(persisted.stream_id).toBe(originalStream.id);
      expect(readJson(persisted.chapter_notes_json)).toEqual(newNotes);
      expect(readJson(persisted.work_anchors_json)).toEqual(newAnchors);
    }
  });

  it("silently skips both UID and BVID blocklist matches for videos and clips in a mixed batch", async () => {
    seedWork();
    block("uid", "900");
    block("bvid", bv(2));
    block("bvid", bv(5));
    const result = await sync(payload("blocklist", [{
      ...stream(), videos: [video(1, "900"), video(2), video(3)],
    }], [
      { ...clip(4, "900"), workId: "watch" },
      { ...clip(5), workId: "watch" },
      { ...clip(6), workId: "watch" },
    ]));
    expect(result.stats).toMatchObject({ videosSkippedBlocked: 2, videosInserted: 1, clipsSkippedBlocked: 2, clipsInserted: 1 });
    expect(rows("SELECT bvid FROM stream_videos")).toEqual([{ bvid: bv(3) }]);
    expect(rows("SELECT bvid FROM clips")).toEqual([{ bvid: bv(6) }]);
  });

  it("mounts clips by both work and external live ID, ignores orphans, and enforces both active caps across cycles", async () => {
    seedWork();
    test.sqlite.prepare("INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)")
      .run("clip_filter_config", '{"maxPerWork":2,"maxPerStream":2}', now);
    const first = await sync(payload("cap-1", [stream()], [
      { ...clip(1), externalLiveId: "live-1", workId: "watch" },
      { ...clip(2), externalLiveId: "live-1", workId: "watch" },
      { ...clip(3), externalLiveId: "absent", workId: "absent", streamId: "absent" },
    ]));
    expect(first.stats).toMatchObject({ clipsInserted: 2, clipsSkippedInvalid: 1 });
    const streamId = storedStream().id;
    const mounted = [1, 2].map(n => ({ bvid: bv(n), work_id: "watch", stream_id: streamId }));
    const activeClips = () => rows("SELECT bvid, work_id, stream_id FROM clips WHERE availability = 'active' ORDER BY bvid");
    expect(activeClips()).toEqual(mounted);
    expect(rows("SELECT * FROM clips")).toHaveLength(2);
    const second = await sync(payload("cap-2", [], [
      { ...clip(4), workId: "watch" }, { ...clip(5), externalLiveId: "live-1" },
    ]));
    expect(second.stats).toMatchObject({ clipsInserted: 0 });
    expect(second.stats.clipsCapped).toBeGreaterThanOrEqual(2);
    expect(activeClips()).toEqual(mounted);
    expect(rows("SELECT * FROM clips")).toHaveLength(2);
  });

  it("records an empty risk-control abort without creating streams or clips", async () => {
    await sync({ ...payload("risk-abort"), summary: { status: "aborted_risk_control", warnings: ["412"] } });
    const job = row("SELECT * FROM ingest_jobs");
    expect(job).toMatchObject({ idempotency_key: "risk-abort", job_type: "cron_sync", status: "aborted_risk_control" });
    expect(readJson(job.summary_json)).toMatchObject({ status: "aborted_risk_control", warnings: ["412"] });
    expect(rows("SELECT * FROM streams")).toEqual([]);
    expect(rows("SELECT * FROM clips")).toEqual([]);
  });

  it("leaves all persisted rows unchanged when the exact same sync payload is retried", async () => {
    seedWork();
    const body = payload("retry", [{
      ...stream(), works: [{ workId: "watch", episodeEnd: 4 }], videos: [video(1)],
    }], [{ ...clip(2), workId: "watch", externalLiveId: "live-1" }]);
    const tables = ["streams", "stream_videos", "clips", "ingest_jobs", "stream_works", "works"];
    const dbSnapshot = () => Object.fromEntries(tables.map(table => [table, rows(`SELECT * FROM ${table}`)]));
    const first = await sync(body);
    const before = dbSnapshot();
    for (const table of tables) expect(before[table], table).toHaveLength(1);
    setSystemTime(new Date("2026-04-15T05:00:00.000Z"));
    expect((await sync(body)).jobId).toBe(first.jobId);
    expect(dbSnapshot()).toEqual(before);
  });
});

describe("ingest availability endpoints", () => {
  it("globally orders targets oldest/null-first, filters UID/BVID matches, and limits after filtering", async () => {
    await sync(payload("targets", [{
      ...stream(), videos: [video(1), video(2), video(3, "900"), video(4)],
    }], [5, 6, 7, 8].map(n => ({ ...clip(n), externalLiveId: "live-1" }))));
    block("uid", "900");
    block("uid", clip(8).uploaderUid);
    block("bvid", bv(4));
    block("bvid", bv(7));
    test.sqlite.exec("UPDATE stream_videos SET last_checked_at = NULL; UPDATE clips SET last_checked_at = NULL");
    test.sqlite.prepare("UPDATE stream_videos SET last_checked_at = ?, availability = 'broken' WHERE bvid = ?")
      .run("2026-04-13T00:00:00.000Z", bv(2));
    test.sqlite.prepare("UPDATE clips SET last_checked_at = ? WHERE bvid = ?").run("2026-04-12T00:00:00.000Z", bv(6));
    const expected = [
      { kind: "video", bvid: bv(1), currentAvailability: "active" },
      { kind: "clip", bvid: bv(5), currentAvailability: "active" },
      { kind: "clip", bvid: bv(6), currentAvailability: "active" },
      { kind: "video", bvid: bv(2), currentAvailability: "broken" },
    ];
    expect((await getAvailabilityTargets(test.db, { limit: 40 })).items).toEqual(expected);
    expect((await getAvailabilityTargets(test.db, { limit: 3 })).items).toEqual(expected.slice(0, 3));
  });

  it("marks both kinds broken without deletion, recovers them, and separates availability and sync jobs sharing a key", async () => {
    const idempotencyKey = "tracker-shared-cycle";
    await sync(payload(idempotencyKey, [{ ...stream(), videos: [video(1)] }], [
      { ...clip(2), externalLiveId: "live-1" },
    ]));
    const beforeJob = row("SELECT * FROM ingest_jobs");
    const beforeVideo = storedVideo(1);
    const beforeClip = storedClip(2);
    const beforeStream = storedStream();
    const update = async (key: string, availability: "broken" | "active", checkedAt: string) => {
      const updates = [
        { kind: "video" as const, bvid: bv(1), availability, checkedAt },
        { kind: "clip" as const, bvid: bv(2), availability, checkedAt },
      ];
      expect(await applyAvailabilityUpdates(test.db, { idempotencyKey: key, updates }))
        .toMatchObject({ updatedVideos: 1, updatedClips: 1 });
      expect(storedVideo(1)).toMatchObject({ id: beforeVideo.id, stream_id: beforeStream.id, availability, last_checked_at: checkedAt });
      expect(storedClip(2)).toMatchObject({ id: beforeClip.id, stream_id: beforeStream.id, availability, last_checked_at: checkedAt });
      expect(storedStream()).toEqual(beforeStream);
    };
    setSystemTime(new Date("2026-04-15T05:00:00.000Z"));
    await update(idempotencyKey, "broken", "2026-04-15T04:55:00.000Z");
    expect(rows("SELECT * FROM ingest_jobs ORDER BY job_type")).toEqual([
      expect.objectContaining({ id: expect.any(String), job_type: "availability_check", status: "succeeded" }),
      beforeJob,
    ]);
    expect(row("SELECT id FROM ingest_jobs WHERE job_type = 'availability_check'").id).not.toBe(beforeJob.id);
    await update("tracker-recovery", "active", "2026-04-15T05:01:00.000Z");
    expect(rows("SELECT * FROM stream_videos")).toHaveLength(1);
    expect(rows("SELECT * FROM clips")).toHaveLength(1);
    expect(row("SELECT * FROM ingest_jobs WHERE job_type = 'cron_sync'")).toEqual(beforeJob);
  });

  it("keeps availability monotonic in UTC and ignores entries with invalid checkedAt", async () => {
    await sync(payload("timestamps", [{ ...stream(), videos: [video(1)] }], [
      { ...clip(2), externalLiveId: "live-1" },
    ]));
    const updates = (checkedAt: string, availability: "active" | "broken") => [
      { kind: "video" as const, bvid: bv(1), availability, checkedAt },
      { kind: "clip" as const, bvid: bv(2), availability, checkedAt },
    ];
    await applyAvailabilityUpdates(test.db, { idempotencyKey: "latest", updates: updates("2026-04-15T13:01:00+08:00", "active") });
    const current = [storedVideo(1), storedClip(2)];
    expect(current).toMatchObject(Array.from({ length: 2 }, () => ({
      availability: "active", last_checked_at: "2026-04-15T05:01:00.000Z",
    })));

    setSystemTime(new Date("2026-04-15T06:00:00.000Z"));
    await applyAvailabilityUpdates(test.db, { idempotencyKey: "stale", updates: updates("2026-04-15T12:59:00+08:00", "broken") });
    expect([storedVideo(1), storedClip(2)]).toEqual(current);

    const invalid = [{ kind: "clip" as const, bvid: bv(2), availability: "broken" as const, checkedAt: "not-a-date" }];
    expect(await applyAvailabilityUpdates(test.db, { idempotencyKey: "invalid-time", updates: invalid }))
      .toMatchObject({ updatedVideos: 0, updatedClips: 0 });
    expect([storedVideo(1), storedClip(2)]).toEqual(current);
  });
});
