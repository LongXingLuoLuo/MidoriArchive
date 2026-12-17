import { eq } from "drizzle-orm";
import { z } from "zod";
import { siteConfig } from "../../config/site.config";
import type {
  RecapEntryConfig, RecapEntryConfigResponse, RecapRecordsConfig, RecapRecordsConfigResponse,
  RuntimeOpsConfigView, SiteProfileConfig, SiteProfileResponse, WorkLookupSecretsView,
} from "../../shared/types";
import type { DbClient, DbTransaction } from "../db";
import { siteSettings } from "../db/schema";
import type { AppBindings } from "../env";
import { buildSecretView, decryptSecretValue, encryptSecretValue } from "./secretCrypto";

const WORK_LOOKUP_KEY = "work_lookup_secrets";
const RUNTIME_OPS_KEY = "runtime_ops_config";
const SITE_PROFILE_KEY = "site_profile_config";
const RECAP_ENTRY_KEY = "recap_entry_config";
const RECAP_RECORDS_KEY = "recap_records_config";
const recapRecordsDefaults: RecapRecordsConfig = { dayCutoffHour: 8, mergeGapMin: 60 };
export const recapRecordsConfigSchema = z.object({
  dayCutoffHour: z.number().int().min(0).max(12),
  mergeGapMin: z.number().int().min(0).max(360),
}).strict();
const recapEntryDefaults: RecapEntryConfig = { visibilityMode: "window", windowStart: "12-15", windowEnd: "01-15" };
const monthDay = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/).refine(value => {
  const [month, day] = value.split("-").map(Number);
  return day <= new Date(Date.UTC(2000, month, 0)).getUTCDate();
}, "请输入有效的 MM-DD 日期");
export const recapEntryConfigSchema = z.object({
  visibilityMode: z.enum(["window", "always", "hidden"]),
  windowStart: monthDay,
  windowEnd: monthDay,
}).strict();
const MB = 1024 * 1024;
const secret = z.string().trim().max(8192).optional();
const flag = z.boolean().optional();
const interval = z.number().int().min(30_000).max(3_600_000);
const cacheLimit = z.number().int().min(64).max(102_400);

export const workLookupSecretsPatchSchema = z.object({
  tmdbApiToken: secret, clearTmdbApiToken: flag,
  igdbClientId: secret, clearIgdbClientId: flag,
  igdbClientSecret: secret, clearIgdbClientSecret: flag,
  steamGridDbApiKey: secret, clearSteamGridDbApiKey: flag,
}).strict();

export const runtimeOpsConfigPatchSchema = z.object({
  liveIngestToken: secret, clearLiveIngestToken: flag,
  livePollEnabled: flag, resetLivePollEnabled: flag,
  livePollIntervalMs: interval.optional(), resetLivePollIntervalMs: flag,
  turnstileSiteKey: secret, clearTurnstileSiteKey: flag,
  turnstileSecretKey: secret, clearTurnstileSecretKey: flag,
  suggestionAllowMathFallback: flag, resetSuggestionAllowMathFallback: flag,
  imageCacheMaxMb: cacheLimit.optional(), resetImageCacheMaxMb: flag,
}).strict();

const shortText = z.string().trim().max(500);
export const siteProfileConfigSchema = z.object({
  name: shortText.min(1),
  subtitle: shortText,
  streamerName: shortText.min(1),
  streamerUid: z.string().trim().max(64).regex(/^\d+$/),
  streamerRoomId: z.string().trim().max(64).regex(/^\d+$/),
  defaultTheme: z.enum(["light", "dark"]),
  disclaimer: z.string().trim().max(10000),
  repositoryUrl: z.string().trim().max(2048).refine(value => {
    if (!value) return true;
    try { return /^https?:\/\/[^\s\\]+$/i.test(value) && Boolean(new URL(value).hostname); }
    catch { return false; }
  }),
}).strict();

type Stored = Record<string, unknown>;
type SettingsDb = DbClient | DbTransaction;

function readSetting(db: SettingsDb, key: string): { stored: Stored; updatedAt: string | null } {
  const row = db.select().from(siteSettings).where(eq(siteSettings.key, key)).get();
  try {
    if (!row) return { stored: {}, updatedAt: null };
    const value: unknown = JSON.parse(row.valueJson);
    if (value && typeof value === "object" && !Array.isArray(value))
      return { stored: value as Stored, updatedAt: row.updatedAt };
  } catch { /* Use defaults for malformed JSON. */ }
  return { stored: {}, updatedAt: row?.updatedAt ?? null };
}

