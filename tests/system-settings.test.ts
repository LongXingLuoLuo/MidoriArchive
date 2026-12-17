import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { siteConfig } from "../src/config/site.config";
import { adminAuditLogs, adminUsers, siteSettings } from "../src/server/db/schema";
import type { AppBindings } from "../src/server/env";
import { app } from "../src/server/index";
import { createSessionCookieHeader } from "../src/server/middleware/auth";
import { resolveEffectiveArchiveSyncSettings } from "../src/server/services/archiveSync/settings";
import { startLivePollScheduler } from "../src/server/services/livePollScheduler";
import { decryptSecretValue } from "../src/server/services/secretCrypto";
import { getAboutPageConfig } from "../src/server/services/siteSettings";
import { setWorkArtworkFetcherForTest } from "../src/server/services/workArtwork";
import { setWorkLookupFetcherForTest } from "../src/server/services/workLookup";
import type { SiteProfileConfig } from "../src/shared/types";
import { createTestDb } from "./helpers/testDb";

const credentials = {
  tmdbApiToken: "tmdb-database-1234",
  igdbClientId: "igdb-client-db-2345",
  igdbClientSecret: "igdb-secret-db-3456",
  steamGridDbApiKey: "steamgrid-db-4567",
};
const profile: SiteProfileConfig = {
  name: "测试档案站", subtitle: "测试副标题", streamerName: "测试主播",
  streamerUid: "123", streamerRoomId: "456", defaultTheme: "dark",
  disclaimer: "测试声明", repositoryUrl: "https://example.test/archive",
};
const dbWebhookToken = "webhook-db-token-5678";
const dbTurnstileSecret = "turnstile-db-secret-6789";
const env = {
  NODE_ENV: "test", DEV_BYPASS_ACCESS: "false",
  ADMIN_OWNER_UIDS: "1", SESSION_SECRET: "system-settings-test-session-secret",
  TMDB_API_TOKEN: "tmdb-environment-9876", IGDB_CLIENT_ID: "", IGDB_CLIENT_SECRET: "",
  STEAMGRIDDB_API_KEY: "", LIVE_INGEST_TOKEN: "webhook-env-token-8765",
  TURNSTILE_SITE_KEY: "turnstile-env-site", TURNSTILE_SECRET_KEY: "turnstile-env-secret-7654",
  SUGGESTION_ALLOW_MATH_FALLBACK: "false", ENABLE_LIVE_POLL_CRON: "true",
  IMAGE_CACHE_MAX_MB: "128",
};

afterEach(() => {
  setWorkLookupFetcherForTest();
  setWorkArtworkFetcherForTest();
});

function setup(overrides: Partial<AppBindings> = {}) {
  const test = createTestDb();
  const bindings = { ...env, db: test.db, sqlite: test.sqlite, ...overrides };
  const timestamp = new Date().toISOString();
  test.db.insert(adminUsers).values({
    uid: "2", name: "editor", role: "editor", isActive: 1, createdAt: timestamp, updatedAt: timestamp,
  }).run();
  const session = (uid: string) => createSessionCookieHeader({ uid, authMode: "bilibili-qr" }, bindings).split(";")[0];
  const cookies = { owner: session("1"), editor: session("2") };
  const admin = (method: string, path: string, value?: unknown, role: keyof typeof cookies = "owner") =>
    app.request(`/api/admin/${path}`, {
      method, headers: { Cookie: cookies[role], "content-type": "application/json" },
      body: value === undefined ? undefined : JSON.stringify(value),
    }, bindings);
  const auditRows = () => test.db.select().from(adminAuditLogs).all();
  const writeSetting = async (method: string, path: string, value?: unknown) => {
    const before = auditRows().map(row => row.id);
    const response = await admin(method, `settings/${path}`, value);
    expect(response.status).toBe(200);
    const rows = auditRows().filter(row => !before.includes(row.id));
    const action = method === "DELETE" ? "reset" : method === "POST" ? "prune" : "update";
    expect(rows).toEqual([expect.objectContaining({
      actorUid: "1", actorRole: "owner", targetType: "settings",
      targetId: path === "image-cache/prune" ? "image-cache" : path,
      action: `settings.${action}`, targetLabel: expect.stringMatching(/\S/),
    })]);
    const data = await response.json();
    for (const secret of [...Object.values(credentials), dbWebhookToken, dbTurnstileSecret,
      env.TMDB_API_TOKEN, env.LIVE_INGEST_TOKEN, env.TURNSTILE_SECRET_KEY]) {
      expect(JSON.stringify(rows)).not.toContain(secret);
      expect(JSON.stringify(data)).not.toContain(secret);
    }
    return data;
  };
  function expectEncrypted(key: string, values: Record<string, string>) {
    const row = test.db.select().from(siteSettings).where(eq(siteSettings.key, key)).get();
    const stored = JSON.parse(row!.valueJson);
    for (const [field, secret] of Object.entries(values)) {
      expect(row!.valueJson).not.toContain(secret);
      expect(decryptSecretValue(stored[`${field}Enc`], bindings)).toBe(secret);
    }
  }
  return { ...test, bindings, admin, auditRows, writeSetting, expectEncrypted };
}

