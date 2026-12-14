import { afterEach, beforeEach, describe, expect, it, setSystemTime } from "bun:test";
import { app } from "../src/server/index";
import {
  ArchiveSyncScheduler,
  BiliGatewayClient,
  BiliGatewayRiskControlError,
  OpenAiLlmClient,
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

describe("runArchiveSyncOnce end-to-end with local SQLite", () => {
  it("syncs recordings and checks their availability while skipping disabled clip discovery and checks", async () => {
    seedLiveSession();
    test.sqlite
      .prepare(`INSERT INTO works (id, slug, title, category, status, created_at, updated_at) VALUES ('w1', 'w1', '测试动画', 'anime', 'in_progress', ?, ?)`)
      .run(NOW_ISO, NOW_ISO);
    test.sqlite
      .prepare(`INSERT INTO tracked_ups (uid, name, role, is_active, created_at, updated_at) VALUES ('901', '录播组', 'archiver', 1, ?, ?)`)
      .run(NOW_ISO, NOW_ISO);
    test.sqlite
      .prepare(`INSERT INTO tracked_ups (uid, name, role, is_active, created_at, updated_at) VALUES ('902', '切片组', 'clipper', 1, ?, ?)`)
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