function writeSetting(db: SettingsDb, key: string, value: object): string {
  const updatedAt = new Date().toISOString();
  const valueJson = JSON.stringify(value);
  db.insert(siteSettings).values({ key, valueJson, updatedAt })
    .onConflictDoUpdate({ target: siteSettings.key, set: { valueJson, updatedAt } }).run();
  return updatedAt;
}

function readSecret(ciphertext: unknown, fallback: string | undefined, env: Partial<AppBindings>) {
  const dbPlain = typeof ciphertext === "string" ? decryptSecretValue(ciphertext, env) : null;
  const envPlain = fallback?.trim() ?? "";
  return { value: dbPlain || envPlain || null, view: buildSecretView(dbPlain, envPlain) };
}

function updateField(stored: Stored, key: string, value: unknown, reset?: boolean) {
  if (reset || value === "") delete stored[key];
  else if (value !== undefined) stored[key] = value;
}

function updateSecret(stored: Stored, key: string, env: Partial<AppBindings>, value?: string, clear?: boolean) {
  updateField(stored, key, value && !clear ? encryptSecretValue(value, env) : value, clear);
}

export function resolveEffectiveWorkLookupSecrets(db: SettingsDb, env: Partial<AppBindings>) {
  const { stored, updatedAt } = readSetting(db, WORK_LOOKUP_KEY);
  const tmdb = readSecret(stored.tmdbApiTokenEnc, env.TMDB_API_TOKEN, env);
  const igdbId = readSecret(stored.igdbClientIdEnc, env.IGDB_CLIENT_ID ?? process.env.IGDB_CLIENT_ID, env);
  const igdbSecret = readSecret(stored.igdbClientSecretEnc, env.IGDB_CLIENT_SECRET ?? process.env.IGDB_CLIENT_SECRET, env);
  const steam = readSecret(stored.steamGridDbApiKeyEnc, env.STEAMGRIDDB_API_KEY ?? process.env.STEAMGRIDDB_API_KEY, env);
  const view: WorkLookupSecretsView = {
    tmdbApiToken: tmdb.view, igdbClientId: igdbId.view, igdbClientSecret: igdbSecret.view,
    steamGridDbApiKey: steam.view, updatedAt,
  };
  const runtime = {
    tmdbApiToken: tmdb.value, igdbClientId: igdbId.value, igdbClientSecret: igdbSecret.value,
    steamGridDbApiKey: steam.value,
  };
  return { runtime, view };
}

export function saveWorkLookupSecrets(db: SettingsDb, env: Partial<AppBindings>, raw: unknown) {
  const patch = workLookupSecretsPatchSchema.parse(raw);
  const { stored } = readSetting(db, WORK_LOOKUP_KEY);
  updateSecret(stored, "tmdbApiTokenEnc", env, patch.tmdbApiToken, patch.clearTmdbApiToken);
  updateSecret(stored, "igdbClientIdEnc", env, patch.igdbClientId, patch.clearIgdbClientId);
  updateSecret(stored, "igdbClientSecretEnc", env, patch.igdbClientSecret, patch.clearIgdbClientSecret);
  updateSecret(stored, "steamGridDbApiKeyEnc", env, patch.steamGridDbApiKey, patch.clearSteamGridDbApiKey);
  writeSetting(db, WORK_LOOKUP_KEY, stored);
  return resolveEffectiveWorkLookupSecrets(db, env);
}

function effectiveValue<T>(stored: T | undefined, env: T | undefined, fallback: T) {
  const source = stored !== undefined ? "db" : env !== undefined ? "env" : "default";
  return { value: stored ?? env ?? fallback, source } as const;
}

function storedBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function envBoolean(value: string | undefined): boolean | undefined {
  return value === "true" ? true : value === "false" ? false : undefined;
}

function resolveCacheLimit(stored: unknown, env: Partial<AppBindings>) {
  const envMb = Number(env.IMAGE_CACHE_MAX_MB ?? process.env.IMAGE_CACHE_MAX_MB);
  return effectiveValue(cacheLimit.safeParse(stored).data, Number.isFinite(envMb) && envMb > 0 ? envMb : undefined, 1024);
}

const cacheLimits = new WeakMap<DbClient, { expiresAt: number; stored: number | undefined }>();

export function invalidateImageCacheLimit(db: DbClient): void {
  cacheLimits.delete(db);
}

