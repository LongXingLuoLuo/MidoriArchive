import { eq } from "drizzle-orm";
import { z } from "zod";
import type { ClipFilterConfig, VideoSourcePriorityConfig, WorkLookupConfig } from "../../shared/types";
import { siteConfig } from "../../config/site.config";
import type { DbClient } from "../db";
import { siteSettings } from "../db/schema";
import { CLIP_SCORING_DEFAULTS } from "../../shared/types";
import { DEFAULT_ABOUT_PAGE_CONFIG } from "../../config/site.config";
import type { AboutPageConfig } from "../../shared/types";
import { getSiteProfileConfig } from "./systemSettings";

export const ABOUT_PAGE_CONFIG_KEY = "about_page_config";
const aboutText = z.string().trim().max(10000);
const aboutShort = z.string().trim().max(500);
const aboutImage = z.union([z.null(), z.string().trim().max(2048).transform(v => v || null).refine(v => {
  if (v === null || /^\/api\/media\/assets\/[a-f0-9-]+\.(?:png|jpe?g|webp|gif|avif)$/.test(v)) return true;
  try { const url = new URL(v); return /^https:\/\//i.test(v) && url.protocol === "https:" && !url.username && !url.password && !/[\s\\]/.test(v); }
  catch { return false; }
}, "图片地址无效")]);
const aboutUrl = z.string().trim().max(2048).refine(v => !v || /^https?:\/\/[^/\s]+(?:[/?#]|$)/i.test(v), "链接地址无效");
export const aboutPageConfigSchema = z.object({
  heroImageUrl: aboutImage, pageTitle: aboutShort, pageSubtitle: aboutShort, streamerName: aboutShort,
  streamerUid: aboutShort, streamerRoomId: aboutShort, streamerAvatarUrl: aboutImage, introBody: aboutText,
  principles: z.array(aboutShort).max(50), showStats: z.boolean(), creditsIntro: aboutText, contributorsIntro: aboutText,
  openDataCredits: z.array(z.object({ id: aboutShort, name: aboutShort, url: aboutUrl, desc: aboutText }).strict()).max(100),
  openDataFootnote: aboutText, faqIntro: aboutText,
  faqs: z.array(z.object({ id: aboutShort, question: aboutShort, answer: aboutText }).strict()).max(100),
  optOutTitle: aboutShort, optOutNotice: aboutText, optOutHideTitle: aboutShort, optOutHideDesc: aboutText,
  optOutRemoveTitle: aboutShort, optOutRemoveDesc: aboutText, disclaimer: aboutText, license: aboutShort, repositoryUrl: aboutUrl,
}).strict();
export function mergeAboutPageConfig(raw: unknown, profile = getSiteProfileConfig().config): AboutPageConfig {
  const result = {
    ...structuredClone(DEFAULT_ABOUT_PAGE_CONFIG),
    pageTitle: profile.name,
    pageSubtitle: profile.subtitle,
    streamerName: profile.streamerName,
    introBody: DEFAULT_ABOUT_PAGE_CONFIG.introBody.replace(siteConfig.streamerName, () => profile.streamerName),
    streamerUid: profile.streamerUid,
    streamerRoomId: profile.streamerRoomId,
    disclaimer: profile.disclaimer,
    repositoryUrl: profile.repositoryUrl,
  };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return result;
  for (const key of Object.keys(aboutPageConfigSchema.shape) as Array<keyof AboutPageConfig>) {
    const parsed = aboutPageConfigSchema.shape[key].safeParse((raw as Record<string, unknown>)[key]);
    if (parsed.success) (result as unknown as Record<string, unknown>)[key] = parsed.data;
  }
  return result;
}
export async function getAboutPageConfig(db: DbClient) {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, ABOUT_PAGE_CONFIG_KEY));
  let raw: unknown = null;
  if (row) try { raw = JSON.parse(row.valueJson); } catch { /* fallback */ }
  return { config: mergeAboutPageConfig(raw, getSiteProfileConfig(db).config), customized: !!row, updatedAt: row?.updatedAt ?? null };
}
export async function saveAboutPageConfig(db: DbClient, raw: unknown) {
  const config = aboutPageConfigSchema.parse(raw);
  const updatedAt = new Date().toISOString();
  await db.insert(siteSettings).values({ key: ABOUT_PAGE_CONFIG_KEY, valueJson: JSON.stringify(config), updatedAt })
    .onConflictDoUpdate({ target: siteSettings.key, set: { valueJson: JSON.stringify(config), updatedAt } });
  return { config, customized: true, updatedAt };
}
export async function resetAboutPageConfig(db: DbClient) {
  await db.delete(siteSettings).where(eq(siteSettings.key, ABOUT_PAGE_CONFIG_KEY));
  return { config: mergeAboutPageConfig(null, getSiteProfileConfig(db).config), customized: false, updatedAt: null };
}

export const WORK_LOOKUP_CONFIG_KEY = "work_lookup_config";
export const DEFAULT_WORK_LOOKUP_CONFIG: WorkLookupConfig = {
  providers: {
    bangumi: { enabled: true, apiBaseUrl: null, imageBaseUrl: null, maxResults: 16 },
    steam: { enabled: true, apiBaseUrl: null, imageBaseUrl: null, maxResults: 6 },
    tmdb: { enabled: true, apiBaseUrl: null, imageBaseUrl: null, maxResults: 8 },
    anilist: { enabled: true, apiBaseUrl: null, imageBaseUrl: null, maxResults: 8 },
    igdb: { enabled: true, apiBaseUrl: null, imageBaseUrl: null, maxResults: 10 },
    vndb: { enabled: true, apiBaseUrl: null, imageBaseUrl: null, maxResults: 8 },
    steamgriddb: { enabled: true, apiBaseUrl: null, imageBaseUrl: null, maxResults: 10 },
  },
  categoryProviders: { all: ["bangumi", "tmdb", "igdb", "steam", "vndb"], anime: ["bangumi", "tmdb"],
    game: ["igdb", "steam", "bangumi", "vndb"], movie: ["tmdb", "bangumi"], series: ["tmdb", "bangumi"],
    video_series: ["bangumi", "tmdb"], other: ["bangumi", "tmdb", "igdb", "steam", "vndb"] },
  enrichTmdbTvEpisodes: true,
  ranking: { hasEpisodesWeight: 40, hasReleaseDateWeight: 15, hasOriginalTitleWeight: 10, hasDualArtworkWeight: 15, hasAnyArtworkWeight: 5, demoteUnmatchedNoise: true },
};
const baseUrl = z.string().trim().refine((value) => {
  if (!value) return true;
  try {
    const u = new URL(value); const host = u.hostname.toLowerCase().replace(/\.$/, "");
    return u.protocol === "https:" && !u.username && !u.password && !u.search && !u.hash &&
      host !== "localhost" && !host.endsWith(".localhost") && !host.endsWith(".local") &&
      !host.startsWith("[") && !/^\d+\.\d+\.\d+\.\d+$/.test(host) && host.includes(".");
  } catch { return false; }
}, "必须使用公开的 HTTPS 地址").transform((value) => value ? value.replace(/\/+$/, "") : null).nullable();
const providerPatch = z.object({ enabled: z.boolean().optional(), apiBaseUrl: baseUrl.optional(), imageBaseUrl: baseUrl.optional(), maxResults: z.number().int().min(1).max(30).optional() }).strict();
const order = z.array(z.enum(["bangumi", "steam", "tmdb", "igdb", "vndb"])).refine((x) => new Set(x).size === x.length, "不能重复");
const weight = z.number().finite().min(0).max(200);
const rankingPatch = z.object({ hasEpisodesWeight: weight.optional(), hasReleaseDateWeight: weight.optional(), hasOriginalTitleWeight: weight.optional(),
  hasDualArtworkWeight: weight.optional(), hasAnyArtworkWeight: weight.optional(), demoteUnmatchedNoise: z.boolean().optional() }).strict();
const categoryOrderPatch = z.object({ all: order.optional(), anime: order.optional(),
  game: order.optional(), movie: order.optional(), series: order.optional(), video_series: order.optional(), other: order.optional() }).strict();
export const workLookupConfigPatchSchema = z.object({
  providers: z.object({ bangumi: providerPatch.optional(), steam: providerPatch.optional(), tmdb: providerPatch.optional(), anilist: providerPatch.optional(), igdb: providerPatch.optional(), vndb: providerPatch.optional(), steamgriddb: providerPatch.optional() }).strict().optional(),
  categoryProviders: categoryOrderPatch.optional(), enrichTmdbTvEpisodes: z.boolean().optional(), ranking: rankingPatch.optional(),
}).strict();

// Validate each persisted field independently so a stale or corrupt field cannot invalidate its siblings.
export function mergeWorkLookupConfig(raw: unknown): WorkLookupConfig {
  const result: WorkLookupConfig = structuredClone(DEFAULT_WORK_LOOKUP_CONFIG);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return result;
  const data = raw as Record<string, any>;
  for (const provider of Object.keys(result.providers) as Array<keyof WorkLookupConfig["providers"]>) {
    const entry = data.providers?.[provider];
    if (!entry || typeof entry !== "object") continue;
    for (const field of ["enabled", "apiBaseUrl", "imageBaseUrl", "maxResults"] as const) {
      if (!(field in entry)) continue;
      const validated = providerPatch.safeParse({ [field]: entry[field] });
      if (validated.success) Object.assign(result.providers[provider], validated.data);
    }
  }
  for (const category of Object.keys(result.categoryProviders) as Array<keyof WorkLookupConfig["categoryProviders"]>) {
    const parsed = order.safeParse((data.categoryProviders ?? data.categoryOrder)?.[category]); if (parsed.success) result.categoryProviders[category] = parsed.data;
  }
  for (const field of Object.keys(result.ranking)) {
    const parsed = rankingPatch.safeParse({ [field]: data.ranking?.[field] });
    if (parsed.success && data.ranking?.[field] !== undefined) Object.assign(result.ranking, parsed.data);
  }
  if (typeof data.enrichTmdbTvEpisodes === "boolean") result.enrichTmdbTvEpisodes = data.enrichTmdbTvEpisodes;
  return result;
}
export async function getWorkLookupConfig(db: DbClient): Promise<{ config: WorkLookupConfig; customized: boolean; updatedAt: string | null }> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, WORK_LOOKUP_CONFIG_KEY));
  if (!row) return { config: mergeWorkLookupConfig(null), customized: false, updatedAt: null };
  let raw: unknown; try { raw = JSON.parse(row.valueJson); } catch { raw = null; }
  return { config: mergeWorkLookupConfig(raw), customized: true, updatedAt: row.updatedAt };
}
export async function saveWorkLookupConfig(db: DbClient, patch: unknown): Promise<{ config: WorkLookupConfig; customized: boolean; updatedAt: string }> {
  const parsed = workLookupConfigPatchSchema.parse(patch); const current = (await getWorkLookupConfig(db)).config;
  const merged = { ...current, ...parsed, providers: { ...current.providers }, categoryProviders: { ...current.categoryProviders, ...parsed.categoryProviders }, ranking: { ...current.ranking, ...parsed.ranking } };
  for (const provider of Object.keys(current.providers) as Array<keyof WorkLookupConfig["providers"]>) Object.assign(merged.providers[provider], parsed.providers?.[provider]);
  const config = mergeWorkLookupConfig(merged); const updatedAt = new Date().toISOString();
  await db.insert(siteSettings).values({ key: WORK_LOOKUP_CONFIG_KEY, valueJson: JSON.stringify(config), updatedAt })
    .onConflictDoUpdate({ target: siteSettings.key, set: { valueJson: JSON.stringify(config), updatedAt } });
  return { config, customized: true, updatedAt };
}
export async function resetWorkLookupConfig(db: DbClient): Promise<{ config: WorkLookupConfig; customized: boolean; updatedAt: null }> {
  await db.delete(siteSettings).where(eq(siteSettings.key, WORK_LOOKUP_CONFIG_KEY));
  return { config: mergeWorkLookupConfig(null), customized: false, updatedAt: null };
}