it("requires an owner for every system settings route", async () => {
  const test = setup();
  try {
    for (const [method, path, value] of [
      ["GET", "work-lookup/secrets"], ["PUT", "work-lookup/secrets", credentials],
      ["GET", "runtime-ops"], ["PUT", "runtime-ops", { liveIngestToken: dbWebhookToken }],
      ["GET", "image-cache/stats"], ["POST", "image-cache/prune", { mode: "all" }],
      ["GET", "site-profile"], ["PUT", "site-profile", profile], ["DELETE", "site-profile"],
      ["GET", "recap-records"], ["PUT", "recap-records", { dayCutoffHour: 8, mergeGapMin: 60 }], ["DELETE", "recap-records"],
    ] as const) {
      expect({ method, path, status: (await test.admin(method, `settings/${path}`, value, "editor")).status })
        .toEqual({ method, path, status: 403 });
      if (method === "GET") expect((await test.admin(method, `settings/${path}`)).status).toBe(200);
    }
    expect(test.auditRows()).toEqual([]);
    expect(test.db.select().from(siteSettings).all()).toEqual([]);
  } finally { test.close(); }
});

it("validates, saves, audits and resets recap records settings", async () => {
  const test = setup();
  const path = "settings/recap-records";
  const defaults = { ok: true, config: { dayCutoffHour: 8, mergeGapMin: 60 }, customized: false, updatedAt: null };
  const read = async () => (await test.admin("GET", path)).json();
  try {
    expect(await read()).toEqual(defaults);
    for (const config of [{ dayCutoffHour: 0, mergeGapMin: 0 }, { dayCutoffHour: 12, mergeGapMin: 360 }]) {
      const saved = await test.writeSetting("PUT", "recap-records", config);
      expect(saved).toEqual({ ok: true, config, customized: true, updatedAt: expect.any(String) });
      expect(await read()).toEqual(saved);
      const row = test.db.select().from(siteSettings).where(eq(siteSettings.key, "recap_records_config")).get();
      expect(JSON.parse(row!.valueJson)).toEqual(config);
    }

    const saved = await read();
    for (const [key, values] of [
      ["dayCutoffHour", [-1, 13, 8.5, "8"]],
      ["mergeGapMin", [-1, 361, 60.5, "60"]],
    ] as const) {
      for (const value of values) {
        const response = await test.admin("PUT", path, { ...defaults.config, [key]: value });
        expect(response.status).toBe(400);
      }
    }
    expect(await read()).toEqual(saved);
    expect(test.auditRows()).toHaveLength(2);
    expect(await test.writeSetting("DELETE", "recap-records")).toEqual(defaults);
    expect(await read()).toEqual(defaults);
    expect(test.db.select().from(siteSettings).where(eq(siteSettings.key, "recap_records_config")).get()).toBeUndefined();
    expect(test.auditRows().map(row => row.targetLabel)).toEqual(Array(3).fill("年度回顾统计口径设置"));
  } finally { test.close(); }
});

