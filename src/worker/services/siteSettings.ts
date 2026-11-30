import { eq } from "drizzle-orm";
import { z } from "zod";
import type { WorkLookupConfig } from "../../shared/types";
import type { DbClient } from "../db";
import { siteSettings } from "../db/schema";

export const WORK_LOOKUP_CONFIG_KEY = "work_lookup_config";
export const DEFAULT_WORK_LOOKUP_CONFIG: WorkLookupConfig = {
  providers: {
    bangumi: { enabled: true, apiBaseUrl: null, imageBaseUrl: null, maxResults: 16 },
    steam: { enabled: true, apiBaseUrl: null, imageBaseUrl: null, maxResults: 6 },
    tmdb: { enabled: true, apiBaseUrl: null, imageBaseUrl: null, maxResults: 8 },
    anilist: { enabled: true, apiBaseUrl: null, imageBaseUrl: null, maxResults: 8 },
  },
  categoryOrder: { all: ["bangumi", "steam", "tmdb"], anime: ["bangumi", "tmdb"], tokusatsu: ["bangumi", "tmdb"],
    book: ["bangumi"], game: ["steam", "bangumi"], movie: ["tmdb", "bangumi"], drama: ["tmdb", "bangumi"], other: ["bangumi", "tmdb"] },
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
const order = z.array(z.enum(["bangumi", "steam", "tmdb"])).refine((x) => new Set(x).size === x.length, "不能重复");
const weight = z.number().finite().min(0).max(200);
const rankingPatch = z.object({ hasEpisodesWeight: weight.optional(), hasReleaseDateWeight: weight.optional(), hasOriginalTitleWeight: weight.optional(),
  hasDualArtworkWeight: weight.optional(), hasAnyArtworkWeight: weight.optional(), demoteUnmatchedNoise: z.boolean().optional() }).strict();
const categoryOrderPatch = z.object({ all: order.optional(), anime: order.optional(), tokusatsu: order.optional(), book: order.optional(),
  game: order.optional(), movie: order.optional(), drama: order.optional(), other: order.optional() }).strict();
export const workLookupConfigPatchSchema = z.object({
  providers: z.object({ bangumi: providerPatch.optional(), steam: providerPatch.optional(), tmdb: providerPatch.optional(), anilist: providerPatch.optional() }).strict().optional(),
  categoryOrder: categoryOrderPatch.optional(), enrichTmdbTvEpisodes: z.boolean().optional(), ranking: rankingPatch.optional(),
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
  for (const category of Object.keys(result.categoryOrder) as Array<keyof WorkLookupConfig["categoryOrder"]>) {
    const parsed = order.safeParse(data.categoryOrder?.[category]); if (parsed.success) result.categoryOrder[category] = parsed.data;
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
  const merged = { ...current, ...parsed, providers: { ...current.providers }, categoryOrder: { ...current.categoryOrder, ...parsed.categoryOrder }, ranking: { ...current.ranking, ...parsed.ranking } };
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