export const STREAM_QUICK_TAGS_SETTING_KEY = "stream_quick_tags";
export const CLIP_FILTER_CONFIG_SETTING_KEY = "clip_filter_config";
export const streamQuickTagsSchema = z.array(z.string().trim().min(1).max(100)).max(100)
  .refine(tags => new Set(tags).size === tags.length, "不能重复");
const optionalThreshold = z.number().int().nonnegative().nullable().optional();
export const EFFECTIVE_CLIP_FILTER_DEFAULTS = {
  minDurationSec: 20, maxDurationSec: 2700, minViews: null as number | null, maxPerWork: 12, maxPerStream: 8,
  excludeKeywords: ["MMD", "手书", "AI翻唱", "鬼畜", "描改", "模型展示", "生贺企划", "切片征集", "二创混剪"],
  scoring: { ...CLIP_SCORING_DEFAULTS },
};
const clipScoringConfigSchema = z.object({
  minRuleScoreForAi: z.number().nonnegative().optional(),
  autoPublishMinScore: z.number().nonnegative().optional(),
  officialCredit: z.number().nonnegative().optional(),
  trackedClipperCredit: z.number().nonnegative().optional(),
  repeatUploaderCredit: z.number().nonnegative().optional(),
  repeatUploaderMinClips: z.number().int().nonnegative().optional(),
}).strict();
export const clipFilterConfigSchema = z.object({
  minDurationSec: optionalThreshold, maxDurationSec: optionalThreshold, minViews: optionalThreshold,
  maxPerWork: optionalThreshold, maxPerStream: optionalThreshold,
  excludeKeywords: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
  scoring: clipScoringConfigSchema.optional(),
}).strict().refine(value => (value.minDurationSec ?? EFFECTIVE_CLIP_FILTER_DEFAULTS.minDurationSec) <= (value.maxDurationSec ?? EFFECTIVE_CLIP_FILTER_DEFAULTS.maxDurationSec),
  { message: "最小时长不能大于最大时长", path: ["minDurationSec"] });
