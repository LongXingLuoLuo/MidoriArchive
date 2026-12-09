import { eq } from "drizzle-orm";
import { z } from "zod";
import { getSiteProfileConfig } from "./systemSettings";
import type { DbClient } from "../db";
import { siteSettings } from "../db/schema";
import type { AppBindings } from "../env";
import {
  decryptSecretValue,
  encryptSecretValue,
  resolveEffectiveArchiveSyncSettings,
  type SecretFieldView,
} from "./archiveSync/settings";
import { upsertLiveSessions } from "./liveSessions";

export const TRACKER_OPS_SETTINGS_KEY = "tracker_ops_config";

export interface StoredTrackerOpsConfig {
  trackerUrl?: string;
  adminApiTokenEnc?: string | null;
  publicApiKeyEnc?: string | null;
}

export interface TrackerOpsRuntimeConfig {
  baseUrl: string;
  baseUrlSource: "custom" | "env" | "gateway" | "none";
  adminApiToken: string;
  publicApiKey: string;
}

export interface TrackerOpsConfigView {
  trackerUrl: string;
  effectiveBaseUrl: string;
  baseUrlSource: "custom" | "env" | "gateway" | "none";
  adminApiToken: SecretFieldView;
  publicApiKey: SecretFieldView;
  updatedAt: string | null;
}

export const trackerOpsConfigPatchSchema = z.object({
  trackerUrl: z.string().trim().max(500).optional(),
  adminApiToken: z.string().trim().max(500).optional(),
  clearAdminApiToken: z.boolean().optional(),
  publicApiKey: z.string().trim().max(500).optional(),
  clearPublicApiKey: z.boolean().optional(),
}).strict();

export type TrackerOpsConfigPatch = z.infer<typeof trackerOpsConfigPatchSchema>;

export const trackerSyncLivesSchema = z.object({
  uid: z.string().trim().regex(/^\d+$/).optional(),
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.number().int().min(1).max(200).optional(),
  includeShort: z.boolean().optional(),
  includeActive: z.boolean().optional(),
}).strict();

export type TrackerSyncLivesInput = z.infer<typeof trackerSyncLivesSchema>;

export interface TrackerHealthResponse {
  ok: boolean;
  service?: string;
  timestamp?: string;
  sqlite?: { connected: boolean; error?: string };
  poller?: {
    lastPollAt: string | null;
    lastSuccessAt: string | null;
    consecutiveFailures: number;
    currentIntervalMs: number;
    enabledChannels: number;
    activeStreams: number;
  };
  webhooks?: {
    pendingDeliveries: number;
    deadLetterDeliveries: number;
  };
  biliGateway?: {
    enabled: boolean;
    cookieState: string;
    globalCircuitOpen: boolean;
    replyCircuitOpen: boolean;
    cooldownRemainingSec: number;
  };
}

export interface TrackerRuntimeSettingsSnapshot {
  ok?: boolean;
  values: Record<string, unknown>;
  defaults: Record<string, unknown>;
  overrides: Record<string, unknown>;
  sources: Record<string, "db" | "env">;
  secretStatus?: {
    hasPublicApiKey: boolean;
    hasBiliGatewayToken: boolean;
  };
}

export interface TrackerAlertChannelDto {
  id: string;
  name: string;
  type: "smtp" | "onebot" | "webhook";
  config: Record<string, unknown> | null;
  categories: Array<"cookie_expired" | "risk_control">;
  enabled: boolean;
  invalid?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface TrackerAlertChannelsResponse {
  ok?: boolean;
  items: TrackerAlertChannelDto[];
  envSmtpFallback?: {
    configured: boolean;
    active: boolean;
    host?: string | null;
    to?: string | null;
  };
}

export type TrackerBiliCookieState = "valid" | "expired" | "none" | "error";

export interface TrackerBiliAuthStatus {
  state: TrackerBiliCookieState;
  uname?: string;
  mid?: number;
  updatedAt?: string;
  message?: string;
}

export interface TrackerBiliQrSession {
  sessionId: string;
  url: string;
  qrDataUrl: string;
  qrSvg: string;
  expiresAt: string;
  expiresInSec: number;
}

export type TrackerBiliQrPollResult =
  | { status: "waiting" | "scanned"; message: string; expiresAt: string; expiresInSec: number }
  | { status: "expired"; message: string }
  | { status: "confirmed"; uname?: string; mid?: number; updatedAt: string };

export class TrackerOpsError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly upstreamCode?: string,
  ) {
    super(message);
    this.name = "TrackerOpsError";
  }
}