it("encrypts and masks work credentials, applies them to lookup, artwork and archive sync, and restores env fallback", async () => {
  const test = setup();
  const path = "work-lookup/secrets";
  const envView = { configured: true, source: "env", masked: "tmd****9876" };
  const none = { configured: false, source: "none", masked: null };
  const fallbackView = { tmdbApiToken: envView, igdbClientId: none, igdbClientSecret: none, steamGridDbApiKey: none };
  try {
    expect(await (await test.admin("GET", `settings/${path}`)).json()).toMatchObject({ ...fallbackView, updatedAt: null });
    const saved = await test.writeSetting("PUT", path, credentials);
    const dbView = {
      tmdbApiToken: { configured: true, source: "db", masked: "tmd****1234" },
      igdbClientId: { configured: true, source: "db", masked: "igd****2345" },
      igdbClientSecret: { configured: true, source: "db", masked: "igd****3456" },
      steamGridDbApiKey: { configured: true, source: "db", masked: "ste****4567" },
    };
    expect(saved).toMatchObject(dbView);
    expect(await (await test.admin("GET", `settings/${path}`)).json()).toMatchObject(dbView);
    test.expectEncrypted("work_lookup_secrets", credentials);

    const { tmdbApiToken: tmdbToken, ...gameCredentials } = credentials;
    expect((await resolveEffectiveArchiveSyncSettings(test.db, test.bindings)).runtime)
      .toMatchObject({ tmdbToken, ...gameCredentials });
    const calls: Array<{ host: string; authorization: string | null; clientId: string | null; body: string }> = [];
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      calls.push({
        host: url.hostname, authorization: headers.get("Authorization"), clientId: headers.get("Client-ID"),
        body: String(init?.body ?? ""),
      });
      if (url.hostname === "id.twitch.tv") return Response.json({ access_token: "mock-igdb-token", expires_in: 0 });
      if (url.hostname === "api.igdb.com") return Response.json([{ id: 8, name: "Fixture Game" }]);
      if (url.pathname.includes("/search/autocomplete/")) return Response.json({ data: [{ id: 8 }] });
      if (url.pathname.includes("/heroes/")) return Response.json({ data: [{ url: "https://cdn.steamgriddb.com/hero.jpg" }] });
      if (url.hostname === "api.themoviedb.org") return Response.json({ results: [{ id: 7, title: "Fixture Movie" }] });
      return Response.json({});
    }) as typeof fetch;
    setWorkLookupFetcherForTest(fetcher);
    setWorkArtworkFetcherForTest(fetcher);
    const movieLookup = async (token: string) => {
      calls.length = 0;
      const response = await test.admin("GET", "works/lookup?q=Fixture%20Movie&category=movie");
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ tmdbConfigured: true, items: expect.arrayContaining([
        expect.objectContaining({ externalRef: "tmdb:movie:7" }),
      ]) });
      expect(calls.filter(call => call.host === "api.themoviedb.org").map(call => call.authorization)).toEqual([`Bearer ${token}`]);
    };
    await movieLookup(tmdbToken);

    const expectGameCredentials = () => {
      expect(calls).toEqual(expect.arrayContaining([
        expect.objectContaining({ host: "id.twitch.tv", body: expect.stringContaining(
          `client_id=${credentials.igdbClientId}&client_secret=${credentials.igdbClientSecret}`,
        ) }),
        expect.objectContaining({ host: "api.igdb.com", clientId: credentials.igdbClientId, authorization: "Bearer mock-igdb-token" }),
        expect.objectContaining({ host: "www.steamgriddb.com", authorization: `Bearer ${credentials.steamGridDbApiKey}` }),
      ]));
    };
    calls.length = 0;
    const lookup = await test.admin("GET", "works/lookup?q=Fixture%20Game&category=game");
    expect(lookup.status).toBe(200);
    expect(await lookup.json()).toMatchObject({ items: expect.arrayContaining([
      expect.objectContaining({ externalRef: "igdb:8", coverUrl: "https://cdn.steamgriddb.com/hero.jpg" }),
    ]) });
    expectGameCredentials();

    const work = await test.admin("POST", "works", { title: "Fixture Game", category: "game", externalRef: "igdb:8" });
    expect(work.status).toBe(201);
    const { item } = await work.json();
    calls.length = 0;
    const artwork = await test.admin("GET", `works/${item.id}/artwork`);
    expect(artwork.status).toBe(200);
    expect(await artwork.json()).toMatchObject({ item: { landscapes: expect.arrayContaining([
      expect.objectContaining({ url: "https://cdn.steamgriddb.com/hero.jpg" }),
    ]) } });
    expectGameCredentials();

    expect(await test.writeSetting("PUT", path, {
      clearTmdbApiToken: true, clearIgdbClientId: true, clearIgdbClientSecret: true, clearSteamGridDbApiKey: true,
    })).toMatchObject(fallbackView);
    expect((await resolveEffectiveArchiveSyncSettings(test.db, test.bindings)).runtime).toMatchObject({
      tmdbToken: env.TMDB_API_TOKEN, igdbClientId: null, igdbClientSecret: null, steamGridDbApiKey: null,
    });
    await movieLookup(env.TMDB_API_TOKEN);
  } finally { test.close(); }
});