export const DEFAULT_CLIP_FILTER_CONFIG: ClipFilterConfig = {};
export function resolveEffectiveClipFilterConfig(config: ClipFilterConfig) {
  const defaults = EFFECTIVE_CLIP_FILTER_DEFAULTS;
  const minDurationSec = config.minDurationSec ?? defaults.minDurationSec;
  const maxDurationSec = Math.max(minDurationSec, config.maxDurationSec ?? defaults.maxDurationSec);
  return {
    minDurationSec,
    maxDurationSec,
    minViews: config.minViews ?? defaults.minViews,
    maxPerWork: config.maxPerWork ?? defaults.maxPerWork,
    maxPerStream: config.maxPerStream ?? defaults.maxPerStream,
    excludeKeywords: [...(config.excludeKeywords ?? defaults.excludeKeywords)],
    scoring: {
      minRuleScoreForAi: config.scoring?.minRuleScoreForAi ?? defaults.scoring.minRuleScoreForAi,
      autoPublishMinScore: config.scoring?.autoPublishMinScore ?? defaults.scoring.autoPublishMinScore,
      officialCredit: config.scoring?.officialCredit ?? defaults.scoring.officialCredit,
      trackedClipperCredit: config.scoring?.trackedClipperCredit ?? defaults.scoring.trackedClipperCredit,
      repeatUploaderCredit: config.scoring?.repeatUploaderCredit ?? defaults.scoring.repeatUploaderCredit,
      repeatUploaderMinClips: config.scoring?.repeatUploaderMinClips ?? defaults.scoring.repeatUploaderMinClips,
    },
  };
}