export function getEffectiveImageCacheMaxBytes(db: DbClient, env: Partial<AppBindings>): number {
  const now = Date.now();
  let cached = cacheLimits.get(db);
  if (!cached || now >= cached.expiresAt) {
    const { stored } = readSetting(db, RUNTIME_OPS_KEY);
    cached = { expiresAt: now + 5000, stored: cacheLimit.safeParse(stored.imageCacheMaxMb).data };
    cacheLimits.set(db, cached);
  }
  return resolveCacheLimit(cached.stored, env).value * MB;
}

export function resolveEffectiveRuntimeOpsConfig(db: DbClient, env: Partial<AppBindings>) {
  const { stored, updatedAt } = readSetting(db, RUNTIME_OPS_KEY);
  return resolveRuntimeOpsConfig(stored, env, updatedAt);
}

function resolveRuntimeOpsConfig(stored: Stored, env: Partial<AppBindings>, updatedAt: string | null) {
  const liveIngestToken = readSecret(stored.liveIngestTokenEnc, env.LIVE_INGEST_TOKEN, env);
  const turnstileSecretKey = readSecret(stored.turnstileSecretKeyEnc, env.TURNSTILE_SECRET_KEY, env);
  const dbSiteKey = typeof stored.turnstileSiteKey === "string" ? stored.turnstileSiteKey.trim() : "";
  const envSiteKey = env.TURNSTILE_SITE_KEY?.trim() ?? "";
  const livePollEnabled = effectiveValue(storedBoolean(stored.livePollEnabled), envBoolean(env.ENABLE_LIVE_POLL_CRON), true);
  const livePollInterval = interval.safeParse(stored.livePollIntervalMs).data;
  const mathFallback = effectiveValue(storedBoolean(stored.suggestionAllowMathFallback), envBoolean(env.SUGGESTION_ALLOW_MATH_FALLBACK), false);
  const imageCacheMaxMb = resolveCacheLimit(stored.imageCacheMaxMb, env);
  const view: RuntimeOpsConfigView = {
    liveIngestToken: liveIngestToken.view,
    livePollEnabled: livePollEnabled.value,
    livePollEnabledSource: livePollEnabled.source,
    livePollIntervalMs: livePollInterval ?? 120_000,
    livePollIntervalSource: livePollInterval === undefined ? "default" : "db",
    turnstileSiteKey: dbSiteKey || envSiteKey,
    turnstileSiteKeySource: dbSiteKey ? "db" : envSiteKey ? "env" : "none",
    turnstileSecretKey: turnstileSecretKey.view,
    suggestionAllowMathFallback: mathFallback.value,
    suggestionAllowMathFallbackSource: mathFallback.source,
    imageCacheMaxMb: imageCacheMaxMb.value,
    imageCacheMaxMbSource: imageCacheMaxMb.source,
    updatedAt,
  };
  const runtime = {
    liveIngestToken: liveIngestToken.value,
    livePollEnabled: view.livePollEnabled,
    livePollIntervalMs: view.livePollIntervalMs,
    turnstileSiteKey: view.turnstileSiteKey || null,
    turnstileSecretKey: turnstileSecretKey.value,
    suggestionAllowMathFallback: view.suggestionAllowMathFallback,
    imageCacheMaxMb: view.imageCacheMaxMb,
    imageCacheMaxBytes: view.imageCacheMaxMb * MB,
  };
  return { runtime, view };
}

export function saveRuntimeOpsConfig(db: SettingsDb, env: Partial<AppBindings>, raw: unknown) {
  const patch = runtimeOpsConfigPatchSchema.parse(raw);
  const { stored, updatedAt } = readSetting(db, RUNTIME_OPS_KEY);
  updateSecret(stored, "liveIngestTokenEnc", env, patch.liveIngestToken, patch.clearLiveIngestToken);
  updateSecret(stored, "turnstileSecretKeyEnc", env, patch.turnstileSecretKey, patch.clearTurnstileSecretKey);
  updateField(stored, "turnstileSiteKey", patch.turnstileSiteKey, patch.clearTurnstileSiteKey);
  updateField(stored, "livePollEnabled", patch.livePollEnabled, patch.resetLivePollEnabled);
  updateField(stored, "livePollIntervalMs", patch.livePollIntervalMs, patch.resetLivePollIntervalMs);
  updateField(stored, "suggestionAllowMathFallback", patch.suggestionAllowMathFallback, patch.resetSuggestionAllowMathFallback);
  updateField(stored, "imageCacheMaxMb", patch.imageCacheMaxMb, patch.resetImageCacheMaxMb);
  const result = resolveRuntimeOpsConfig(stored, env, updatedAt);
  const { turnstileSiteKey: effectiveSiteKey, turnstileSecretKey: effectiveSecretKey } = result.runtime;
  if (Boolean(effectiveSiteKey) !== Boolean(effectiveSecretKey)) {
    throw new z.ZodError([{
      code: "custom", path: ["turnstileSiteKey"],
      message: "Turnstile Site Key 与 Secret Key 必须成对配置或同时清空",
    }]);
  }
  result.view.updatedAt = writeSetting(db, RUNTIME_OPS_KEY, stored);
  return result;
}

