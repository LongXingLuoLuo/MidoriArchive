import { afterEach, beforeEach, describe, expect, it, setSystemTime } from "bun:test";
import { app } from "../src/server/index";
import { parseIngestJobSummary } from "../src/shared/ingest";
import { createDiscoveryGatewayCache, discoverArchiveCandidates, discoverClipCandidates } from "../src/server/services/archiveSync/discovery";
import { getIngestContext } from "../src/server/services/ingestReadResolve";
import {
  ArchiveSyncScheduler,
  BiliGatewayClient,
  BiliGatewayRiskControlError,
  OpenAiLlmClient,
  evaluateAutoPublishEligibility,
  extractArchiveClues,
  hardFilterClip,
  loadArchiveSyncConfig,
  matchArchiveToSessions,
  mergeClipFilterConfig,
  runArchiveSyncOnce,
  scoreClipRules,
  selectClipsToPublish,
  type LiveSessionRecord,
} from "../src/server/services/archiveSync";
import { createTestDb } from "./helpers/testDb";

const NOW_ISO = "2026-04-15T12:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);

let test: ReturnType<typeof createTestDb>;

beforeEach(() => {
  test = createTestDb();
  setSystemTime(new Date(NOW_ISO));
});

afterEach(() => {
  setSystemTime();
  test.close();
});