async function getSetting<T>(db: DbClient, key: string, schema: z.ZodType<T>, fallback: T): Promise<{ config: T; customized: boolean; updatedAt: string | null }> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, key));
  if (!row) return { config: structuredClone(fallback), customized: false, updatedAt: null };
  let raw: unknown; try { raw = JSON.parse(row.valueJson); } catch { raw = null; }
  const parsed = schema.safeParse(raw);
  return { config: parsed.success ? parsed.data : structuredClone(fallback), customized: true, updatedAt: row.updatedAt };
}
async function saveSetting<T>(db: DbClient, key: string, schema: z.ZodType<T>, raw: unknown): Promise<{ config: T; customized: boolean; updatedAt: string }> {
  const config = schema.parse(raw);
  const updatedAt = new Date().toISOString();
  await db.insert(siteSettings).values({ key, valueJson: JSON.stringify(config), updatedAt })
    .onConflictDoUpdate({ target: siteSettings.key, set: { valueJson: JSON.stringify(config), updatedAt } });
  return { config, customized: true, updatedAt };
}
async function resetSetting<T>(db: DbClient, key: string, fallback: T): Promise<{ config: T; customized: boolean; updatedAt: null }> {
  await db.delete(siteSettings).where(eq(siteSettings.key, key));
  return { config: structuredClone(fallback), customized: false, updatedAt: null };
}
export const getStreamQuickTags = (db: DbClient) => getSetting(db, STREAM_QUICK_TAGS_SETTING_KEY, streamQuickTagsSchema, [...siteConfig.defaultStreamQuickTags]);
export const saveStreamQuickTags = (db: DbClient, value: unknown) => saveSetting(db, STREAM_QUICK_TAGS_SETTING_KEY, streamQuickTagsSchema, value);
export const resetStreamQuickTags = (db: DbClient) => resetSetting(db, STREAM_QUICK_TAGS_SETTING_KEY, [...siteConfig.defaultStreamQuickTags]);
export const getClipFilterConfig = (db: DbClient) => getSetting(db, CLIP_FILTER_CONFIG_SETTING_KEY, clipFilterConfigSchema, DEFAULT_CLIP_FILTER_CONFIG);
export const saveClipFilterConfig = (db: DbClient, value: unknown) => saveSetting(db, CLIP_FILTER_CONFIG_SETTING_KEY, clipFilterConfigSchema, value);
export const resetClipFilterConfig = (db: DbClient) => resetSetting(db, CLIP_FILTER_CONFIG_SETTING_KEY, DEFAULT_CLIP_FILTER_CONFIG);