it("rotates the live webhook token immediately and restores the env token when cleared", async () => {
  const test = setup();
  const startMs = 1_700_000_000_000;
  const webhook = (token: string) => app.request("/api/ingest/live-webhook", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      service: "bili-live-tracker", event: "live_start", eventMs: startMs, startMs,
      streamerUid: siteConfig.streamerUid, roomId: siteConfig.streamerRoomId, title: "Token rotation fixture",
    }),
  }, test.bindings);
  try {
    expect((await webhook(env.LIVE_INGEST_TOKEN)).status).toBe(200);
    const saved = await test.writeSetting("PUT", "runtime-ops", { liveIngestToken: dbWebhookToken });
    expect(saved.liveIngestToken).toEqual({ configured: true, source: "db", masked: "web****5678" });
    test.expectEncrypted("runtime_ops_config", { liveIngestToken: dbWebhookToken });
    expect((await webhook(dbWebhookToken)).status).toBe(200);
    expect((await webhook(env.LIVE_INGEST_TOKEN)).status).toBe(401);
    const cleared = await test.writeSetting("PUT", "runtime-ops", { clearLiveIngestToken: true });
    expect(cleared.liveIngestToken).toEqual({ configured: true, source: "env", masked: "web****8765" });
    expect((await webhook(dbWebhookToken)).status).toBe(401);
    expect((await webhook(env.LIVE_INGEST_TOKEN)).status).toBe(200);
  } finally { test.close(); }
});

it("starts, reschedules and stops the live poll timer on reload", () => {
  const test = createTestDb();
  const poll = mock(async () => {});
  const set = spyOn(globalThis, "setInterval");
  const clear = spyOn(globalThis, "clearInterval");
  const scheduler = startLivePollScheduler(test.db, { enabled: false, intervalMs: 30_000, poll });
  try {
    expect(set).not.toHaveBeenCalled();
    scheduler.reload({ enabled: true, intervalMs: 30_000 });
    expect(set).toHaveBeenCalledWith(expect.any(Function), 30_000);
    const first = set.mock.results[0].value;
    scheduler.reload({ enabled: true, intervalMs: 60_000 });
    expect(clear).toHaveBeenCalledWith(first);
    expect(set).toHaveBeenLastCalledWith(expect.any(Function), 60_000);
    expect(scheduler.getStatus()).toEqual({ enabled: true, intervalMs: 60_000, running: false });
    const second = set.mock.results[1].value;
    scheduler.reload({ enabled: true, intervalMs: 60_000 });
    expect(set).toHaveBeenCalledTimes(2);
    scheduler.reload({ enabled: false, intervalMs: 60_000 });
    expect(clear).toHaveBeenCalledTimes(2);
    expect(clear).toHaveBeenLastCalledWith(second);
    expect(scheduler.getStatus()).toEqual({ enabled: false, intervalMs: 60_000, running: false });
  } finally {
    scheduler.stop();
    set.mockRestore();
    clear.mockRestore();
    test.close();
  }
});

