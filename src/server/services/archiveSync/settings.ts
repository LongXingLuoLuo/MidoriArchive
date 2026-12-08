import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { parseIngestJobSummary } from "../../../shared/ingest";
import type { DbClient } from "../../db";
import { ingestJobs, siteSettings } from "../../db/schema";
import type { AppBindings } from "../../env";
import { DEFAULT_LLM_MAX_TOKENS_PER_RUN, loadArchiveSyncConfig, type ArchiveSyncConfig } from "./config";

export const ARCHIVE_SYNC_SETTINGS_KEY = "archive_sync_config";
const DEV_FALLBACK_SECRET = "midori-archive-dev-local-encryption-key";

export interface SecretFieldView {
  configured: boolean;
  source: "db" | "env" | "none";
  masked: string | null;
}

export interface LlmPricingConfig {
  currency: string;
  inputPricePer1M: number;
  outputPricePer1M: number;
}

export interface ArchiveSyncSettingsView {
  enabled: boolean;
  disableClips: boolean;
  intervalMs: number;
  archiveLookbackDays: number;
  clipLookbackDays: number;
  liveSettleDelayMs: number;
  availabilityBatchSize: number;
  gatewayUrl: string;
  gatewayToken: SecretFieldView;
  llmBaseUrl: string;
  llmApiKey: SecretFieldView;
  llmModel: string;
  llmTimeoutMs: number;
  llmMaxTokensPerRun: number;
  pricing: LlmPricingConfig;
  updatedAt: string | null;
}

export interface StoredArchiveSyncSettings {
  enabled?: boolean;
  disableClips?: boolean;
  intervalMs?: number;
  archiveLookbackDays?: number;
  clipLookbackDays?: number;
  liveSettleDelayMs?: number;
  availabilityBatchSize?: number;
  gatewayUrl?: string;
  gatewayTokenEnc?: string | null;
  llmBaseUrl?: string;
  llmApiKeyEnc?: string | null;
  llmModel?: string;
  llmTimeoutMs?: number;
  llmMaxTokensPerRun?: number;
  llmCurrency?: string;
  llmInputPricePer1M?: number;
  llmOutputPricePer1M?: number;
}

export interface LlmUsageBucket {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCost: number;
}

export interface ArchiveSyncLlmMetrics {
  currency: string;
  inputPricePer1M: number;
  outputPricePer1M: number;
  today: LlmUsageBucket;
  last7d: LlmUsageBucket;
  last30d: LlmUsageBucket;
  total: LlmUsageBucket;
}

export const archiveSyncSettingsPatchSchema = z.object({
  enabled: z.boolean().optional(),
  disableClips: z.boolean().optional(),
  intervalMs: z.number().int().min(300_000).max(86_400_000).optional(),
  archiveLookbackDays: z.number().int().min(1).max(90).optional(),
  clipLookbackDays: z.number().int().min(1).max(30).optional(),
  liveSettleDelayMs: z.number().int().min(60_000).max(7_200_000).optional(),
  availabilityBatchSize: z.number().int().min(1).max(200).optional(),
  gatewayUrl: z.string().trim().max(500).optional(),
  gatewayToken: z.string().trim().max(500).optional(),
  clearGatewayToken: z.boolean().optional(),
  llmBaseUrl: z.string().trim().max(500).optional(),
  llmApiKey: z.string().trim().max(500).optional(),
  clearLlmApiKey: z.boolean().optional(),
  llmModel: z.string().trim().min(1).max(120).optional(),
  llmTimeoutMs: z.number().int().min(5_000).max(180_000).optional(),
  llmMaxTokensPerRun: z.number().int().min(2_000).max(5_000_000).optional(),
  llmCurrency: z.string().trim().min(1).max(16).optional(),
  llmInputPricePer1M: z.number().min(0).max(10_000).optional(),
  llmOutputPricePer1M: z.number().min(0).max(10_000).optional(),
}).strict();