export const VIDEO_SOURCE_PRIORITY_SETTING_KEY = "video_source_priority";
export const DEFAULT_VIDEO_SOURCE_PRIORITY_CONFIG: VideoSourcePriorityConfig = {
  uploaderOrder: [
    { uid: "2132180406", name: "明前奶绿" },
    { uid: "94009831", name: "虚拟JK" },
  ],
};
export const videoSourcePriorityConfigSchema = z.object({
  uploaderOrder: z.array(z.object({
    uid: z.string().trim().regex(/^\d*$/).nullable().transform(value => value || null),
    name: z.string().trim().min(1).max(100),
  }).strict()).max(50).refine(items => {
    const keys = items.map(item => item.uid ? `uid:${item.uid}` : `name:${item.name.toLowerCase()}`);
    return new Set(keys).size === keys.length;
  }, "UP 主优先级不能重复"),
}).strict();
export const getVideoSourcePriorityConfig = (db: DbClient) =>
  getSetting(db, VIDEO_SOURCE_PRIORITY_SETTING_KEY, videoSourcePriorityConfigSchema, DEFAULT_VIDEO_SOURCE_PRIORITY_CONFIG);
export const saveVideoSourcePriorityConfig = (db: DbClient, value: unknown) =>
  saveSetting(db, VIDEO_SOURCE_PRIORITY_SETTING_KEY, videoSourcePriorityConfigSchema, value);
export const resetVideoSourcePriorityConfig = (db: DbClient) =>
  resetSetting(db, VIDEO_SOURCE_PRIORITY_SETTING_KEY, DEFAULT_VIDEO_SOURCE_PRIORITY_CONFIG);