function seedLiveSession(overrides: Partial<LiveSessionRecord> = {}) {
  const startMs = overrides.startMs ?? Date.parse("2026-04-15T04:00:00.000Z"); // 12:00 Asia/Shanghai
  const stopMs = overrides.stopMs ?? Date.parse("2026-04-15T06:00:00.000Z");  // 14:00 Asia/Shanghai
  test.sqlite
    .prepare(
      `INSERT INTO live_sessions
        (live_id, source, streamer_uid, room_id, title, title_history_json, start_ms, stop_ms, duration_sec, stream_date, start_time, is_finish, created_at, updated_at)
       VALUES (?, 'webhook', '2132180406', '25034104', ?, '[]', ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .run(
      overrides.liveId ?? "live-20260415-1",
      overrides.title ?? "午间一起看测试",
      startMs,
      stopMs,
      overrides.durationSec ?? 7200,
      overrides.streamDate ?? "2026-04-15",
      overrides.startTime ?? "12:00",
      NOW_ISO,
      NOW_ISO,
    );
}

describe("BiliGatewayClient", () => {
  it("parses gateway responses and maps 503 RISK_CONTROL_OPEN to BiliGatewayRiskControlError", async () => {
    const calls: string[] = [];
    const client = new BiliGatewayClient({
      baseUrl: "https://gateway.example.com/",
      token: "gw-secret",
      fetchImpl: (async (input, init) => {
        const url = String(input);
        calls.push(url);
        expect((init?.headers as Record<string, string>)?.Authorization).toBe("Bearer gw-secret");
        if (url.endsWith("/api/bili/status?refreshAuth=true")) {
          return Response.json({ ok: true, cookieState: "valid", globalCircuitOpen: false, replyCircuitOpen: false, cooldownRemainingSec: 0 });
        }
        if (url.includes("/api/bili/video/BV1test00001")) {
          return Response.json({
            ok: true,
            status: "ok",
            detail: {
              bvid: "BV1test00001", aid: 1001, title: "test", desc: "", coverUrl: "", pubdate: 1700000000,
              durationSec: 1200, uploaderUid: "100", uploaderName: "up", views: 10, like: 1, coin: 0, favorite: 0, pages: [], tags: [],
            },
            replies: null,
            replyCircuitOpen: true,
          });
        }
        return Response.json(
          { ok: false, code: "RISK_CONTROL_OPEN", error: "412 tripped", retryAfterSec: 1800, cookieState: "valid" },
          { status: 503 },
        );
      }) as typeof fetch,
    });

    const status = await client.getStatus({ refreshAuth: true });
    expect(status.cookieState).toBe("valid");
    const view = await client.getVideoView("BV1test00001", { includeReplies: true });
    expect(view.status).toBe("ok");
    expect(client.isReplyCircuitOpen()).toBe(true);

    await expect(client.searchVideos("明前奶绿 录播")).rejects.toBeInstanceOf(BiliGatewayRiskControlError);
    expect(client.isGlobalCircuitOpen()).toBe(true);
    expect(calls.length).toBe(3);
  });
});

describe("archiveSync matcher & clipScorer", () => {
  it("extracts date/period/part clues and matches sessions accurately", () => {
    const clues = extractArchiveClues("【明前奶绿】2026.04.15 午场 一起看 (上)");
    expect(clues).toMatchObject({ explicitDate: "2026-04-15", periodHint: { label: "午场", approxHour: 12 }, partIndex: 1, partLabel: "上" });

    const session: LiveSessionRecord = {
      liveId: "live-1", source: "webhook", streamerUid: "2132180406", roomId: "25034104",
      title: "一起看番", titleHistoryJson: "[]", parentArea: null, area: null, coverUrl: null,
      startMs: Date.parse("2026-04-15T04:00:00.000Z"), stopMs: Date.parse("2026-04-15T06:00:00.000Z"),
      lastSeenMs: null, durationSec: 7200, streamDate: "2026-04-15", startTime: "12:00",
      isFinish: 1, danmakusCount: null, totalIncome: null, watchCount: null, rawJson: null,
      createdAt: NOW_ISO, updatedAt: NOW_ISO,
    };
    const match = matchArchiveToSessions(
      { bvid: "BV1111111111", title: "【明前奶绿】2026.04.15 午场 录播", uploaderName: "归档君", pubdate: Math.floor(Date.parse("2026-04-15T07:00:00.000Z") / 1000), durationSec: 7000 },
      [session],
    );
    expect(match.matched?.session.liveId).toBe("live-1");
    expect(match.matched?.rule).toBe("explicit_date_period");
  });

  it("filters, scores, and selects clips respecting thresholds and caps", () => {
    const cfg = mergeClipFilterConfig(null);
    const clip = {
      bvid: "BV1clip00001", title: "【明前奶绿】搞笑名场面", desc: "测试作品", tags: ["明前奶绿", "切片"],
      durationSec: 180, pubdate: Math.floor((NOW_MS - 3_600_000) / 1000), uploaderUid: "300", uploaderName: "熟人切片",
      views: 5000, like: 600, coin: 120, favorite: 200, isTrackedClipper: true,
    };
    expect(
      hardFilterClip(clip, {
        streamerName: "明前奶绿",
        streamerAliases: ["奶绿"],
        blocklist: { uids: new Set(), bvids: new Set() },
        existingClipBvids: new Set(),
        config: cfg,
      }),
    ).toEqual({ pass: true });

    const rule = scoreClipRules(clip, {
      nowMs: NOW_MS,
      streamerName: "明前奶绿",
      streamerAliases: ["奶绿"],
      works: [{ id: "w1", title: "测试作品", aliases: [] }],
      clipperHistoryCounts: {},
      config: cfg,
    });
    expect(rule.qualifiesForAi).toBe(true);
    const selection = selectClipsToPublish(
      [{ clip, ruleBreakdown: rule, aiResult: { isGenuineStreamClip: true, aiQualityScore: 20, workId: "w1", streamId: null, reason: "ok" } }],
      cfg,
    );
    expect(selection.accepted).toHaveLength(1);
    expect(selection.rejected).toHaveLength(0);
  });
});

it("shares dual-role discovery requests and excludes pure archive collections and stored recordings from clips", async () => {
  const uid = "901";
  const archive = "BV1arch00001";
  const storedArchive = "BV1arch00002";
  const pureArchiveDecoy = "BV1clip00001";
  const mixedClip = "BV1clip00002";
  const dedicatedClip = "BV1clip00003";
  test.sqlite.prepare("INSERT INTO tracked_ups (uid, name, roles_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
    .run(uid, "双角色 UP", JSON.stringify(["archiver", "clipper"]), NOW_ISO, NOW_ISO);
  test.sqlite.exec(`
    INSERT INTO streams (id, stream_date, title, status, created_at, updated_at)
    VALUES ('old', '2025-01-01', '旧录播', 'archived', '${NOW_ISO}', '${NOW_ISO}');
    INSERT INTO stream_videos (id, stream_id, bvid, title, uploader_name, created_at, updated_at)
    VALUES ('old-video', 'old', '${storedArchive}', '存量录播', '双角色 UP', '${NOW_ISO}', '${NOW_ISO}');
  `);
  const context = await getIngestContext(test.db, { recentDays: 30, nowMs: NOW_MS });
  expect(context.recentStreams).toEqual([]);
  expect(context.existingVideoBvids).toEqual([storedArchive]);
  const item = (bvid: string, durationSec: number, ageDays: number) => ({
    bvid, title: `${context.streamer.name} ${bvid}`, desc: "", uploaderUid: uid, uploaderName: "双角色 UP",
    durationSec, pubdate: NOW_MS / 1000 - ageDays * 86_400,
  });
  const archiveItem = item(archive, 3600, 0.25);
  const collectionVideos = {
    "1": [item(pureArchiveDecoy, 120, 2)],
    "2": [item(mixedClip, 120, 2)],
    "3": [item(dedicatedClip, 120, 2)],
  };
  const details = new Map([archiveItem, ...Object.values(collectionVideos).flat(), item(storedArchive, 120, 0.25)]
    .map(video => [video.bvid, video]));
  const paths: string[] = [];
  const up = `/api/bili/up/${uid}`;
  const gateway = new BiliGatewayClient({
    baseUrl: "https://gateway.example.com",
    token: "gw-token",
    fetchImpl: (async input => {
      const url = new URL(String(input));
      const { pathname, searchParams } = url;
      paths.push(pathname + url.search);
      if (pathname === `${up}/collections`) {
        return Response.json({ ok: true, items: [
          { kind: "season", id: 1, name: "完整录播", total: 1 },
          { kind: "season", id: 2, name: "录播与切片", total: 1 },
          { kind: "season", id: 3, name: "精华切片", total: 1 },
        ] });
      }
      if (pathname === `${up}/videos` && searchParams.get("page") === "1") {
        return Response.json({ ok: true, items: [archiveItem, details.get(storedArchive)] });
      }
      const collectionId = pathname.match(/\/collections\/season\/([123])\/videos$/)?.[1] as keyof typeof collectionVideos | undefined;
      if (collectionId && searchParams.get("page") === "1") {
        return Response.json({ ok: true, items: collectionVideos[collectionId] });
      }
      if (pathname.startsWith("/api/bili/video/")) {
        const detail = details.get(pathname.split("/").pop()!);
        return Response.json({ ok: true, status: "ok", detail });
      }
      return Response.json({ ok: true, items: [] });
    }) as typeof fetch,
  });

  // The runner currently disables clips globally. Exercise both discovery stages with one round's cache.
  const cache = createDiscoveryGatewayCache();
  const options = { cache, nowMs: NOW_MS, hasValidCookie: true };
  const recordingResult = await discoverArchiveCandidates(gateway, context, { ...options, lookbackDays: 1 });
  expect(recordingResult.warnings).toEqual([]);
  expect(recordingResult.archives.map(({ candidate }) => [candidate.bvid, candidate.isTrackedArchiver])).toEqual([[archive, true]]);
  const archivePaths = paths.slice();
  const clipResult = await discoverClipCandidates(gateway, context, test.db, {
    ...options,
    clipLookbackDays: 7,
    skipDetailBvids: new Set([...recordingResult.archives.map(({ detail }) => detail.bvid), ...context.existingVideoBvids]),
  });
  expect(clipResult.warnings).toEqual([]);
  expect(clipResult.clips.map(({ candidate }) => [candidate.bvid, candidate.isTrackedClipper])).toEqual([
    [mixedClip, true], [dedicatedClip, true],
  ]);
  for (const path of [`${up}/collections`, `${up}/videos`, `${up}/collections/season/2/videos`]) {
    const firstPage = `${path}?page=1&`;
    expect(archivePaths.filter(request => request.startsWith(firstPage))).toHaveLength(1);
    expect(paths.filter(request => request.startsWith(firstPage))).toHaveLength(1);
  }
  const clipPaths = paths.slice(archivePaths.length);
  expect(archivePaths.some(path => path.startsWith(`${up}/collections/season/1/videos?`))).toBe(true);
  expect(clipPaths.some(path => path.startsWith(`${up}/collections/season/1/videos?`))).toBe(false);
  expect(clipPaths.filter(path => path.startsWith("/api/bili/video/")).map(path => new URL(path, "https://gateway.example.com").pathname)).toEqual([
    `/api/bili/video/${mixedClip}`, `/api/bili/video/${dedicatedClip}`,
  ]);
});

describe("runArchiveSyncOnce end-to-end with local SQLite", () => {
  it("syncs recordings and checks their availability while skipping disabled clip discovery and checks", async () => {
    seedLiveSession();
    test.sqlite
      .prepare(`INSERT INTO works (id, slug, title, category, status, created_at, updated_at) VALUES ('w1', 'w1', '测试动画', 'anime', 'in_progress', ?, ?)`)
      .run(NOW_ISO, NOW_ISO);
    test.sqlite
      .prepare(`INSERT INTO tracked_ups (uid, name, roles_json, is_active, created_at, updated_at) VALUES ('901', '录播组', json_array('archiver'), 1, ?, ?)`)
      .run(NOW_ISO, NOW_ISO);
    test.sqlite
      .prepare(`INSERT INTO tracked_ups (uid, name, roles_json, is_active, created_at, updated_at) VALUES ('902', '切片组', json_array('clipper'), 1, ?, ?)`)
      .run(NOW_ISO, NOW_ISO);
    test.sqlite
      .prepare(`INSERT INTO clips (id, bvid, work_id, title, uploader_name, created_at, updated_at) VALUES ('c1', 'BV1clip00001', 'w1', '历史切片', '切片组', ?, ?)`)
      .run("2026-04-14T12:00:00.000Z", NOW_ISO);

    const archivePub = Math.floor(Date.parse("2026-04-15T07:00:00.000Z") / 1000);
    const gatewayPaths: string[] = [];
    const availabilityRequests: string[][] = [];
    const gateway = new BiliGatewayClient({
      baseUrl: "https://gateway.example.com",
      token: "gw-token",
      fetchImpl: (async (input, init) => {
        const url = new URL(String(input));
        gatewayPaths.push(url.pathname);
        if (url.pathname === "/api/bili/status") {
          return Response.json({ ok: true, cookieState: "valid", globalCircuitOpen: false, replyCircuitOpen: false, cooldownRemainingSec: 0 });
        }
        if (url.pathname === "/api/bili/up/901/collections") {
          return Response.json({ ok: true, items: [{ kind: "season", id: 1, name: "明前奶绿录播", total: 1 }] });
        }
        if (url.pathname === "/api/bili/up/901/collections/season/1/videos") {
          return Response.json({
            ok: true,
            items: [{ bvid: "BV1arch00001", title: "【明前奶绿】2026.04.15 午场 录播", desc: "", pic: "http://i0.hdslb.com/bfs/archive/a.jpg@100w.webp", pubdate: archivePub, durationSec: 7000, uploaderUid: "901", uploaderName: "录播组", sourceType: "season" }],
          });
        }
        if (url.pathname === "/api/bili/search/videos") {
          return Response.json({ ok: true, items: [] });
        }
        if (url.pathname === "/api/bili/video/BV1arch00001") {
          return Response.json({
            ok: true,
            status: "ok",
            detail: {
              bvid: "BV1arch00001", aid: 5001, title: "【明前奶绿】2026.04.15 午场 录播", desc: "完整录播",
              coverUrl: "http://i0.hdslb.com/bfs/archive/a.jpg@100w.webp", pubdate: archivePub, durationSec: 7000,
              uploaderUid: "901", uploaderName: "录播组", views: 500, like: 30, coin: 5, favorite: 10,
              pages: [{ page: 1, part: "P1", durationSec: 7000 }], tags: [],
            },
            replies: {
              topReplies: [{ rpid: "1", uid: "888", uname: "课代表", message: "00:00 开场\n10:30 看测试动画", like: 20, isTop: true }],
              hotReplies: [],
            },
          });
        }
        if (url.pathname === "/api/bili/videos/availability" && init?.method === "POST") {
          const parsed = JSON.parse(String(init.body)) as { bvids: string[] };
          availabilityRequests.push(parsed.bvids);
          return Response.json({
            ok: true,
            items: parsed.bvids.map(bvid => ({ bvid, availability: "active", checkedAt: NOW_ISO })),
            riskControlTriggered: false,
          });
        }
        return Response.json({ ok: true, items: [] });
      }) as typeof fetch,
    });

    const llmClient = new OpenAiLlmClient({
      baseUrl: "https://llm.example.com/v1",
      apiKey: "sk-test",
      model: "deepseek-chat",
      fetchImpl: (async () =>
        Response.json({
          usage: { prompt_tokens: 100, completion_tokens: 50 },
          choices: [{
            message: {
              content: JSON.stringify({
                quickTags: ["一起看"],
                matchedWorks: [{ workId: "w1", episodeEnd: 3, progressNote: "看到第3集", confidence: 0.95 }],
                newWorks: [],
                videoAnchors: { BV1arch00001: { w1: { level: 4, page: 1, startSec: 630 } } },
                summary: "午间一起看测试动画",
              }),
            },
          }],
        })) as typeof fetch,
    });

    const config = loadArchiveSyncConfig({
      BILI_GATEWAY_URL: "https://gateway.example.com",
      BILI_GATEWAY_TOKEN: "gw-token",
      AVAILABILITY_BATCH_SIZE: "1",
    });
    expect(config.disableClips).toBe(true);
    const report = await runArchiveSyncOnce({ db: test.db, config, gateway, llmClient, nowImpl: () => NOW_MS }, { skipClips: false });

    expect(report.status).toBe("succeeded");
    expect(report.streamsPrepared).toHaveLength(1);
    expect(report.clipsPrepared).toEqual([]);
    expect(gatewayPaths.some(path => path.startsWith("/api/bili/up/902/"))).toBe(false);
    expect(availabilityRequests).toEqual([["BV1arch00001"]]);
    expect(report.availability).toMatchObject({ totalTargets: 1, checked: 1, active: 1, broken: 0, reported: true });
    expect(test.sqlite.prepare("SELECT availability, last_checked_at FROM clips WHERE id = 'c1'").get())
      .toEqual({ availability: "active", last_checked_at: null });

    const streamRow = test.sqlite.prepare("SELECT * FROM streams WHERE external_live_id = 'live-20260415-1'").get() as Record<string, unknown>;
    expect(streamRow).toMatchObject({ status: "draft", title: "午间一起看测试" });
    const videoRow = test.sqlite.prepare("SELECT * FROM stream_videos WHERE bvid = 'BV1arch00001'").get() as Record<string, unknown>;
    expect(videoRow.cover_url).toBe("https://i0.hdslb.com/bfs/archive/a.jpg");
    expect(JSON.parse(String(videoRow.chapter_notes_json))).toMatchObject({ authorName: "课代表", items: [{ page: 1, startSec: 0, title: "开场" }, { page: 1, startSec: 630, title: "看测试动画" }] });
    const workRow = test.sqlite.prepare("SELECT current_episode FROM works WHERE id = 'w1'").get() as { current_episode: number };
    expect(workRow.current_episode).toBe(3);
  });

  it("records aborted_risk_control in ingest_jobs when gateway circuit is open", async () => {
    const gateway = new BiliGatewayClient({
      baseUrl: "https://gateway.example.com",
      token: "gw-token",
      fetchImpl: (async () =>
        Response.json({ ok: true, cookieState: "valid", globalCircuitOpen: true, replyCircuitOpen: false, cooldownRemainingSec: 900 })) as typeof fetch,
    });
    const config = loadArchiveSyncConfig({ BILI_GATEWAY_URL: "https://gateway.example.com", BILI_GATEWAY_TOKEN: "gw-token" });
    const report = await runArchiveSyncOnce({ db: test.db, config, gateway, nowImpl: () => NOW_MS });

    expect(report.status).toBe("aborted_risk_control");
    expect(report.riskControlTriggered).toBe(true);
    const job = test.sqlite.prepare("SELECT status, job_type FROM ingest_jobs").get() as { status: string; job_type: string };
    expect(job).toEqual({ status: "aborted_risk_control", job_type: "cron_sync" });
  });
});

describe("admin archive-sync routes", () => {
  it("exposes status and supports manual dryRun trigger with audit logging", async () => {
    const gateway = new BiliGatewayClient({
      baseUrl: "https://gateway.example.com",
      token: "gw-token",
      fetchImpl: (async (input) => {
        const url = new URL(String(input));
        if (url.pathname === "/api/bili/status") {
          return Response.json({ ok: true, cookieState: "none", globalCircuitOpen: false, replyCircuitOpen: false, cooldownRemainingSec: 0 });
        }
        return Response.json({ ok: true, items: [] });
      }) as typeof fetch,
    });
    const config = loadArchiveSyncConfig({ BILI_GATEWAY_URL: "https://gateway.example.com", BILI_GATEWAY_TOKEN: "gw-token" });
    const scheduler = new ArchiveSyncScheduler({ db: test.db, config, gateway, nowImpl: () => NOW_MS });
    const env = {
      db: test.db,
      sqlite: test.sqlite,
      DEV_BYPASS_ACCESS: "true",
      BILI_GATEWAY_URL: "https://gateway.example.com",
      BILI_GATEWAY_TOKEN: "gw-token",
      archiveSyncScheduler: scheduler,
    };

    const statusRes = await app.request("/api/admin/archive-sync/status", { method: "GET" }, env);
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toMatchObject({ ok: true, enabled: false, gatewayConfigured: true, inFlight: false });

    const runRes = await app.request(
      "/api/admin/archive-sync/run",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dryRun: true, skipClips: true, skipAvailability: true }) },
      env,
    );
    expect(runRes.status).toBe(200);
    const runJson = (await runRes.json()) as { ok: boolean; report: { status: string; dryRun: boolean } };
    expect(runJson).toMatchObject({ ok: true, report: { status: "succeeded", dryRun: true } });

    const audit = test.sqlite.prepare("SELECT action, target_label FROM admin_audit_logs WHERE action = 'archive_sync.run'").get() as { action: string; target_label: string };
    expect(audit).toEqual({ action: "archive_sync.run", target_label: "手动干跑自动采集" });
  });

  it("encrypts secrets in site_settings, masks them in overview, and aggregates LLM usage & cost", async () => {
    const env = { db: test.db, sqlite: test.sqlite, DEV_BYPASS_ACCESS: "true", SESSION_SECRET: "test-session-secret-32-chars-min!!" };

    // Seed two ingest jobs with LLM usage (one today, one 10 days ago)
    test.sqlite
      .prepare("INSERT INTO ingest_jobs (id, job_type, idempotency_key, status, summary_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("j1", "cron_sync", "k1", "succeeded", JSON.stringify({ llmUsage: { requests: 4, promptTokens: 500_000, completionTokens: 100_000 } }), NOW_ISO, NOW_ISO);
    test.sqlite
      .prepare("INSERT INTO ingest_jobs (id, job_type, idempotency_key, status, summary_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run("j2", "cron_sync", "k2", "succeeded", JSON.stringify({ llmUsage: { requests: 2, promptTokens: 250_000, completionTokens: 50_000 } }), "2026-04-05T12:00:00.000Z", "2026-04-05T12:00:00.000Z");

    const putRes = await app.request(
      "/api/admin/archive-sync/settings",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: true,
          disableClips: true,
          intervalMs: 3_600_000,
          gatewayUrl: "https://cn.example.com/",
          gatewayToken: "gw-super-secret-token-9988",
          llmBaseUrl: "https://api.deepseek.com/v1",
          llmApiKey: "sk-live-secret-key-123456",
          llmModel: "deepseek-chat",
          llmCurrency: "CNY",
          llmInputPricePer1M: 2,
          llmOutputPricePer1M: 8,
        }),
      },
      env,
    );
    expect(putRes.status).toBe(200);
    const putJson = (await putRes.json()) as { ok: boolean; settings: { disableClips: boolean; gatewayUrl: string; gatewayToken: { configured: boolean; source: string; masked: string }; llmApiKey: { configured: boolean; source: string; masked: string } } };
    expect(putJson.settings.disableClips).toBe(true);
    expect(putJson.settings.gatewayUrl).toBe("https://cn.example.com");
    expect(putJson.settings.gatewayToken).toEqual({ configured: true, source: "db", masked: "gw-****9988" });
    expect(putJson.settings.llmApiKey).toEqual({ configured: true, source: "db", masked: "sk-****3456" });

    // Ensure raw SQLite row does NOT contain plaintext secrets
    const rawSetting = test.sqlite.prepare("SELECT value_json FROM site_settings WHERE key = 'archive_sync_config'").get() as { value_json: string };
    expect(rawSetting.value_json).not.toContain("gw-super-secret-token-9988");
    expect(rawSetting.value_json).not.toContain("sk-live-secret-key-123456");
    expect(rawSetting.value_json).toContain("enc:v1:");

    // Overview returns masked secrets and accurate LLM cost aggregation
    const ovRes = await app.request("/api/admin/archive-sync/overview", { method: "GET" }, env);
    expect(ovRes.status).toBe(200);
    const ov = (await ovRes.json()) as {
      ok: boolean;
      metrics: {
        currency: string;
        today: { requests: number; promptTokens: number; completionTokens: number; estimatedCost: number };
        last7d: { requests: number; estimatedCost: number };
        last30d: { requests: number; estimatedCost: number };
        total: { requests: number; estimatedCost: number };
      };
    };
    // today: 0.5M * 2 + 0.1M * 8 = 1.8
    expect(ov.metrics.today).toMatchObject({ requests: 4, promptTokens: 500_000, completionTokens: 100_000, estimatedCost: 1.8 });
    expect(ov.metrics.last7d).toMatchObject({ requests: 4, estimatedCost: 1.8 });
    // last30d/total: 0.75M * 2 + 0.15M * 8 = 2.7
    expect(ov.metrics.last30d).toMatchObject({ requests: 6, estimatedCost: 2.7 });
    expect(ov.metrics.total).toMatchObject({ requests: 6, estimatedCost: 2.7 });
  });

  it("fetches, deduplicates, and sorts available LLM models from /models endpoint", async () => {
    const test = createTestDb();
    const env = {
      db: test.db,
      sqlite: test.sqlite,
      DEV_BYPASS_ACCESS: "true",
      SESSION_SECRET: "unit-test-secret-key-for-models",
      LLM_BASE_URL: "https://llm.example.com/v1",
      LLM_API_KEY: "sk-saved-key",
    };

    const originalFetch = globalThis.fetch;
    let capturedUrl = "";
    let capturedAuth = "";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedAuth = new Headers(init?.headers).get("Authorization") ?? "";
      return new Response(
        JSON.stringify({
          object: "list",
          data: [
            { id: "gpt-4o-mini" },
            { id: "deepseek-chat" },
            { id: "deepseek-chat" },
            { id: "claude-3-5-sonnet" },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    try {
      const res = await app.request(
        "/api/admin/archive-sync/llm-models",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) },
        env,
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { ok: boolean; reachable: boolean; models: string[] };
      expect(body.ok).toBe(true);
      expect(body.reachable).toBe(true);
      expect(body.models).toEqual(["claude-3-5-sonnet", "deepseek-chat", "gpt-4o-mini"]);
      expect(capturedUrl).toBe("https://llm.example.com/v1/models");
      expect(capturedAuth).toBe("Bearer sk-saved-key");
    } finally {
      globalThis.fetch = originalFetch;
      test.close();
    }
  });
});

describe("conditional auto-publish (Plan A)", () => {
  const baseConfig = {
    autoPublishEnabled: true,
    autoPublishDelayHours: 6,
    autoPublishAllowNewWorks: false,
  };

  function seedArchiverAndWork() {
    test.sqlite
      .prepare("INSERT INTO tracked_ups (uid, name, roles_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
      .run("901", "录播君", JSON.stringify(["archiver"]), NOW_ISO, NOW_ISO);
    test.sqlite
      .prepare("INSERT INTO works (id, slug, category, title, status, search_text, created_at, updated_at) VALUES (?, ?, 'anime', ?, 'in_progress', ?, ?, ?)")
      .run("w1", "test-anime", "测试动画", "测试动画", NOW_ISO, NOW_ISO);
    test.sqlite
      .prepare("INSERT INTO works (id, slug, category, title, status, search_text, created_at, updated_at) VALUES (?, ?, 'game', ?, 'in_progress', ?, ?, ?)")
      .run("w2", "test-game", "测试游戏", "测试游戏", NOW_ISO, NOW_ISO);
  }

  function createArchiveGateway(videos: Array<{ bvid: string; title: string; uploaderUid?: string; uploaderName?: string; pubdate?: number }>) {
    return new BiliGatewayClient({
      baseUrl: "https://gateway.example.com",
      token: "gw-token",
      fetchImpl: (async (input) => {
        const url = new URL(String(input));
        if (url.pathname === "/api/bili/status") {
          return Response.json({ ok: true, cookieState: "valid", globalCircuitOpen: false, replyCircuitOpen: false, cooldownRemainingSec: 0 });
        }
        if (url.pathname === "/api/bili/up/901/videos") {
          return Response.json({
            ok: true,
            items: videos.map(v => ({
              bvid: v.bvid,
              title: v.title,
              desc: "",
              durationSec: 7000,
              pubdate: v.pubdate ?? Math.floor(Date.parse("2026-04-15T06:30:00.000Z") / 1000),
              uploaderUid: v.uploaderUid ?? "901",
              uploaderName: v.uploaderName ?? "录播君",
            })),
          });
        }
        for (const v of videos) {
          if (url.pathname === `/api/bili/video/${v.bvid}`) {
            return Response.json({
              ok: true,
              status: "ok",
              detail: {
                bvid: v.bvid,
                aid: 1001,
                title: v.title,
                desc: "测试简介",
                coverUrl: "https://i0.hdslb.com/bfs/archive/a.jpg",
                pubdate: v.pubdate ?? Math.floor(Date.parse("2026-04-15T06:30:00.000Z") / 1000),
                durationSec: 7000,
                uploaderUid: v.uploaderUid ?? "901",
                uploaderName: v.uploaderName ?? "录播君",
                views: 1000,
                like: 50,
                coin: 10,
                favorite: 10,
                pages: [{ page: 1, title: "P1", durationSec: 7000 }],
                tags: ["录播"],
              },
              replies: { topReplies: [], hotReplies: [] },
            });
          }
        }
        return Response.json({ ok: true, items: [] });
      }) as typeof fetch,
    });
  }

  function createLlmStub(options: {
    matchedWorks?: Array<{ workId: string; episodeEnd?: number | null; progressNote?: string | null; confidence: number }>;
    newWorks?: Array<{ candidateTitle: string; category: string; seasonHint?: string | null; episodeEnd?: number | null; progressNote?: string | null; isCommentary?: boolean; evidence?: string }>;
    quickTags?: string[];
    summary?: string;
    onCall?: () => void;
    shouldFail?: boolean;
  } = {}) {
    return new OpenAiLlmClient({
      baseUrl: "https://llm.example.com/v1",
      apiKey: "sk-test",
      model: "deepseek-chat",
      fetchImpl: (async () => {
        options.onCall?.();
        if (options.shouldFail) {
          return Response.json({ error: { message: "upstream 500" } }, { status: 500 });
        }
        return Response.json({
          usage: { prompt_tokens: 80, completion_tokens: 40 },
          choices: [{
            message: {
              content: JSON.stringify({
                quickTags: options.quickTags ?? ["一起看"],
                matchedWorks: options.matchedWorks ?? [{ workId: "w1", episodeEnd: 3, progressNote: "看到第3集", confidence: 0.95 }],
                newWorks: (options.newWorks ?? []).map(w => ({
                  candidateTitle: w.candidateTitle,
                  category: w.category,
                  isCommentary: w.isCommentary ?? false,
                  seasonHint: w.seasonHint ?? null,
                  episodeEnd: w.episodeEnd ?? null,
                  progressNote: w.progressNote ?? null,
                  evidence: w.evidence ?? "测试证据",
                })),
                videoAnchors: {},
                summary: options.summary ?? "午间一起看测试动画",
              }),
            },
          }],
        });
      }) as typeof fetch,
    });
  }

  it("evaluates all auto-publish eligibility gates accurately", () => {
    const sessionEndMs = NOW_MS - 6 * 3_600_000;
    const okInput = {
      config: baseConfig,
      dryRun: false,
      totalVideoCount: 1,
      sessionEndMs,
      nowMs: NOW_MS,
      llmConfigured: true,
      hasAnalysis: true,
      unresolvedNewWorksCount: 0,
      autoCreatedWorkIdsCount: 0,
    };

    expect(evaluateAutoPublishEligibility(okInput)).toEqual({ eligible: true });
    expect(evaluateAutoPublishEligibility({ ...okInput, config: { ...baseConfig, autoPublishEnabled: false } })).toEqual({ eligible: false, reason: "disabled" });
    expect(evaluateAutoPublishEligibility({ ...okInput, dryRun: true })).toEqual({ eligible: false, reason: "dry_run" });
    expect(evaluateAutoPublishEligibility({ ...okInput, totalVideoCount: 0 })).toEqual({ eligible: false, reason: "no_videos" });
    expect(evaluateAutoPublishEligibility({ ...okInput, sessionEndMs: NOW_MS - 6 * 3_600_000 + 1 })).toEqual({ eligible: false, reason: "cooldown_not_elapsed" });
    expect(evaluateAutoPublishEligibility({ ...okInput, hasAnalysis: false })).toEqual({ eligible: false, reason: "llm_analysis_missing" });
    expect(evaluateAutoPublishEligibility({ ...okInput, llmConfigured: false, hasAnalysis: false })).toEqual({ eligible: true });
    expect(evaluateAutoPublishEligibility({ ...okInput, unresolvedNewWorksCount: 1 })).toEqual({ eligible: false, reason: "unresolved_new_works" });
    expect(evaluateAutoPublishEligibility({ ...okInput, autoCreatedWorkIdsCount: 1 })).toEqual({ eligible: false, reason: "new_works_not_allowed" });
    expect(evaluateAutoPublishEligibility({ ...okInput, config: { ...baseConfig, autoPublishAllowNewWorks: true }, autoCreatedWorkIdsCount: 1 })).toEqual({ eligible: true });
  });

  it("keeps draft when switch disabled, cooldown not elapsed, videos blocked, or unresolved/new works present; auto-publishes when all gates pass", async () => {
    seedArchiverAndWork();
    // Session ended 6 hours ago (2026-04-15T06:00:00Z, NOW_ISO is 2026-04-15T12:00:00Z)
    seedLiveSession({ liveId: "live-ok", stopMs: Date.parse("2026-04-15T06:00:00.000Z") });
    const gateway = createArchiveGateway([{ bvid: "BV1auto00001", title: "【明前奶绿】2026.04.15 午场 录播" }]);
    const llmClient = createLlmStub();

    // 1) Switch disabled -> stays draft
    const disabledCfg = loadArchiveSyncConfig({
      BILI_GATEWAY_URL: "https://gateway.example.com",
      BILI_GATEWAY_TOKEN: "gw-token",
    });
    await runArchiveSyncOnce({ db: test.db, config: disabledCfg, gateway, llmClient, nowImpl: () => NOW_MS }, { skipClips: true, skipAvailability: true });
    expect(test.sqlite.prepare("SELECT status, auto_published FROM streams WHERE external_live_id = 'live-ok'").get()).toEqual({ status: "draft", auto_published: 0 });

    // Clean up stream for next scenario
    test.sqlite.exec("DELETE FROM streams; DELETE FROM ingest_jobs; DELETE FROM admin_audit_logs;");

    // 2) Cooldown not elapsed (only 5h since stopMs, delay is 6h) -> stays draft
    const enabledCfg = { ...disabledCfg, autoPublishEnabled: true, autoPublishDelayHours: 6, autoPublishAllowNewWorks: false };
    const earlyNowMs = Date.parse("2026-04-15T11:00:00.000Z");
    await runArchiveSyncOnce({ db: test.db, config: enabledCfg, gateway, llmClient, nowImpl: () => earlyNowMs }, { skipClips: true, skipAvailability: true });
    expect(test.sqlite.prepare("SELECT status, auto_published FROM streams WHERE external_live_id = 'live-ok'").get()).toEqual({ status: "draft", auto_published: 0 });

    // 3) Blocked recording -> no active video -> stays draft
    test.sqlite.exec("DELETE FROM streams; DELETE FROM ingest_jobs;");
    test.sqlite.prepare("INSERT INTO blocklist (target_type, target_value, reason, created_at) VALUES ('bvid', ?, 'test', ?)").run("BV1auto00001", NOW_ISO);
    await runArchiveSyncOnce({ db: test.db, config: enabledCfg, gateway, llmClient, nowImpl: () => NOW_MS }, { skipClips: true, skipAvailability: true });
    expect(test.sqlite.prepare("SELECT status, auto_published FROM streams WHERE external_live_id = 'live-ok'").get()).toEqual({ status: "draft", auto_published: 0 });
    test.sqlite.exec("DELETE FROM blocklist; DELETE FROM streams; DELETE FROM ingest_jobs;");

    // 3b) LLM failure when LLM is configured -> stays draft
    const failingLlm = createLlmStub({ shouldFail: true });
    await runArchiveSyncOnce({ db: test.db, config: enabledCfg, gateway, llmClient: failingLlm, nowImpl: () => NOW_MS }, { skipClips: true, skipAvailability: true });
    expect(test.sqlite.prepare("SELECT status, auto_published FROM streams WHERE external_live_id = 'live-ok'").get()).toEqual({ status: "draft", auto_published: 0 });
    test.sqlite.exec("DELETE FROM streams; DELETE FROM ingest_jobs;");

    // 4) Unresolved new works -> stays draft
    const unresolvedLlm = createLlmStub({
      newWorks: [{ candidateTitle: "完全不存在的作品XYZ", category: "anime" }],
    });
    await runArchiveSyncOnce({ db: test.db, config: enabledCfg, gateway, llmClient: unresolvedLlm, nowImpl: () => NOW_MS }, { skipClips: true, skipAvailability: true });
    const rowUnresolved = test.sqlite.prepare("SELECT status, auto_published, ai_draft_json FROM streams WHERE external_live_id = 'live-ok'").get() as { status: string; auto_published: number; ai_draft_json: string };
    expect(rowUnresolved.status).toBe("draft");
    expect(rowUnresolved.auto_published).toBe(0);
    expect(JSON.parse(rowUnresolved.ai_draft_json).unresolvedNewWorks).toHaveLength(1);
    test.sqlite.exec("DELETE FROM streams; DELETE FROM ingest_jobs;");

    // 5) Auto-created new work with autoPublishAllowNewWorks=false -> stays draft
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      Response.json({
        results: [{
          id: 999001,
          name: "全新自动建档番剧",
          original_name: "New Auto Anime",
          overview: "",
          poster_path: "/p.jpg",
          backdrop_path: "/b.jpg",
          first_air_date: "2026-01-01",
          genre_ids: [16],
        }],
      })) as unknown as typeof fetch;
    try {
      const newWorkLlm = createLlmStub({
        newWorks: [{ candidateTitle: "全新自动建档番剧", category: "anime", episodeEnd: 1 }],
      });
      const cfgWithTmdb = { ...enabledCfg, tmdbToken: "tmdb-test-token", autoPublishAllowNewWorks: false };
      await runArchiveSyncOnce({ db: test.db, config: cfgWithTmdb, gateway, llmClient: newWorkLlm, nowImpl: () => NOW_MS }, { skipClips: true, skipAvailability: true });
      const rowNewWork = test.sqlite.prepare("SELECT status, auto_published, ai_draft_json FROM streams WHERE external_live_id = 'live-ok'").get() as { status: string; auto_published: number; ai_draft_json: string };
      expect(rowNewWork.status).toBe("draft");
      expect(rowNewWork.auto_published).toBe(0);
      expect(JSON.parse(rowNewWork.ai_draft_json).autoCreatedWorkIds).toHaveLength(1);
    } finally {
      globalThis.fetch = originalFetch;
    }

    // 6) All gates pass -> auto-published + audit log + serverStats.streamsAutoPublished === 1
    test.sqlite.exec("DELETE FROM streams; DELETE FROM ingest_jobs; DELETE FROM admin_audit_logs;");
    const report = await runArchiveSyncOnce({ db: test.db, config: enabledCfg, gateway, llmClient, nowImpl: () => NOW_MS }, { skipClips: true, skipAvailability: true });
    expect(report.status).toBe("succeeded");
    expect(report.streamsPrepared[0]?.autoPublish).toBe(true);

    const streamRow = test.sqlite.prepare("SELECT id, status, auto_published FROM streams WHERE external_live_id = 'live-ok'").get() as { id: string; status: string; auto_published: number };
    expect(streamRow).toMatchObject({ status: "published", auto_published: 1 });

    const auditRow = test.sqlite.prepare("SELECT actor_uid, actor_auth_mode, action, target_type, target_id, detail_json FROM admin_audit_logs WHERE action = 'stream.auto_publish'").get() as Record<string, unknown>;
    expect(auditRow).toMatchObject({
      actor_uid: "system:archive-sync",
      actor_auth_mode: "system",
      action: "stream.auto_publish",
      target_type: "stream",
      target_id: streamRow.id,
    });
    expect(JSON.parse(String(auditRow.detail_json))).toMatchObject({ externalLiveId: "live-ok", activeVideoCount: 1, delayHours: 6 });

    const jobRow = test.sqlite.prepare("SELECT summary_json FROM ingest_jobs ORDER BY created_at DESC LIMIT 1").get() as { summary_json: string };
    expect(parseIngestJobSummary(jobRow.summary_json).serverStats?.streamsAutoPublished).toBe(1);
  });

  it("promotes an eligible existing draft after cooldown without re-running LLM", async () => {
    seedArchiverAndWork();
    seedLiveSession({ liveId: "live-promote", stopMs: Date.parse("2026-04-15T06:00:00.000Z") });
    const gateway = createArchiveGateway([{ bvid: "BV1prom00001", title: "【明前奶绿】2026.04.15 午场 录播" }]);
    let llmCalls = 0;
    const llmClient = createLlmStub({ onCall: () => { llmCalls++; } });
    const cfg = {
      ...loadArchiveSyncConfig({ BILI_GATEWAY_URL: "https://gateway.example.com", BILI_GATEWAY_TOKEN: "gw-token" }),
      autoPublishEnabled: true,
      autoPublishDelayHours: 6,
      autoPublishAllowNewWorks: false,
    };

    // First run at 11:00Z (only 5h after stopMs) -> creates draft with aiDraftJson
    await runArchiveSyncOnce({ db: test.db, config: cfg, gateway, llmClient, nowImpl: () => Date.parse("2026-04-15T11:00:00.000Z") }, { skipClips: true, skipAvailability: true });
    expect(llmCalls).toBe(1);
    expect(test.sqlite.prepare("SELECT status, auto_published FROM streams WHERE external_live_id = 'live-promote'").get()).toEqual({ status: "draft", auto_published: 0 });

    // Second run at 12:05Z (cooldown elapsed, no new videos) -> promotes directly without calling LLM
    const report2 = await runArchiveSyncOnce({ db: test.db, config: cfg, gateway, llmClient, nowImpl: () => Date.parse("2026-04-15T12:05:00.000Z") }, { skipClips: true, skipAvailability: true });
    expect(llmCalls).toBe(1);
    expect(report2.streamsPrepared).toHaveLength(1);
    expect(report2.streamsPrepared[0]).toMatchObject({ externalLiveId: "live-promote", autoPublish: true, promoteDraftOnly: true });
    expect(test.sqlite.prepare("SELECT status, auto_published FROM streams WHERE external_live_id = 'live-promote'").get()).toEqual({ status: "published", auto_published: 1 });
    const auditCount = test.sqlite.prepare("SELECT COUNT(*) as c FROM admin_audit_logs WHERE action = 'stream.auto_publish'").get() as { c: number };
    expect(auditCount.c).toBe(1);
  });

  it("allows subsequent sync updates while auto-published, and locks stream after manual admin edits", async () => {
    seedArchiverAndWork();
    seedLiveSession({ liveId: "live-lock", title: "初始直播标题", stopMs: Date.parse("2026-04-15T06:00:00.000Z") });
    const cfg = {
      ...loadArchiveSyncConfig({ BILI_GATEWAY_URL: "https://gateway.example.com", BILI_GATEWAY_TOKEN: "gw-token" }),
      autoPublishEnabled: true,
      autoPublishDelayHours: 6,
      autoPublishAllowNewWorks: false,
    };

    // 1) Initial sync auto-publishes stream with BV1lock00001 and w1
    const gw1 = createArchiveGateway([{ bvid: "BV1lock00001", title: "【明前奶绿】2026.04.15 午场 录播 (上)" }]);
    const llm1 = createLlmStub({ matchedWorks: [{ workId: "w1", episodeEnd: 3, progressNote: null, confidence: 0.95 }] });
    await runArchiveSyncOnce({ db: test.db, config: cfg, gateway: gw1, llmClient: llm1, nowImpl: () => NOW_MS }, { skipClips: true, skipAvailability: true });

    const streamRow1 = test.sqlite.prepare("SELECT id, title, status, auto_published FROM streams WHERE external_live_id = 'live-lock'").get() as { id: string; title: string; status: string; auto_published: number };
    expect(streamRow1).toMatchObject({ title: "初始直播标题", status: "published", auto_published: 1 });

    // Check GET /api/admin/streams?autoPublished=1 filter
    const adminEnv = { db: test.db, sqlite: test.sqlite, DEV_BYPASS_ACCESS: "true" };
    const listAutoRes = await app.request("/api/admin/streams?autoPublished=1", { method: "GET" }, adminEnv);
    expect(listAutoRes.status).toBe(200);
    const listAutoJson = (await listAutoRes.json()) as { items: Array<{ id: string; autoPublished?: boolean }> };
    expect(listAutoJson.items.map(s => s.id)).toEqual([streamRow1.id]);
    expect(listAutoJson.items[0]?.autoPublished).toBe(true);

    // 2) Before manual intervention, a new video arrives and live_sessions title updates -> sync updates title & adds w2
    test.sqlite.prepare("UPDATE live_sessions SET title = '更新后的标题' WHERE live_id = 'live-lock'").run();
    const gw2 = createArchiveGateway([
      { bvid: "BV1lock00001", title: "【明前奶绿】2026.04.15 午场 录播 (上)" },
      { bvid: "BV1lock00002", title: "【明前奶绿】2026.04.15 午场 录播 (下)" },
    ]);
    const llm2 = createLlmStub({
      matchedWorks: [
        { workId: "w1", episodeEnd: 4, progressNote: null, confidence: 0.95 },
        { workId: "w2", episodeEnd: null, progressNote: null, confidence: 0.92 },
      ],
    });
    await runArchiveSyncOnce({ db: test.db, config: cfg, gateway: gw2, llmClient: llm2, nowImpl: () => NOW_MS + 60_000 }, { skipClips: true, skipAvailability: true });
    const streamRow2 = test.sqlite.prepare("SELECT title, status, auto_published FROM streams WHERE id = ?").get(streamRow1.id) as { title: string; status: string; auto_published: number };
    expect(streamRow2).toEqual({ title: "更新后的标题", status: "published", auto_published: 1 });
    const linkedWorks2 = (test.sqlite.prepare("SELECT work_id FROM stream_works WHERE stream_id = ? ORDER BY work_id").all(streamRow1.id) as Array<{ work_id: string }>).map(r => r.work_id);
    expect(linkedWorks2).toEqual(["w1", "w2"]);

    // 3) Admin manually edits title via PATCH /api/admin/streams/:id -> autoPublished resets to 0 and locks stream
    const patchRes = await app.request(
      `/api/admin/streams/${streamRow1.id}`,
      { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "人工精修标题" }) },
      adminEnv,
    );
    expect(patchRes.status).toBe(200);
    const patchJson = (await patchRes.json()) as { item: { title: string; autoPublished?: boolean } };
    expect(patchJson.item).toMatchObject({ title: "人工精修标题", autoPublished: false });
    expect(test.sqlite.prepare("SELECT auto_published FROM streams WHERE id = ?").get(streamRow1.id)).toEqual({ auto_published: 0 });

    // GET /api/admin/streams?autoPublished=1 should now return empty
    const listAutoAfter = (await (await app.request("/api/admin/streams?autoPublished=1", { method: "GET" }, adminEnv)).json()) as { items: unknown[] };
    expect(listAutoAfter.items).toHaveLength(0);

    // 4) After lock, even if a 3rd video arrives, sync must NOT overwrite title
    test.sqlite.prepare("UPDATE live_sessions SET title = '试图覆盖人工标题' WHERE live_id = 'live-lock'").run();
    const gw3 = createArchiveGateway([
      { bvid: "BV1lock00001", title: "【明前奶绿】2026.04.15 午场 录播 (上)" },
      { bvid: "BV1lock00002", title: "【明前奶绿】2026.04.15 午场 录播 (下)" },
      { bvid: "BV1lock00003", title: "【明前奶绿】2026.04.15 午场 录播 (终)" },
    ]);
    await runArchiveSyncOnce({ db: test.db, config: cfg, gateway: gw3, llmClient: llm2, nowImpl: () => NOW_MS + 120_000 }, { skipClips: true, skipAvailability: true });
    expect(test.sqlite.prepare("SELECT title, status, auto_published FROM streams WHERE id = ?").get(streamRow1.id))
      .toEqual({ title: "人工精修标题", status: "published", auto_published: 0 });

    // 5) Verify status endpoints and work-link endpoints also clear auto_published = 0
    test.sqlite.prepare("UPDATE streams SET auto_published = 1 WHERE id = ?").run(streamRow1.id);
    const statusRes = await app.request(
      `/api/admin/streams/${streamRow1.id}/status`,
      { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "published" }) },
      adminEnv,
    );
    expect(statusRes.status).toBe(200);
    expect(test.sqlite.prepare("SELECT auto_published FROM streams WHERE id = ?").get(streamRow1.id)).toEqual({ auto_published: 0 });

    test.sqlite.prepare("UPDATE streams SET auto_published = 1 WHERE id = ?").run(streamRow1.id);
    const batchRes = await app.request(
      "/api/admin/streams/batch-status",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [streamRow1.id], status: "published" }) },
      adminEnv,
    );
    expect(batchRes.status).toBe(200);
    expect(test.sqlite.prepare("SELECT auto_published FROM streams WHERE id = ?").get(streamRow1.id)).toEqual({ auto_published: 0 });

    test.sqlite.prepare("UPDATE streams SET auto_published = 1 WHERE id = ?").run(streamRow1.id);
    const putWorkRes = await app.request(
      `/api/admin/streams/${streamRow1.id}/works/w1`,
      { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ episodeEnd: 5 }) },
      adminEnv,
    );
    expect(putWorkRes.status).toBe(200);
    expect(test.sqlite.prepare("SELECT auto_published FROM streams WHERE id = ?").get(streamRow1.id)).toEqual({ auto_published: 0 });

    test.sqlite.prepare("UPDATE streams SET auto_published = 1 WHERE id = ?").run(streamRow1.id);
    const delWorkRes = await app.request(
      `/api/admin/streams/${streamRow1.id}/works/w2`,
      { method: "DELETE" },
      adminEnv,
    );
    expect(delWorkRes.status).toBe(200);
    expect(test.sqlite.prepare("SELECT auto_published FROM streams WHERE id = ?").get(streamRow1.id)).toEqual({ auto_published: 0 });
  });
});