let testFetchImpl: typeof fetch | undefined;
export function setTrackerOpsFetchForTest(fetcher?: typeof fetch) {
  testFetchImpl = fetcher;
}

function maskSecret(value: string): string {
  const s = value.trim();
  if (!s) return "";
  if (s.length <= 8) return "*".repeat(s.length);
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

function buildSecretView(dbPlain: string | null, envPlain: string): SecretFieldView {
  if (dbPlain) {
    return { configured: true, source: "db", masked: maskSecret(dbPlain) };
  }
  if (envPlain) {
    return { configured: true, source: "env", masked: maskSecret(envPlain) };
  }
  return { configured: false, source: "none", masked: null };
}

async function readStoredTrackerOpsConfig(db: DbClient): Promise<{ stored: StoredTrackerOpsConfig; updatedAt: string | null }> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, TRACKER_OPS_SETTINGS_KEY));
  if (!row) return { stored: {}, updatedAt: null };
  try {
    const parsed = JSON.parse(row.valueJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { stored: parsed as StoredTrackerOpsConfig, updatedAt: row.updatedAt };
    }
  } catch {
    // Ignore corrupted JSON and fall back to defaults
  }
  return { stored: {}, updatedAt: row.updatedAt };
}

export async function resolveEffectiveTrackerOpsConfig(
  db: DbClient,
  env: Partial<AppBindings>,
): Promise<{ runtime: TrackerOpsRuntimeConfig; view: TrackerOpsConfigView }> {
  const [{ stored, updatedAt }, archiveSettings] = await Promise.all([
    readStoredTrackerOpsConfig(db),
    resolveEffectiveArchiveSyncSettings(db, env),
  ]);

  const customUrl = typeof stored.trackerUrl === "string" ? normalizeBaseUrl(stored.trackerUrl) : "";
  const envUrl = normalizeBaseUrl(env.TRACKER_BASE_URL ?? process.env.TRACKER_BASE_URL ?? "");
  const gatewayUrl = normalizeBaseUrl(archiveSettings.runtime.gatewayUrl);

  let effectiveBaseUrl = "";
  let baseUrlSource: TrackerOpsRuntimeConfig["baseUrlSource"] = "none";
  if (customUrl) {
    effectiveBaseUrl = customUrl;
    baseUrlSource = "custom";
  } else if (envUrl) {
    effectiveBaseUrl = envUrl;
    baseUrlSource = "env";
  } else if (gatewayUrl) {
    effectiveBaseUrl = gatewayUrl;
    baseUrlSource = "gateway";
  }

  const dbAdminToken = decryptSecretValue(stored.adminApiTokenEnc, env);
  const envAdminToken = (env.TRACKER_ADMIN_TOKEN ?? process.env.TRACKER_ADMIN_TOKEN ?? "").trim();
  const dbPublicKey = decryptSecretValue(stored.publicApiKeyEnc, env);
  const envPublicKey = (env.TRACKER_PUBLIC_API_KEY ?? process.env.TRACKER_PUBLIC_API_KEY ?? "").trim();

  const runtime: TrackerOpsRuntimeConfig = {
    baseUrl: effectiveBaseUrl,
    baseUrlSource,
    adminApiToken: dbAdminToken || envAdminToken,
    publicApiKey: dbPublicKey || envPublicKey,
  };

  const view: TrackerOpsConfigView = {
    trackerUrl: customUrl,
    effectiveBaseUrl,
    baseUrlSource,
    adminApiToken: buildSecretView(dbAdminToken, envAdminToken),
    publicApiKey: buildSecretView(dbPublicKey, envPublicKey),
    updatedAt,
  };

  return { runtime, view };
}

