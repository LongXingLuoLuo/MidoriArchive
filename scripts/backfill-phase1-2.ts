import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fetchSnapshots } from "./backfill/fetch-snapshots";
import { parseGameOpus, parseWatchOpus } from "./backfill/opus-parser";
import { buildReport, reconcile } from "./backfill/reconcile";
import type { CachedVideoView, OfficialReplayArchive, OpusArticleRaw, UkammnadsLive, UpSpaceArchive } from "./backfill/types";

async function main() {
  const args = process.argv.slice(2);
  const value = (flag: string) => { const i = args.indexOf(flag); if (i < 0) return undefined; if (!args[i + 1] || args[i + 1]!.startsWith("--")) throw new Error(`Missing value for ${flag}`); return args[i + 1]; };
  const dir = value("--dir") ?? "data/backfill/cache";
  const limit = value("--view-limit");
  if (limit !== undefined && !/^\d+$/.test(limit)) throw new Error("Invalid --view-limit");
  if (!args.includes("--skip-fetch")) await fetchSnapshots({ dir, refresh: args.includes("--refresh"), refreshViews: args.includes("--refresh-views"), skipViews: args.includes("--skip-views"), allViews: args.includes("--all-views"), viewLimit: limit === undefined ? undefined : Number(limit) });
  const load = async <T>(name: string): Promise<T> => JSON.parse(await readFile(join(dir, name), "utf8")) as T;
  const [channel, watch, game, replays, collections] = await Promise.all([load<{ lives: UkammnadsLive[] }>("ukamnads-channel.json"), load<OpusArticleRaw>("opus-41927307.json"), load<OpusArticleRaw>("opus-45598674.json"), load<OfficialReplayArchive[]>("series-2484684.json"), load<OfficialReplayArchive[]>("naizi-collections.json")]);
  const views: Record<string, CachedVideoView> = {};
  let names: string[] = [];
  try { names = await readdir(join(dir, "video-views")); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  for (const name of names) if (/^BV[0-9A-Za-z]{10}\.json$/.test(name)) views[name.slice(0, -5)] = await load<CachedVideoView>(`video-views/${name}`);
  const upArchives = (await Promise.all((await readdir(dir)).filter(name => /^up-archives-\d+\.json$/.test(name)).map(name => load<UpSpaceArchive[]>(name)))).flat();
  const manifest = reconcile(channel.lives, replays, collections, [...parseWatchOpus(watch), ...parseGameOpus(game)], views, [watch, game], undefined, upArchives);
  const output = join(dir, "..");
  await mkdir(output, { recursive: true });
  await writeFile(join(output, "manifest.json"), JSON.stringify(manifest, null, 2));
  await writeFile(join(output, "report.md"), buildReport(manifest));
}
if (import.meta.main) main().catch(e => { console.error(e); process.exitCode = 1; });
