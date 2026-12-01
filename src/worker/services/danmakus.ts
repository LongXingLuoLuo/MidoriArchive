import { siteConfig } from "../../config/site.config";
import type { DanmakusLiveDto } from "../../shared/types";

type Live = Omit<DanmakusLiveDto, "existingStreamId">;
const cache = new Map<string, { expires: number; items: Live[] }>();
let testFetcher: typeof fetch | undefined;
export function setDanmakusTestFetcher(fetcher?: typeof fetch) { testFetcher = fetcher; }
export function clearDanmakusCache() { cache.clear(); }

const formatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function timestamp(value: unknown): number {
  if (typeof value === "number") return new Date(value).getTime();
  if (typeof value === "string" && value.trim()) return new Date(value).getTime();
  return NaN;
}

export async function fetchDanmakusLives(uid: string = siteConfig.streamerUid, options?: { forceRefresh?: boolean }): Promise<Live[]> {
  const cached = cache.get(uid);
  if (!options?.forceRefresh && cached && cached.expires > Date.now()) return cached.items;
  const response = await (testFetcher ?? fetch)(`https://api.ukamnads.icu/api/v2/channel?uId=${encodeURIComponent(uid)}`, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Danmakus HTTP ${response.status}`);
  const payload = await response.json() as { code?: number; data?: { lives?: unknown }; lives?: unknown };
  const lives = payload?.data?.lives ?? payload?.lives;
  if ((payload.code !== undefined && payload.code !== 200) || !Array.isArray(lives)) throw new Error("Invalid Danmakus response");
  const items: Live[] = [];
  for (const value of lives) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    const startMs = timestamp(row.startDate), stopMs = timestamp(row.stopDate);
    if (row.isFinish !== true || typeof row.liveId !== "string" || !row.liveId.trim() || !Number.isFinite(startMs) || !Number.isFinite(stopMs) || stopMs - startMs < 300_000) continue;
    const parts = Object.fromEntries(formatter.formatToParts(startMs).map(part => [part.type, part.value]));
    items.push({ liveId: row.liveId, title: typeof row.title === "string" ? row.title.trim() : "", streamDate: `${parts.year}-${parts.month}-${parts.day}`, startTime: `${parts.hour}:${parts.minute}`, durationSec: Math.round((stopMs - startMs) / 1000), startMs, stopMs });
  }
  items.sort((a, b) => b.startMs - a.startMs);
  cache.set(uid, { expires: Date.now() + 300_000, items });
  return items;
}