const defaults: SiteProfileConfig = {
  name: siteConfig.name, subtitle: siteConfig.subtitle, streamerName: siteConfig.streamerName,
  streamerUid: siteConfig.streamerUid, streamerRoomId: siteConfig.streamerRoomId,
  defaultTheme: siteConfig.defaultTheme, disclaimer: siteConfig.disclaimer, repositoryUrl: siteConfig.repositoryUrl,
};

export function getSiteProfileConfig(db?: DbClient): SiteProfileResponse {
  const { stored, updatedAt } = db ? readSetting(db, SITE_PROFILE_KEY) : { stored: {} as Stored, updatedAt: null };
  const config = { ...defaults };
  for (const key of Object.keys(defaults) as Array<keyof SiteProfileConfig>) {
    const parsed = siteProfileConfigSchema.shape[key].safeParse(stored[key]);
    if (parsed.success) Object.assign(config, { [key]: parsed.data });
  }
  return { config, customized: updatedAt !== null, updatedAt };
}

export function saveSiteProfileConfig(db: SettingsDb, raw: unknown): SiteProfileResponse {
  const config = siteProfileConfigSchema.parse(raw);
  const updatedAt = writeSetting(db, SITE_PROFILE_KEY, config);
  return { config, customized: true, updatedAt };
}

export function resetSiteProfileConfig(db: SettingsDb): SiteProfileResponse {
  db.delete(siteSettings).where(eq(siteSettings.key, SITE_PROFILE_KEY)).run();
  return getSiteProfileConfig();
}

export function getRecapEntryConfigResponse(db?: SettingsDb): RecapEntryConfigResponse {
  const { stored, updatedAt } = db ? readSetting(db, RECAP_ENTRY_KEY) : { stored: {}, updatedAt: null };
  const parsed = recapEntryConfigSchema.safeParse(stored);
  return { config: parsed.success ? parsed.data : { ...recapEntryDefaults }, customized: updatedAt !== null, updatedAt };
}

export function getRecapEntryConfig(db?: SettingsDb): RecapEntryConfig {
  return getRecapEntryConfigResponse(db).config;
}

export function saveRecapEntryConfig(db: SettingsDb, raw: unknown): RecapEntryConfigResponse {
  const config = recapEntryConfigSchema.parse(raw);
  const updatedAt = writeSetting(db, RECAP_ENTRY_KEY, config);
  return { config, customized: true, updatedAt };
}

export function resetRecapEntryConfig(db: SettingsDb): RecapEntryConfigResponse {
  db.delete(siteSettings).where(eq(siteSettings.key, RECAP_ENTRY_KEY)).run();
  return getRecapEntryConfigResponse();
}

export function getRecapRecordsConfigResponse(db?: SettingsDb): RecapRecordsConfigResponse {
  const { stored, updatedAt } = db ? readSetting(db, RECAP_RECORDS_KEY) : { stored: {}, updatedAt: null };
  const parsed = recapRecordsConfigSchema.safeParse(stored);
  return { config: parsed.success ? parsed.data : { ...recapRecordsDefaults }, customized: updatedAt !== null, updatedAt };
}

export function saveRecapRecordsConfig(db: SettingsDb, raw: unknown): RecapRecordsConfigResponse {
  const config = recapRecordsConfigSchema.parse(raw);
  const updatedAt = writeSetting(db, RECAP_RECORDS_KEY, config);
  return { config, customized: true, updatedAt };
}

export function resetRecapRecordsConfig(db: SettingsDb): RecapRecordsConfigResponse {
  db.delete(siteSettings).where(eq(siteSettings.key, RECAP_RECORDS_KEY)).run();
  return getRecapRecordsConfigResponse();
}