it("reloads the injected live poll scheduler with saved and reset runtime values", async () => {
  const reload = mock(() => {});
  const test = setup({ livePollScheduler: {
    reload, stop: () => {}, runOnce: async () => false,
    getStatus: () => ({ enabled: true, intervalMs: 120_000, running: false }),
  } });
  try {
    expect(await test.writeSetting("PUT", "runtime-ops", { livePollEnabled: false, livePollIntervalMs: 45_000 }))
      .toMatchObject({ livePollEnabled: false, livePollIntervalMs: 45_000, livePollEnabledSource: "db", livePollIntervalSource: "db" });
    expect(await test.writeSetting("PUT", "runtime-ops", { resetLivePollEnabled: true, resetLivePollIntervalMs: true }))
      .toMatchObject({ livePollEnabled: true, livePollIntervalMs: 120_000, livePollEnabledSource: "env", livePollIntervalSource: "default" });
    expect(reload.mock.calls).toEqual([[{ enabled: false, intervalMs: 45_000 }], [{ enabled: true, intervalMs: 120_000 }]]);
  } finally { test.close(); }
});

it("updates Turnstile and the feedback math challenge immediately and falls back to env", async () => {
  const test = setup();
  const challenge = async () => {
    const response = await app.request("/api/suggestions/challenge", undefined, test.bindings);
    expect(response.status).toBe(200);
    return response.json();
  };
  const envChallenge = { turnstileSiteKey: env.TURNSTILE_SITE_KEY, mathChallenge: null };
  const turnstileSiteKey = "turnstile-db-site";
  try {
    expect(await challenge()).toEqual(envChallenge);
    expect(await test.writeSetting("PUT", "runtime-ops", {
      turnstileSiteKey, turnstileSecretKey: dbTurnstileSecret, suggestionAllowMathFallback: true,
    })).toMatchObject({
      turnstileSiteKey, turnstileSiteKeySource: "db",
      turnstileSecretKey: { configured: true, source: "db", masked: "tur****6789" },
      suggestionAllowMathFallback: true, suggestionAllowMathFallbackSource: "db",
    });
    test.expectEncrypted("runtime_ops_config", { turnstileSecretKey: dbTurnstileSecret });
    expect(await challenge()).toEqual({
      turnstileSiteKey, mathChallenge: { prompt: expect.stringMatching(/= \?$/), token: expect.stringMatching(/\S/) },
    });
    await test.writeSetting("PUT", "runtime-ops", { suggestionAllowMathFallback: false });
    expect(await challenge()).toEqual({ turnstileSiteKey, mathChallenge: null });
    expect(await test.writeSetting("PUT", "runtime-ops", {
      clearTurnstileSiteKey: true, clearTurnstileSecretKey: true, resetSuggestionAllowMathFallback: true,
    })).toMatchObject({
      turnstileSiteKey: env.TURNSTILE_SITE_KEY, turnstileSiteKeySource: "env",
      turnstileSecretKey: { configured: true, source: "env", masked: "tur****7654" },
      suggestionAllowMathFallback: false, suggestionAllowMathFallbackSource: "env",
    });
    expect(await challenge()).toEqual(envChallenge);
  } finally { test.close(); }
});