export async function saveTrackerOpsConfig(
  db: DbClient,
  env: Partial<AppBindings>,
  patch: TrackerOpsConfigPatch,
): Promise<{ runtime: TrackerOpsRuntimeConfig; view: TrackerOpsConfigView }> {
  const { stored } = await readStoredTrackerOpsConfig(db);
  const next: StoredTrackerOpsConfig = { ...stored };

  if (patch.trackerUrl !== undefined) {
    next.trackerUrl = normalizeBaseUrl(patch.trackerUrl);
  }
  if (patch.clearAdminApiToken) {
    next.adminApiTokenEnc = null;
  } else if (patch.adminApiToken !== undefined && patch.adminApiToken.trim()) {
    next.adminApiTokenEnc = encryptSecretValue(patch.adminApiToken.trim(), env);
  }

  if (patch.clearPublicApiKey) {
    next.publicApiKeyEnc = null;
  } else if (patch.publicApiKey !== undefined && patch.publicApiKey.trim()) {
    next.publicApiKeyEnc = encryptSecretValue(patch.publicApiKey.trim(), env);
  }

  const now = new Date().toISOString();
  const valueJson = JSON.stringify(next);
  await db
    .insert(siteSettings)
    .values({ key: TRACKER_OPS_SETTINGS_KEY, valueJson, updatedAt: now })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { valueJson, updatedAt: now },
    });

  return resolveEffectiveTrackerOpsConfig(db, env);
}