export type ArchiveSyncSettingsPatch = z.infer<typeof archiveSyncSettingsPatchSchema>;

function deriveAesKey(env: Partial<AppBindings>): Buffer {
  const raw = env.SESSION_SECRET?.trim() || process.env.SESSION_SECRET?.trim() || DEV_FALLBACK_SECRET;
  return createHash("sha256").update(`midori:archive-sync:${raw}`).digest();
}

export function encryptSecretValue(plaintext: string, env: Partial<AppBindings>): string {
  const key = deriveAesKey(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecretValue(ciphertext: string | null | undefined, env: Partial<AppBindings>): string | null {
  if (!ciphertext || !ciphertext.startsWith("enc:v1:")) return null;
  const parts = ciphertext.split(":");
  if (parts.length !== 5) return null;
  try {
    const key = deriveAesKey(env);
    const iv = Buffer.from(parts[2]!, "hex");
    const tag = Buffer.from(parts[3]!, "hex");
    const data = Buffer.from(parts[4]!, "hex");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function maskSecretValue(plaintext: string | null | undefined): string | null {
  const value = plaintext?.trim();
  if (!value) return null;
  if (value.length <= 6) return "****";
  if (value.length <= 10) return `${value.slice(0, 2)}****${value.slice(-2)}`;
  return `${value.slice(0, 3)}****${value.slice(-4)}`;
}

async function readStoredRow(db: DbClient): Promise<{ stored: StoredArchiveSyncSettings; updatedAt: string | null }> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, ARCHIVE_SYNC_SETTINGS_KEY));
  if (!row) return { stored: {}, updatedAt: null };
  try {
    const parsed: unknown = JSON.parse(row.valueJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { stored: parsed as StoredArchiveSyncSettings, updatedAt: row.updatedAt };
    }
  } catch {
    // ignore malformed json
  }
  return { stored: {}, updatedAt: row.updatedAt };
}

export async function resolveEffectiveArchiveSyncSettings(
  db: DbClient,
  env: Partial<AppBindings> = process.env,
): Promise<{ runtime: ArchiveSyncConfig; view: ArchiveSyncSettingsView }> {
  const base = loadArchiveSyncConfig(env);
  const { stored, updatedAt } = await readStoredRow(db);

  const dbGatewayToken = decryptSecretValue(stored.gatewayTokenEnc, env);
  const gatewayToken = dbGatewayToken || base.gatewayToken;
  const gatewayTokenState: SecretFieldView = dbGatewayToken
    ? { configured: true, source: "db", masked: maskSecretValue(dbGatewayToken) }
    : base.gatewayToken
      ? { configured: true, source: "env", masked: maskSecretValue(base.gatewayToken) }
      : { configured: false, source: "none", masked: null };

  const dbLlmApiKey = decryptSecretValue(stored.llmApiKeyEnc, env);
  const llmApiKey = dbLlmApiKey || base.llmApiKey;
  const llmApiKeyState: SecretFieldView = dbLlmApiKey
    ? { configured: true, source: "db", masked: maskSecretValue(dbLlmApiKey) }
    : base.llmApiKey
      ? { configured: true, source: "env", masked: maskSecretValue(base.llmApiKey) }
      : { configured: false, source: "none", masked: null };

  const runtime: ArchiveSyncConfig = {
    enabled: stored.enabled ?? base.enabled,
    disableClips: stored.disableClips ?? base.disableClips,
    intervalMs: stored.intervalMs ?? base.intervalMs,
    archiveLookbackDays: stored.archiveLookbackDays ?? base.archiveLookbackDays,
    clipLookbackDays: stored.clipLookbackDays ?? base.clipLookbackDays,
    liveSettleDelayMs: stored.liveSettleDelayMs ?? base.liveSettleDelayMs,
    availabilityBatchSize: stored.availabilityBatchSize ?? base.availabilityBatchSize,
    gatewayUrl: (stored.gatewayUrl !== undefined ? stored.gatewayUrl : base.gatewayUrl).trim().replace(/\/+$/, ""),
    gatewayToken,
    llmBaseUrl: (stored.llmBaseUrl !== undefined ? stored.llmBaseUrl : base.llmBaseUrl).trim().replace(/\/+$/, ""),
    llmApiKey,
    llmModel: stored.llmModel?.trim() || base.llmModel,
    llmTimeoutMs: stored.llmTimeoutMs ?? base.llmTimeoutMs,
    llmMaxTokensPerRun: stored.llmMaxTokensPerRun ?? base.llmMaxTokensPerRun ?? DEFAULT_LLM_MAX_TOKENS_PER_RUN,
    tmdbToken: base.tmdbToken,
    igdbClientId: base.igdbClientId,
    igdbClientSecret: base.igdbClientSecret,
  };

  const pricing: LlmPricingConfig = {
    currency: stored.llmCurrency?.trim() || "CNY",
    inputPricePer1M: typeof stored.llmInputPricePer1M === "number" && Number.isFinite(stored.llmInputPricePer1M) ? stored.llmInputPricePer1M : 2,
    outputPricePer1M: typeof stored.llmOutputPricePer1M === "number" && Number.isFinite(stored.llmOutputPricePer1M) ? stored.llmOutputPricePer1M : 3,
  };

  const view: ArchiveSyncSettingsView = {
    enabled: runtime.enabled,
    disableClips: runtime.disableClips,
    intervalMs: runtime.intervalMs,
    archiveLookbackDays: runtime.archiveLookbackDays,
    clipLookbackDays: runtime.clipLookbackDays,
    liveSettleDelayMs: runtime.liveSettleDelayMs,
    availabilityBatchSize: runtime.availabilityBatchSize,
    gatewayUrl: runtime.gatewayUrl,
    gatewayToken: gatewayTokenState,
    llmBaseUrl: runtime.llmBaseUrl,
    llmApiKey: llmApiKeyState,
    llmModel: runtime.llmModel,
    llmTimeoutMs: runtime.llmTimeoutMs,
    llmMaxTokensPerRun: runtime.llmMaxTokensPerRun,
    pricing,
    updatedAt,
  };

  return { runtime, view };
}

export async function saveArchiveSyncSettings(
  db: DbClient,
  patch: ArchiveSyncSettingsPatch,
  env: Partial<AppBindings> = process.env,
): Promise<{ runtime: ArchiveSyncConfig; view: ArchiveSyncSettingsView }> {
  const { stored } = await readStoredRow(db);
  const next: StoredArchiveSyncSettings = { ...stored };

  if (patch.enabled !== undefined) next.enabled = patch.enabled;
  if (patch.disableClips !== undefined) next.disableClips = patch.disableClips;
  if (patch.intervalMs !== undefined) next.intervalMs = patch.intervalMs;
  if (patch.archiveLookbackDays !== undefined) next.archiveLookbackDays = patch.archiveLookbackDays;
  if (patch.clipLookbackDays !== undefined) next.clipLookbackDays = patch.clipLookbackDays;
  if (patch.liveSettleDelayMs !== undefined) next.liveSettleDelayMs = patch.liveSettleDelayMs;
  if (patch.availabilityBatchSize !== undefined) next.availabilityBatchSize = patch.availabilityBatchSize;
  if (patch.gatewayUrl !== undefined) next.gatewayUrl = patch.gatewayUrl.replace(/\/+$/, "");
  if (patch.clearGatewayToken) {
    delete next.gatewayTokenEnc;
  } else if (patch.gatewayToken && patch.gatewayToken.length > 0) {
    next.gatewayTokenEnc = encryptSecretValue(patch.gatewayToken, env);
  }
  if (patch.llmBaseUrl !== undefined) next.llmBaseUrl = patch.llmBaseUrl.replace(/\/+$/, "");
  if (patch.clearLlmApiKey) {
    delete next.llmApiKeyEnc;
  } else if (patch.llmApiKey && patch.llmApiKey.length > 0) {
    next.llmApiKeyEnc = encryptSecretValue(patch.llmApiKey, env);
  }
  if (patch.llmModel !== undefined) next.llmModel = patch.llmModel;
  if (patch.llmTimeoutMs !== undefined) next.llmTimeoutMs = patch.llmTimeoutMs;
  if (patch.llmMaxTokensPerRun !== undefined) next.llmMaxTokensPerRun = patch.llmMaxTokensPerRun;
  if (patch.llmCurrency !== undefined) next.llmCurrency = patch.llmCurrency;
  if (patch.llmInputPricePer1M !== undefined) next.llmInputPricePer1M = patch.llmInputPricePer1M;
  if (patch.llmOutputPricePer1M !== undefined) next.llmOutputPricePer1M = patch.llmOutputPricePer1M;

  const now = new Date().toISOString();
  const valueJson = JSON.stringify(next);
  await db
    .insert(siteSettings)
    .values({ key: ARCHIVE_SYNC_SETTINGS_KEY, valueJson, updatedAt: now })
    .onConflictDoUpdate({ target: siteSettings.key, set: { valueJson, updatedAt: now } });

  return resolveEffectiveArchiveSyncSettings(db, env);
}

export function estimateLlmCost(promptTokens: number, completionTokens: number, pricing: LlmPricingConfig): number {
  const cost = (promptTokens / 1_000_000) * pricing.inputPricePer1M + (completionTokens / 1_000_000) * pricing.outputPricePer1M;
  return Math.round(cost * 10000) / 10000;
}

function emptyBucket(): LlmUsageBucket {
  return { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCost: 0 };
}

function addToBucket(bucket: LlmUsageBucket, requests: number, promptTokens: number, completionTokens: number, pricing: LlmPricingConfig) {
  bucket.requests += requests;
  bucket.promptTokens += promptTokens;
  bucket.completionTokens += completionTokens;
  bucket.totalTokens += promptTokens + completionTokens;
  bucket.estimatedCost = estimateLlmCost(bucket.promptTokens, bucket.completionTokens, pricing);
}

function shanghaiDateKey(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

export async function computeArchiveSyncLlmMetrics(
  db: DbClient,
  pricing: LlmPricingConfig,
  nowMs = Date.now(),
): Promise<ArchiveSyncLlmMetrics> {
  const rows = await db
    .select({ summaryJson: ingestJobs.summaryJson, createdAt: ingestJobs.createdAt })
    .from(ingestJobs)
    .orderBy(desc(ingestJobs.createdAt));

  const todayKey = shanghaiDateKey(nowMs);
  const cutoff7d = nowMs - 7 * 86_400_000;
  const cutoff30d = nowMs - 30 * 86_400_000;

  const today = emptyBucket();
  const last7d = emptyBucket();
  const last30d = emptyBucket();
  const total = emptyBucket();

  for (const row of rows) {
    const parsed = parseIngestJobSummary(row.summaryJson);
    const usage = parsed.llmUsage;
    if (!usage) continue;
    const req = usage.calls ?? 0;
    const prompt = usage.promptTokens ?? 0;
    const completion = usage.completionTokens ?? 0;
    if (req <= 0 && prompt <= 0 && completion <= 0) continue;

    addToBucket(total, req, prompt, completion, pricing);
    const ts = Date.parse(row.createdAt);
    if (!Number.isFinite(ts)) continue;
    if (ts >= cutoff30d) addToBucket(last30d, req, prompt, completion, pricing);
    if (ts >= cutoff7d) addToBucket(last7d, req, prompt, completion, pricing);
    if (shanghaiDateKey(ts) === todayKey) addToBucket(today, req, prompt, completion, pricing);
  }

  return {
    currency: pricing.currency,
    inputPricePer1M: pricing.inputPricePer1M,
    outputPricePer1M: pricing.outputPricePer1M,
    today,
    last7d,
    last30d,
    total,
  };
}
