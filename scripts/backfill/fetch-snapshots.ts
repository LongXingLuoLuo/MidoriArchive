import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { normalizeBvid } from "../../src/shared/bilibili";
import { parseGameOpus, parseWatchOpus } from "./opus-parser";
import type { CachedVideoView, OpusArticleRaw } from "./types";

export interface FetchOptions { dir: string; refresh?: boolean; refreshViews?: boolean; skipViews?: boolean; allViews?: boolean; viewLimit?: number }
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
let lastRequest = 0;
async function request(url: string, interval: number, viewBvid?: string): Promise<unknown> {
  for (let attempt = 0; attempt < 6; attempt++) {
    await sleep(Math.max(0, interval - (Date.now() - lastRequest)));
    lastRequest = Date.now();
    const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0", Referer: "https://www.bilibili.com/" } });
    let json: { code?: number; message?: string; data?: unknown };
    try { json = await response.json() as typeof json; } catch { json = {}; }
    if (response.status === 412 || response.status === 429 || json.code === -509 || json.code === 412 || json.code === 429) {
      if (attempt === 5) throw new Error(`Rate limited: ${url}`);
      await sleep(interval * 2 ** (attempt + 1));
      continue;
    }
    if (viewBvid && json.code !== undefined && [-404, 62002, 62004, -403, 62012].includes(json.code)) {
      return { bvid: viewBvid, missing: true, code: json.code, ...(json.message !== undefined ? { message: json.message } : {}) } satisfies CachedVideoView;
    }
    if (!response.ok || (json.code !== 0 && json.code !== 200)) throw new Error(`Request failed ${response.status} ${json.code}: ${json.message ?? url}`);
    if (json.data == null) throw new Error(`Missing data: ${url}`);
    return json.data;
  }
  throw new Error(`Failed: ${url}`);
}
async function cached<T>(path: string, refresh: boolean, loader: () => Promise<T>): Promise<T> {
  if (!refresh) { try { return JSON.parse(await readFile(path, "utf8")) as T; } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; } }
  const result = await loader();
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  await writeFile(temporary, JSON.stringify(result, null, 2));
  await rename(temporary, path);
  return result;
}
type Page = { archives?: unknown[]; page?: { total?: number }; meta?: { total?: number } };
async function pages(url: (page: number) => string, interval: number): Promise<unknown[]> {
  const result: unknown[] = [];
  for (let n = 1; ; n++) {
    const data = await request(url(n), interval) as Page;
    if (!Array.isArray(data.archives)) throw new Error(`Missing archives on page ${n}`);
    result.push(...data.archives);
    const total = data.page?.total ?? data.meta?.total;
    if (data.archives.length === 0 || (total !== undefined ? result.length >= total : data.archives.length < 100)) break;
  }
  return result;
}
export async function fetchSnapshots(options: FetchOptions): Promise<void> {
  const { dir, refresh = false } = options;
  await cached(join(dir, "ukamnads-channel.json"), refresh, () => request("https://api.ukamnads.icu/api/v2/channel?uId=2132180406", 800));
  const articles: OpusArticleRaw[] = [];
  for (const id of [41927307, 45598674]) articles.push(await cached(join(dir, `opus-${id}.json`), refresh, () => request(`https://api.bilibili.com/x/article/view?id=${id}`, 2000) as Promise<OpusArticleRaw>));
  const series = await cached(join(dir, "series-2484684.json"), refresh, () => pages(n => `https://api.bilibili.com/x/series/archives?mid=2132180406&series_id=2484684&only_normal=true&sort=desc&pn=${n}&ps=100`, 800)) as Array<{ bvid?: string }>;
  const collections = await cached(join(dir, "naizi-collections.json"), refresh, async () => {
    const all: unknown[] = [];
    for (const id of [5681322, 5681329, 8680987]) all.push(...await pages(n => `https://api.bilibili.com/x/polymer/web-space/seasons_archives_list?mid=82679456&season_id=${id}&sort_reverse=false&page_num=${n}&page_size=100`, 800));
    return all;
  }) as Array<{ bvid?: string }>;
  if (options.skipViews) return;
  const entries = [...parseWatchOpus(articles[0]!), ...parseGameOpus(articles[1]!)];
  const listed = new Set([...series, ...collections].flatMap(v => v.bvid ? [normalizeBvid(v.bvid)].filter((id): id is string => id !== null) : []));
  const ids = [...new Set([
    ...entries.flatMap(e => e.links.flatMap(l => {
      const id = l.bvid ? normalizeBvid(l.bvid) : null;
      return id && (options.allViews || !listed.has(id) || (l.anchor.page ?? 1) > 1) ? [id] : [];
    })),
    ...(options.allViews ? [...listed] : []),
  ])];
  let count = 0;
  for (const id of ids) {
    const path = join(dir, "video-views", `${id}.json`);
    if (!options.refreshViews) { try { await readFile(path); continue; } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; } }
    if (options.viewLimit !== undefined && count >= options.viewLimit) break;
    const view = await cached(path, true, () => request(`https://api.bilibili.com/x/web-interface/view?bvid=${id}`, 1200, id) as Promise<CachedVideoView>);
    count++;
    if (view.missing) console.log(`[backfill] ${id} missing (${view.code})`);
    else if (count % 25 === 0) console.log(`[backfill] fetched ${count} video views`);
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const get = (name: string) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
  const limit = get("--view-limit");
  if ((args.includes("--dir") && !get("--dir")) || (args.includes("--view-limit") && (limit === undefined || !/^\d+$/.test(limit)))) {
    console.error("Invalid --dir or --view-limit");
    process.exitCode = 1;
  } else {
    fetchSnapshots({ dir: get("--dir") ?? "data/backfill/cache", refresh: args.includes("--refresh"), refreshViews: args.includes("--refresh-views"), skipViews: args.includes("--skip-views"), allViews: args.includes("--all-views"), viewLimit: limit === undefined ? undefined : Number(limit) }).catch(e => { console.error(e); process.exitCode = 1; });
  }
}
