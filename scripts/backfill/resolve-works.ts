import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { lookupExternalWorks } from "../../src/server/services/workLookup";
import { selectHighConfidenceWorkCandidate } from "../../src/server/services/ingestReadResolve";
import type { WorkCategory, WorkLookupCandidate, WorkStatus } from "../../src/shared/types";
import type { BackfillManifest, BackfillWorkSpec } from "./types";

export interface WorkOverride { title?: string; category?: WorkCategory; status?: WorkStatus; externalRef?: string; queryTitle?: string; seasonHint?: string; totalEpisodes?: number; coverUrl?: string; posterUrl?: string; aliases?: string[] }
export interface WorkResolution { workKey: string; work: BackfillWorkSpec & WorkOverride; match: WorkLookupCandidate | null; reason: string | null; candidates: WorkLookupCandidate[] }
type Lookup = Awaited<ReturnType<typeof lookupExternalWorks>>;
async function readJson<T>(path: string, fallback: T): Promise<T> {
  try { return JSON.parse(await readFile(path, "utf8")) as T; }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return fallback; throw e; }
}
export async function resolveWorks(dir: string, refresh = false): Promise<WorkResolution[]> {
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as BackfillManifest;
  const overrides = await readJson<Record<string, WorkOverride>>(join(dir, "work-overrides.json"), {});
  const cachePath = join(dir, "cache", "work-lookups.json");
  const cache = await readJson<Record<string, Lookup>>(cachePath, {});
  await mkdir(join(dir, "cache"), { recursive: true });
  const results: WorkResolution[] = [];
  let last = 0;
  for (const original of manifest.works) {
    const workKey = `${original.category}:${original.title}`;
    const override = overrides[workKey] ?? overrides[original.title] ?? {};
    const work = { ...original, ...override, aliases: [...new Set([...original.aliases, ...(override.aliases ?? [])])] };
    const query = override.queryTitle ?? work.title;
    const key = JSON.stringify([work.category, query]);
    let lookup = cache[key];
    if (!lookup || refresh) {
      await new Promise(resolve => setTimeout(resolve, Math.max(0, 350 - (Date.now() - last))));
      last = Date.now();
      lookup = await lookupExternalWorks({ query, category: work.category, tmdbToken: process.env.TMDB_API_TOKEN });
      if (!lookup.warnings.length) {
        cache[key] = lookup;
        await writeFile(cachePath, JSON.stringify(cache, null, 2));
      }
    }
    const selected = selectHighConfidenceWorkCandidate(lookup.items, { queryTitle: query, category: work.category, seasonHint: override.seasonHint });
    results.push({ workKey, work, match: selected.match, reason: selected.reason, candidates: selected.topCandidates });
  }
  await writeFile(join(dir, "work-resolutions.json"), JSON.stringify(results, null, 2));
  const lines = ["# 作品匹配报告", "", "## 自动匹配", ...results.filter(r => r.match).map(r => `- ${r.workKey} → ${r.match!.title} (${r.match!.externalRef})`), "", "## 待人工处理", ...results.filter(r => !r.match).map(r => `- ${r.workKey} (${r.reason})：${r.candidates.map(c => `${c.title} (${c.externalRef})`).join("；") || "无候选"}`)];
  await writeFile(join(dir, "work-lookup-report.md"), lines.join("\n") + "\n");
  return results;
}