it("rejects incomplete Turnstile credentials and accepts saving and clearing a complete pair", async () => {
  const test = setup({ TURNSTILE_SITE_KEY: "", TURNSTILE_SECRET_KEY: "" });
  const turnstileSiteKey = "turnstile-db-site";
  const turnstileSecretKey = dbTurnstileSecret;
  const message = "Turnstile Site Key 与 Secret Key 必须成对配置或同时清空";
  try {
    const rejectPatch = async (patch: object) => {
      const settings = test.db.select().from(siteSettings).all();
      const audits = test.auditRows();
      const response = await test.admin("PUT", "settings/runtime-ops", patch);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ ok: false, error: message });
      expect(test.db.select().from(siteSettings).all()).toEqual(settings);
      expect(test.auditRows()).toEqual(audits);
    };
    await rejectPatch({ turnstileSiteKey });
    await rejectPatch({ turnstileSecretKey });
    expect(await test.writeSetting("PUT", "runtime-ops", { turnstileSiteKey, turnstileSecretKey }))
      .toMatchObject({ turnstileSiteKey, turnstileSecretKey: { configured: true, source: "db" } });
    await rejectPatch({ clearTurnstileSecretKey: true });
    await rejectPatch({ clearTurnstileSiteKey: true });
    expect(await test.writeSetting("PUT", "runtime-ops", { clearTurnstileSiteKey: true, clearTurnstileSecretKey: true }))
      .toMatchObject({ turnstileSiteKey: "", turnstileSiteKeySource: "none", turnstileSecretKey: { configured: false, source: "none" } });
  } finally { test.close(); }
});

it("rolls back settings changes when audit insertion fails", async () => {
  const reload = mock(() => {});
  const test = setup({ livePollScheduler: {
    reload, stop: () => {}, runOnce: async () => false,
    getStatus: () => ({ enabled: true, intervalMs: 120_000, running: false }),
  } });
  try {
    await test.writeSetting("PUT", "site-profile", profile);
    const settings = test.db.select().from(siteSettings).all();
    const audits = test.auditRows();
    test.sqlite.exec(`
      CREATE TRIGGER reject_settings_audit BEFORE INSERT ON admin_audit_logs
      BEGIN SELECT RAISE(ABORT, 'audit write blocked'); END;
    `);
    for (const [method, path, value] of [
      ["PUT", "work-lookup/secrets", credentials],
      ["PUT", "runtime-ops", { livePollEnabled: false }],
      ["PUT", "site-profile", { ...profile, name: "未提交的站点名称" }],
      ["DELETE", "site-profile", undefined],
    ] as const) {
      expect((await test.admin(method, `settings/${path}`, value)).status).toBe(500);
      expect(test.db.select().from(siteSettings).all()).toEqual(settings);
      expect(test.auditRows()).toEqual(audits);
    }
    expect(reload).not.toHaveBeenCalled();
  } finally { test.close(); }
});

