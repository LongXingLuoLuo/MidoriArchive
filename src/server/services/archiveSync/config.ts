import { CLIPS_ENABLED } from "../../../shared/features";
import type { AppBindings } from "../../env";

export const DEFAULT_LLM_MAX_TOKENS_PER_RUN = 200_000;
export const DEFAULT_AUTO_PUBLISH_DELAY_HOURS = 6;

export interface ArchiveSyncConfig {
  enabled: boolean;
  disableClips: boolean;
  autoPublishEnabled: boolean;
  autoPublishDelayHours: number;
  autoPublishAllowNewWorks: boolean;
  intervalMs: number;
  archiveLookbackDays: number;
  clipLookbackDays: number;
  liveSettleDelayMs: number;
  availabilityBatchSize: number;
  gatewayUrl: string;
  gatewayToken: string;
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  llmTimeoutMs: number;
  llmMaxTokensPerRun: number;
  tmdbToken: string | null;
  igdbClientId: string | null;
  igdbClientSecret: string | null;
  steamGridDbApiKey: string | null;
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function nonNegativeInt(raw: string | undefined, fallback: number, max: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : fallback;
}

function flag(raw: string | undefined): boolean {
  return raw === "true" || raw === "1";
}

export function loadArchiveSyncConfig(env: Partial<AppBindings> = process.env): ArchiveSyncConfig {
  const rawEnv = env as Record<string, string | undefined>;
  return {
    enabled: flag(env.ENABLE_ARCHIVE_SYNC),
    disableClips: !CLIPS_ENABLED || flag(rawEnv.ARCHIVE_SYNC_DISABLE_CLIPS),
    autoPublishEnabled: flag(rawEnv.ARCHIVE_SYNC_AUTO_PUBLISH_ENABLED),
    autoPublishDelayHours: nonNegativeInt(rawEnv.ARCHIVE_SYNC_AUTO_PUBLISH_DELAY_HOURS, DEFAULT_AUTO_PUBLISH_DELAY_HOURS, 72),
    autoPublishAllowNewWorks: flag(rawEnv.ARCHIVE_SYNC_AUTO_PUBLISH_ALLOW_NEW_WORKS),
    intervalMs: positiveInt(env.ARCHIVE_SYNC_INTERVAL_MS, 10_800_000),
    archiveLookbackDays: positiveInt(env.ARCHIVE_LOOKBACK_DAYS, 14),
    clipLookbackDays: positiveInt(env.CLIP_LOOKBACK_DAYS, 7),
    liveSettleDelayMs: positiveInt(env.LIVE_SETTLE_DELAY_MS, 1_200_000),
    availabilityBatchSize: Math.min(200, positiveInt(env.AVAILABILITY_BATCH_SIZE, 40)),
    gatewayUrl: (env.BILI_GATEWAY_URL ?? "").trim().replace(/\/+$/, ""),
    gatewayToken: (env.BILI_GATEWAY_TOKEN ?? "").trim(),
    llmBaseUrl: (env.LLM_BASE_URL ?? "").trim().replace(/\/+$/, ""),
    llmApiKey: (env.LLM_API_KEY ?? "").trim(),
    llmModel: (env.LLM_MODEL ?? "").trim() || "deepseek-chat",
    llmTimeoutMs: positiveInt(env.LLM_TIMEOUT_MS, 45_000),
    llmMaxTokensPerRun: positiveInt(env.LLM_MAX_TOKENS_PER_RUN, DEFAULT_LLM_MAX_TOKENS_PER_RUN),
    tmdbToken: env.TMDB_API_TOKEN?.trim() || null,
    igdbClientId: env.IGDB_CLIENT_ID?.trim() || null,
    igdbClientSecret: env.IGDB_CLIENT_SECRET?.trim() || null,
    steamGridDbApiKey: env.STEAMGRIDDB_API_KEY?.trim() || null,
  };
}