export class TrackerOpsClient {
  private readonly baseUrl: string;
  private readonly adminApiToken: string;
  private readonly publicApiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: {
    baseUrl: string;
    adminApiToken?: string;
    publicApiKey?: string;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  }) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.adminApiToken = (options.adminApiToken ?? "").trim();
    this.publicApiKey = (options.publicApiKey ?? "").trim();
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchImpl = options.fetchImpl ?? testFetchImpl ?? fetch;
  }

  private assertBaseUrl(): void {
    if (!this.baseUrl) {
      throw new TrackerOpsError(400, "尚未配置国内节点地址（请先配置节点地址或在自动采集设置中填写 Bili Gateway 地址）");
    }
  }

  private assertAdminToken(): void {
    this.assertBaseUrl();
    if (!this.adminApiToken) {
      throw new TrackerOpsError(400, "尚未配置 bili-live-tracker 的 ADMIN_API_TOKEN，无法调用远程管理接口");
    }
  }

  private async request<T>(
    path: string,
    options: {
      method?: "GET" | "POST" | "PATCH" | "DELETE";
      auth?: "none" | "admin" | "public";
      body?: unknown;
      timeoutMs?: number;
    } = {},
  ): Promise<T> {
    const authMode = options.auth ?? "none";
    if (authMode === "admin") this.assertAdminToken();
    else this.assertBaseUrl();

    const headers: Record<string, string> = { Accept: "application/json" };
    if (authMode === "admin" && this.adminApiToken) {
      headers.Authorization = `Bearer ${this.adminApiToken}`;
    } else if (authMode === "public" && this.publicApiKey) {
      headers.Authorization = `Bearer ${this.publicApiKey}`;
    }
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: options.method ?? "GET",
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(options.timeoutMs ?? this.timeoutMs),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new TrackerOpsError(502, `连接国内节点失败：${msg}`);
    }

    const text = await response.text();
    let json: Record<string, unknown> = {};
    if (text) {
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        if (!response.ok) {
          throw new TrackerOpsError(
            response.status >= 500 ? 502 : response.status,
            `节点返回 HTTP ${response.status}: ${text.slice(0, 200)}`,
          );
        }
        throw new TrackerOpsError(502, `节点返回了无效的 JSON 响应`);
      }
    }

    if (!response.ok || json.ok === false) {
      const upstreamError = typeof json.error === "string" && json.error ? json.error : text.slice(0, 200) || `HTTP ${response.status}`;
      const upstreamCode = typeof json.code === "string" ? json.code : undefined;
      if (response.status === 401) {
        throw new TrackerOpsError(
          401,
          authMode === "admin"
            ? "远端节点鉴权失败（请检查 ADMIN_API_TOKEN 是否与国内节点一致）"
            : "远端节点公共接口鉴权失败（请检查 PUBLIC_API_KEY 是否与国内节点一致）",
          upstreamCode,
        );
      }
      if (response.status === 503 && authMode === "admin" && /admin api token/i.test(upstreamError)) {
        throw new TrackerOpsError(503, "远端节点未配置 ADMIN_API_TOKEN，管理接口未启用", upstreamCode);
      }
      const mappedStatus = response.status >= 400 && response.status < 500 ? response.status : 502;
      throw new TrackerOpsError(mappedStatus, upstreamError, upstreamCode);
    }

    return json as T;
  }

  async getHealth(): Promise<{ health: TrackerHealthResponse; latencyMs: number }> {
    const started = Date.now();
    const health = await this.request<TrackerHealthResponse>("/health", { method: "GET", auth: "none", timeoutMs: 10_000 });
    return { health, latencyMs: Date.now() - started };
  }

  getRuntimeSettings(): Promise<TrackerRuntimeSettingsSnapshot> {
    return this.request<TrackerRuntimeSettingsSnapshot>("/api/v1/admin/settings", { method: "GET", auth: "admin" });
  }

  patchRuntimeSettings(patch: Record<string, unknown>): Promise<TrackerRuntimeSettingsSnapshot> {
    return this.request<TrackerRuntimeSettingsSnapshot>("/api/v1/admin/settings", {
      method: "PATCH",
      auth: "admin",
      body: patch,
    });
  }

  resetRuntimeSettings(key?: string): Promise<TrackerRuntimeSettingsSnapshot> {
    const path = key ? `/api/v1/admin/settings/${encodeURIComponent(key)}` : "/api/v1/admin/settings";
    return this.request<TrackerRuntimeSettingsSnapshot>(path, { method: "DELETE", auth: "admin" });
  }

  listAlertChannels(): Promise<TrackerAlertChannelsResponse> {
    return this.request<TrackerAlertChannelsResponse>("/api/v1/admin/alerts/channels", { method: "GET", auth: "admin" });
  }

  upsertAlertChannel(payload: Record<string, unknown>): Promise<{ ok: true; item: TrackerAlertChannelDto }> {
    return this.request<{ ok: true; item: TrackerAlertChannelDto }>("/api/v1/admin/alerts/channels", {
      method: "POST",
      auth: "admin",
      body: payload,
    });
  }

  patchAlertChannel(id: string, payload: Record<string, unknown>): Promise<{ ok: true; item: TrackerAlertChannelDto }> {
    return this.request<{ ok: true; item: TrackerAlertChannelDto }>(
      `/api/v1/admin/alerts/channels/${encodeURIComponent(id)}`,
      { method: "PATCH", auth: "admin", body: payload },
    );
  }

  deleteAlertChannel(id: string): Promise<{ ok: true; deleted: boolean }> {
    return this.request<{ ok: true; deleted: boolean }>(
      `/api/v1/admin/alerts/channels/${encodeURIComponent(id)}`,
      { method: "DELETE", auth: "admin" },
    );
  }

  testAlertChannel(id: string, payload?: { subject?: string; text?: string }): Promise<{ ok: true; sent: boolean }> {
    return this.request<{ ok: true; sent: boolean }>(
      `/api/v1/admin/alerts/channels/${encodeURIComponent(id)}/test`,
      { method: "POST", auth: "admin", body: payload ?? {}, timeoutMs: 20_000 },
    );
  }

  async getBiliAuth(): Promise<TrackerBiliAuthStatus> {
    const { state, uname, mid, updatedAt, message } = await this.request<TrackerBiliAuthStatus>(
      "/api/v1/admin/bili/auth",
      { method: "GET", auth: "admin", timeoutMs: 20_000 },
    );
    return {
      state,
      ...(uname !== undefined ? { uname } : {}),
      ...(mid !== undefined ? { mid } : {}),
      ...(updatedAt !== undefined ? { updatedAt } : {}),
      ...(message !== undefined ? { message } : {}),
    };
  }

  async generateBiliQr(): Promise<TrackerBiliQrSession> {
    const { sessionId, url, qrDataUrl, qrSvg, expiresAt, expiresInSec } = await this.request<TrackerBiliQrSession>(
      "/api/v1/admin/bili/qr/generate",
      { method: "POST", auth: "admin", timeoutMs: 20_000 },
    );
    return { sessionId, url, qrDataUrl, qrSvg, expiresAt, expiresInSec };
  }

  async pollBiliQr(sessionId: string): Promise<TrackerBiliQrPollResult> {
    const result = await this.request<TrackerBiliQrPollResult>(
      `/api/v1/admin/bili/qr/${encodeURIComponent(sessionId)}/poll`,
      { method: "POST", auth: "admin", timeoutMs: 50_000 },
    );
    if (result.status === "confirmed") {
      const { status, uname, mid, updatedAt } = result;
      return {
        status,
        updatedAt,
        ...(uname !== undefined ? { uname } : {}),
        ...(mid !== undefined ? { mid } : {}),
      };
    }
    if (result.status === "expired") {
      return { status: result.status, message: result.message };
    }
    const { status, message, expiresAt, expiresInSec } = result;
    return { status, message, expiresAt, expiresInSec };
  }

  async cancelBiliQr(sessionId: string): Promise<{ deleted: boolean }> {
    const res = await this.request<{ deleted: boolean }>(
      `/api/v1/admin/bili/qr/${encodeURIComponent(sessionId)}`,
      { method: "DELETE", auth: "admin", timeoutMs: 15_000 },
    );
    return { deleted: Boolean(res.deleted) };
  }

  async fetchChannelLives(uid: string, options: Omit<TrackerSyncLivesInput, "uid"> = {}): Promise<unknown[]> {
    const params = new URLSearchParams();
    if (options.date) params.set("date", options.date);
    if (options.q) params.set("q", options.q);
    if (options.limit !== undefined) params.set("limit", String(options.limit));
    if (options.includeShort) params.set("includeShort", "true");
    if (options.includeActive) params.set("includeActive", "true");
    const qs = params.toString();
    const res = await this.request<{ ok: true; items: unknown[] }>(
      `/api/v1/channels/${encodeURIComponent(uid)}/lives${qs ? `?${qs}` : ""}`,
      { method: "GET", auth: "public", timeoutMs: 20_000 },
    );
    return Array.isArray(res.items) ? res.items : [];
  }
}

export async function syncLivesFromTracker(
  db: DbClient,
  client: TrackerOpsClient,
  input: TrackerSyncLivesInput = {},
): Promise<{ uid: string; fetched: number; imported: number; updated: number; skipped: number }> {
  const uid = input.uid || getSiteProfileConfig(db).config.streamerUid;
  const items = await client.fetchChannelLives(uid, {
    date: input.date,
    q: input.q,
    limit: input.limit ?? 100,
    includeShort: input.includeShort,
    includeActive: input.includeActive,
  });
  const result = await upsertLiveSessions(db, items);
  return {
    uid,
    fetched: items.length,
    ...result,
  };
}
