import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { adminAuditLogs, adminUsers, liveSessions, siteSettings } from "../src/server/db/schema";
import { app } from "../src/server/index";
import { createSessionCookieHeader } from "../src/server/middleware/auth";
import { BiliGatewayClient } from "../src/server/services/archiveSync/biliGatewayClient";
import { saveArchiveSyncSettings } from "../src/server/services/archiveSync/settings";
import {
  resolveEffectiveTrackerOpsConfig,
  saveTrackerOpsConfig,
  setTrackerOpsFetchForTest,
  TRACKER_OPS_SETTINGS_KEY,
} from "../src/server/services/trackerOps";
import { createTestDb } from "./helpers/testDb";

afterEach(() => {
  setTrackerOpsFetchForTest();
});

describe("TrackerOps remote Bili QR login", () => {
  const trackerUrl = "https://tracker.local";
  const adminToken = "test-tracker-admin-token";
  const sessionId = "qr-session-123";
  const expiresAt = "2026-12-09T03:03:00.000Z";
  const account = { uname: "扫码测试账号", mid: 123456, updatedAt: "2026-12-09T03:01:00.000Z" };
  let db: ReturnType<typeof createTestDb>;
  let env: {
    db: typeof db.db;
    sqlite: typeof db.sqlite;
    DEV_BYPASS_ACCESS: string;
    SESSION_SECRET: string;
    ADMIN_OWNER_UIDS: string;
    TRACKER_BASE_URL: string;
    TRACKER_ADMIN_TOKEN: string;
  };

  beforeEach(() => {
    db = createTestDb();
    env = {
      db: db.db,
      sqlite: db.sqlite,
      DEV_BYPASS_ACCESS: "false",
      SESSION_SECRET: "test-tracker-session-secret",
      ADMIN_OWNER_UIDS: "1",
      TRACKER_BASE_URL: trackerUrl,
      TRACKER_ADMIN_TOKEN: adminToken,
    };
  });

  afterEach(() => db.close());

  function request(method: string, path: string, uid: string | null = "1") {
    const headers = new Headers();
    if (uid !== null) {
      const cookie = createSessionCookieHeader({ uid, authMode: "bilibili-qr" }, env).split(";")[0];
      headers.set("Cookie", cookie);
    }
    return app.request(`/api/admin/tracker/bili${path}`, { method, headers }, env);
  }

  function mockUpstream(body: object, status = 200) {
    const calls: Array<{ url: string; method: string; auth: string | null }> = [];
    setTrackerOpsFetchForTest((async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        auth: new Headers(init?.headers).get("Authorization"),
      });
      return Response.json(body, { status });
    }) as typeof fetch);
    return calls;
  }

  it.each([
    { state: "valid", ...account },
    { state: "none" },
    { state: "error", message: "Cookie verification failed" },
  ])("returns the $state auth state using the tracker admin token", async auth => {
    const calls = mockUpstream({ ok: true, ...auth });

    const response = await request("GET", "/auth");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, auth });
    expect(calls).toEqual([
      { url: `${trackerUrl}/api/v1/admin/bili/auth`, method: "GET", auth: `Bearer ${adminToken}` },
    ]);
  });

  it("returns the QR session and audits generation without QR payloads", async () => {
    const session = {
      sessionId,
      url: "https://passport.bilibili.com/qr?key=test-qr-key",
      qrDataUrl: "data:image/svg+xml;base64,PHN2Zy8+",
      qrSvg: "<svg/>",
      expiresAt,
      expiresInSec: 180,
    };
    const calls = mockUpstream({ ok: true, ...session });

    const response = await request("POST", "/qr/generate");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, session });
    expect(calls).toEqual([
      { url: `${trackerUrl}/api/v1/admin/bili/qr/generate`, method: "POST", auth: `Bearer ${adminToken}` },
    ]);
    const logs = await db.db.select().from(adminAuditLogs);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ action: "tracker.bili.qr_generate", targetId: sessionId });
    expect(JSON.parse(logs[0].detailJson ?? "null")).toEqual({ expiresAt });
  });

  it.each([
    { status: "waiting", message: "Waiting for scan", expiresAt, expiresInSec: 180 },
    { status: "scanned", message: "Waiting for confirmation", expiresAt, expiresInSec: 120 },
    { status: "expired", message: "QR code expired" },
    { status: "confirmed", ...account },
  ])("returns the $status poll result and audits only confirmation", async result => {
    const calls = mockUpstream({ ok: true, ...result });

    const response = await request("POST", `/qr/${sessionId}/poll`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, result });
    expect(calls).toEqual([
      { url: `${trackerUrl}/api/v1/admin/bili/qr/${sessionId}/poll`, method: "POST", auth: `Bearer ${adminToken}` },
    ]);
    const logs = await db.db.select().from(adminAuditLogs);
    if (result.status === "confirmed") {
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({ action: "tracker.bili.qr_confirmed", targetId: sessionId });
      expect(JSON.parse(logs[0].detailJson ?? "null")).toEqual(account);
    } else {
      expect(logs).toHaveLength(0);
    }
  });

  it("cancels the QR session and audits cancellation", async () => {
    const calls = mockUpstream({ ok: true, deleted: true });

    const response = await request("DELETE", `/qr/${sessionId}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, deleted: true });
    expect(calls).toEqual([
      { url: `${trackerUrl}/api/v1/admin/bili/qr/${sessionId}`, method: "DELETE", auth: `Bearer ${adminToken}` },
    ]);
    const logs = await db.db.select().from(adminAuditLogs);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ action: "tracker.bili.qr_cancel", targetId: sessionId });
  });

  it.each([
    { method: "POST", path: `/qr/${sessionId}/poll`, status: 404, code: "SESSION_NOT_FOUND", error: "Session not found" },
    { method: "POST", path: `/qr/${sessionId}/poll`, status: 502, code: "AUTH_VERIFY_FAILED", error: "Auth verification failed" },
    { method: "DELETE", path: `/qr/${sessionId}`, status: 404, code: "SESSION_NOT_FOUND", error: "Session not found" },
  ])("forwards $method upstream $status $code without auditing", async ({ method, path, status, code, error }) => {
    const upstream = { ok: false, code, error };
    const calls = mockUpstream(upstream, status);

    const response = await request(method, path);

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(upstream);
    expect(calls).toHaveLength(1);
    expect(await db.db.select().from(adminAuditLogs)).toHaveLength(0);
  });

  it.each([
    { method: "GET", path: "/auth" },
    { method: "POST", path: "/qr/generate" },
    { method: "POST", path: `/qr/${sessionId}/poll` },
    { method: "DELETE", path: `/qr/${sessionId}` },
  ])("denies editors and unauthenticated users for $method $path", async ({ method, path }) => {
    const editorUid = "2";
    db.db.insert(adminUsers).values({
      uid: editorUid,
      name: "Test editor",
      role: "editor",
      isActive: 1,
      createdAt: account.updatedAt,
      updatedAt: account.updatedAt,
    }).run();
    const calls = mockUpstream({ ok: true });

    expect((await request(method, path, editorUid)).status).toBe(403);
    expect((await request(method, path, null)).status).toBe(401);
    expect(calls).toHaveLength(0);
    expect(await db.db.select().from(adminAuditLogs)).toHaveLength(0);
  });
});

describe("Webhook eventMs & BiliGatewayClient 404 hint", () => {
  it("prefers eventMs for live_start and live_update webhooks to preserve exact timestamps on retries", async () => {
    const test = createTestDb();
    try {
      const env = { db: test.db, sqlite: test.sqlite, LIVE_INGEST_TOKEN: "webhook-secret" };
      const startMs = 1_700_000_000_000;
      const updateEventMs = startMs + 120_000;

      const res1 = await app.request(
        "/api/ingest/live-webhook",
        {
          method: "POST",
          headers: { "content-type": "application/json", Authorization: "Bearer webhook-secret" },
          body: JSON.stringify({
            service: "bili-live-tracker",
            event: "live_start",
            eventMs: startMs + 5_000,
            liveId: "bili:25034104:1700000000",
            streamerUid: "2132180406",
            roomId: "25034104",
            title: "初始标题",
            area: "单机游戏",
            parentArea: "网游",
            coverUrl: null,
            startMs,
            stopMs: null,
          }),
        },
        env,
      );
      expect(res1.status).toBe(200);

      const res2 = await app.request(
        "/api/ingest/live-webhook",
        {
          method: "POST",
          headers: { "content-type": "application/json", Authorization: "Bearer webhook-secret" },
          body: JSON.stringify({
            service: "bili-live-tracker",
            event: "live_update",
            eventMs: updateEventMs,
            liveId: "bili:25034104:1700000000",
            streamerUid: "2132180406",
            roomId: "25034104",
            title: "改名后的标题",
            area: "单机游戏",
            parentArea: "网游",
            coverUrl: null,
            startMs,
            stopMs: null,
          }),
        },
        env,
      );
      expect(res2.status).toBe(200);

      const [row] = await test.db.select().from(liveSessions);
      expect(row).toBeDefined();
      expect(row.lastSeenMs).toBe(updateEventMs);
      const history = JSON.parse(row.titleHistoryJson) as Array<{ title: string; at: number }>;
      expect(history).toEqual([
        { title: "初始标题", area: "单机游戏", at: startMs + 5_000 },
        { title: "改名后的标题", area: "单机游戏", at: updateEventMs },
      ]);
    } finally {
      test.close();
    }
  });

  it("throws a clear hint when BiliGatewayClient receives 404 (BILI_GATEWAY_ENABLED disabled)", async () => {
    const client = new BiliGatewayClient({
      baseUrl: "https://tracker.example.com",
      token: "gw-token",
      fetchImpl: (async () => new Response(JSON.stringify({ ok: false, error: "Not found" }), { status: 404 })) as unknown as typeof fetch,
    });
    await expect(client.getStatus()).rejects.toThrow("BILI_GATEWAY_ENABLED");
  });
});

describe("TrackerOps config encryption, remote ops proxy & live sync", () => {
  it("encrypts adminApiToken/publicApiKey in SQLite and falls back to gatewayUrl when trackerUrl is empty", async () => {
    const test = createTestDb();
    try {
      const env = { db: test.db, sqlite: test.sqlite, SESSION_SECRET: "test-session-secret-0123456789" };
      const archiveSync = await saveArchiveSyncSettings(test.db, {
        gatewayUrl: "https://gw.example.com/",
        disableClips: false,
      }, env);
      expect(archiveSync.runtime.disableClips).toBe(true);
      expect(archiveSync.view.disableClips).toBe(true);

      const saved = await saveTrackerOpsConfig(test.db, env, {
        adminApiToken: "super-admin-token-9999",
        publicApiKey: "pub-key-8888",
      });

      expect(saved.runtime.baseUrl).toBe("https://gw.example.com");
      expect(saved.runtime.baseUrlSource).toBe("gateway");
      expect(saved.runtime.adminApiToken).toBe("super-admin-token-9999");
      expect(saved.runtime.publicApiKey).toBe("pub-key-8888");
      expect(saved.view.adminApiToken.source).toBe("db");
      expect(saved.view.adminApiToken.masked).not.toContain("super-admin-token-9999");

      // Ensure plaintext secrets are not stored in SQLite
      const [row] = await test.db.select().from(siteSettings).where(eq(siteSettings.key, TRACKER_OPS_SETTINGS_KEY));
      expect(row.valueJson).not.toContain("super-admin-token-9999");
      expect(row.valueJson).not.toContain("pub-key-8888");

      // Clearing DB secret falls back cleanly
      const cleared = await saveTrackerOpsConfig(test.db, env, { clearAdminApiToken: true });
      expect(cleared.view.adminApiToken.configured).toBe(false);
      const reloaded = await resolveEffectiveTrackerOpsConfig(test.db, env);
      expect(reloaded.runtime.adminApiToken).toBe("");
    } finally {
      test.close();
    }
  });

  it("proxies health, runtime settings, alert channels, sync-lives and sanitizes audit logs", async () => {
    const test = createTestDb();
    try {
      const env = {
        db: test.db,
        sqlite: test.sqlite,
        DEV_BYPASS_ACCESS: "true",
        SESSION_SECRET: "test-session-secret-abcdef",
        TRACKER_BASE_URL: "https://tracker.local",
        TRACKER_ADMIN_TOKEN: "admin-secret-xyz",
        TRACKER_PUBLIC_API_KEY: "public-key-abc",
      };

      const calls: Array<{ url: string; method: string; auth: string | null; body?: string }> = [];
      setTrackerOpsFetchForTest((async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const headers = new Headers(init?.headers);
        calls.push({ url, method, auth: headers.get("Authorization"), body: typeof init?.body === "string" ? init.body : undefined });

        if (url.endsWith("/health")) {
          return new Response(JSON.stringify({
            ok: true,
            service: "bili-live-tracker",
            sqlite: { connected: true },
            poller: { enabledChannels: 1, activeStreams: 0, consecutiveFailures: 0, currentIntervalMs: 45000, lastPollAt: null, lastSuccessAt: null },
            webhooks: { pendingDeliveries: 0, deadLetterDeliveries: 0 },
            biliGateway: { enabled: true, cookieState: "valid", globalCircuitOpen: false, replyCircuitOpen: false, cooldownRemainingSec: 0 },
          }), { status: 200 });
        }

        if (url.includes("/api/v1/channels/2132180406/lives")) {
          return new Response(JSON.stringify({
            ok: true,
            items: [
              {
                liveId: "bili:25034104:1700001000",
                streamerUid: "2132180406",
                roomId: "25034104",
                title: "补拉场次测试",
                area: "独立游戏",
                parentArea: "单机游戏",
                coverUrl: null,
                startMs: 1_700_001_000_000,
                stopMs: 1_700_004_600_000,
                source: "bili_poll",
                titleHistory: [{ title: "补拉场次测试", area: "独立游戏", at: 1_700_001_000_000 }],
              },
            ],
          }), { status: 200 });
        }

        if (url.endsWith("/api/v1/admin/settings") && method === "PATCH") {
          return new Response(JSON.stringify({
            ok: true,
            values: { biliGatewayEnabled: true, pollIntervalMs: 60000, biliGatewayToken: "new-***-tok" },
            defaults: { biliGatewayEnabled: false, pollIntervalMs: 45000, biliGatewayToken: "" },
            overrides: { biliGatewayEnabled: true, pollIntervalMs: 60000 },
            sources: { biliGatewayEnabled: "db", pollIntervalMs: "db", biliGatewayToken: "db" },
          }), { status: 200 });
        }

        if (url.endsWith("/api/v1/admin/alerts/channels") && method === "POST") {
          return new Response(JSON.stringify({
            ok: true,
            item: {
              id: "napcat-ops",
              name: "NapCat 运维群",
              type: "onebot",
              config: { apiUrl: "http://127.0.0.1:3000", targetType: "group", targetId: "123456", hasAccessToken: true, accessTokenMasked: "to...en" },
              categories: ["cookie_expired", "risk_control"],
              enabled: true,
            },
          }), { status: 200 });
        }

        if (url.endsWith("/api/v1/admin/alerts/channels/napcat-ops/test") && method === "POST") {
          return new Response(JSON.stringify({ ok: true, sent: true }), { status: 200 });
        }

        return new Response(JSON.stringify({ ok: false, error: "Unhandled mock" }), { status: 404 });
      }) as unknown as typeof fetch);

      // 1. Health
      const healthRes = await app.request("/api/admin/tracker/health", {}, env);
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toMatchObject({ ok: true, reachable: true, health: { service: "bili-live-tracker" } });

      // 2. Sync lives
      const syncRes = await app.request(
        "/api/admin/tracker/sync-lives",
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ limit: 50 }) },
        env,
      );
      expect(syncRes.status).toBe(200);
      expect(await syncRes.json()).toMatchObject({ ok: true, fetched: 1, imported: 1, updated: 0, skipped: 0 });
      const liveRows = await test.db.select().from(liveSessions);
      expect(liveRows).toHaveLength(1);
      expect(liveRows[0].liveId).toBe("bili:25034104:1700001000");

      // Verify PUBLIC_API_KEY Bearer header was forwarded
      const livesCall = calls.find(c => c.url.includes("/api/v1/channels/"));
      expect(livesCall?.auth).toBe("Bearer public-key-abc");

      // 3. Patch remote runtime settings (includes secret key)
      const patchRes = await app.request(
        "/api/admin/tracker/settings",
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ pollIntervalMs: 60000, biliGatewayToken: "new-secret-gateway-token" }),
        },
        env,
      );
      expect(patchRes.status).toBe(200);

      // 4. Create & test alert channel
      const createAlertRes = await app.request(
        "/api/admin/tracker/alerts/channels",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            id: "napcat-ops",
            name: "NapCat 运维群",
            type: "onebot",
            config: { apiUrl: "http://127.0.0.1:3000", targetType: "group", targetId: "123456", accessToken: "napcat-secret-tok" },
          }),
        },
        env,
      );
      expect(createAlertRes.status).toBe(200);

      const testAlertRes = await app.request("/api/admin/tracker/alerts/channels/napcat-ops/test", { method: "POST" }, env);
      expect(testAlertRes.status).toBe(200);
      expect(await testAlertRes.json()).toMatchObject({ ok: true, sent: true });

      // 5. Verify audit logs recorded & secrets sanitized
      const logs = await test.db.select().from(adminAuditLogs);
      const settingsAudit = logs.find(l => l.action === "tracker.settings.update");
      expect(settingsAudit).toBeDefined();
      expect(settingsAudit?.detailJson).not.toContain("new-secret-gateway-token");
      expect(logs.some(l => l.action === "tracker.lives.sync")).toBe(true);
      expect(logs.some(l => l.action === "tracker.alert_channel.save")).toBe(true);
      expect(logs.some(l => l.action === "tracker.alert_channel.test")).toBe(true);
    } finally {
      test.close();
    }
  });
});