it("reports cache stats, applies a changed limit and prunes complete cache entries", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "midori-system-settings-"));
  const test = setup({ DATA_DIR: dataDir });
  const cacheDir = join(dataDir, "image-cache");
  const mb = 1024 * 1024;
  const stats = async () => {
    const response = await test.admin("GET", "settings/image-cache/stats");
    expect(response.status).toBe(200);
    return response.json();
  };
  try {
    await mkdir(cacheDir);
    const keys = ["a".repeat(64), "b".repeat(64)];
    const metadata = keys.map((_, index) => JSON.stringify({ lastAccessedMs: index + 1 }));
    const entryBytes = 40 * mb + Buffer.byteLength(metadata[0]);
    for (const [index, key] of keys.entries()) {
      const binary = join(cacheDir, `${key}.bin`);
      await writeFile(binary, "");
      await truncate(binary, 40 * mb);
      await writeFile(join(cacheDir, `${key}.json`), metadata[index]);
    }
    await writeFile(join(cacheDir, "unrelated.txt"), "preserve");
    expect(await stats()).toEqual({ ok: true, fileCount: 4, totalBytes: 2 * entryBytes, maxBytes: 128 * mb, maxMb: 128 });
    await test.writeSetting("PUT", "runtime-ops", { imageCacheMaxMb: 64 });
    expect(await stats()).toMatchObject({ fileCount: 4, maxBytes: 64 * mb, maxMb: 64 });
    expect(await test.writeSetting("POST", "image-cache/prune", { mode: "limit" })).toEqual({
      ok: true, mode: "limit", removedFiles: 2, freedBytes: entryBytes,
      stats: { fileCount: 2, totalBytes: entryBytes, maxBytes: 64 * mb, maxMb: 64 },
    });
    expect((await readdir(cacheDir)).sort()).toEqual([`${keys[1]}.bin`, `${keys[1]}.json`, "unrelated.txt"]);
    expect(await test.writeSetting("POST", "image-cache/prune", { mode: "all" })).toEqual({
      ok: true, mode: "all", removedFiles: 2, freedBytes: entryBytes,
      stats: { fileCount: 0, totalBytes: 0, maxBytes: 64 * mb, maxMb: 64 },
    });
    expect(await readdir(cacheDir)).toEqual(["unrelated.txt"]);
  } finally {
    test.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

it("publishes updated site identity, inherits it in the default about page and restores site defaults", async () => {
  const test = setup();
  const path = "settings/site-profile";
  const defaults = {
    name: siteConfig.name, subtitle: siteConfig.subtitle, streamerName: siteConfig.streamerName,
    streamerUid: siteConfig.streamerUid, streamerRoomId: siteConfig.streamerRoomId, defaultTheme: siteConfig.defaultTheme,
    disclaimer: siteConfig.disclaimer, repositoryUrl: siteConfig.repositoryUrl,
  };
  const checkIdentity = async (config: SiteProfileConfig, customized: boolean) => {
    const response = await test.admin("GET", path);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, config, customized, updatedAt: customized ? expect.any(String) : null });
    const meta = await app.request("/api/public/meta", undefined, test.bindings);
    expect(meta.status).toBe(200);
    expect(await meta.json()).toEqual({
      ...config,
      timezone: siteConfig.timezone,
      phase: siteConfig.phase,
      recapEntry: {
        visibilityMode: "window",
        windowStart: "12-15",
        windowEnd: "01-15",
        isEntryVisible: false,
        defaultYear: expect.any(Number),
        availableYears: [],
      },
    });
    expect(await getAboutPageConfig(test.db)).toMatchObject({
      customized: false, updatedAt: null,
      config: {
        pageTitle: config.name, pageSubtitle: config.subtitle, streamerName: config.streamerName,
        streamerUid: config.streamerUid, streamerRoomId: config.streamerRoomId,
        disclaimer: config.disclaimer, repositoryUrl: config.repositoryUrl,
        introBody: expect.stringContaining(`「${config.streamerName}」`),
      },
    });
  };
  try {
    await checkIdentity(defaults, false);
    expect((await test.admin("PUT", path, { ...profile, streamerUid: "invalid" })).status).toBe(400);
    expect(test.auditRows()).toEqual([]);
    expect(await test.writeSetting("PUT", "site-profile", profile)).toMatchObject({ config: profile, customized: true });
    await checkIdentity(profile, true);
    expect(await test.writeSetting("DELETE", "site-profile")).toEqual({ ok: true, config: defaults, customized: false, updatedAt: null });
    await checkIdentity(defaults, false);
    const { config } = await getAboutPageConfig(test.db);
    const introBody = "自定义简介";
    expect((await test.admin("PUT", "settings/about-page", { ...config, introBody })).status).toBe(200);
    await test.writeSetting("PUT", "site-profile", profile);
    expect(await getAboutPageConfig(test.db)).toMatchObject({ config: { introBody } });
  } finally { test.close(); }
});
