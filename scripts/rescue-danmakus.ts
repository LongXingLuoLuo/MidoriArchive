import { mkdir, readFile, writeFile, rename, unlink } from "node:fs/promises";
import { join, extname } from "node:path";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

type Obj = Record<string, any>;
const args = process.argv.slice(2);
const options = new Map<string, string | boolean>();
for (let i = 0; i < args.length; i++) {
  const key = args[i];
  if (!["--uids", "--out", "--with-covers", "--with-danmakus", "--delay-ms", "--limit", "--from-raw"].includes(key) || options.has(key)) throw new Error(`未知或重复参数: ${key}`);
  if (key === "--with-covers") options.set(key, true);
  else {
    const value = args[++i];
    if (!value || value.startsWith("--")) throw new Error(`${key} 缺少参数`);
    options.set(key, value);
  }
}
const uids = String(options.get("--uids") ?? "2132180406").split(",");
if (uids.some(uid => !/^\d+$/.test(uid))) throw new Error("UID 必须为数字");
const delay = Number(options.get("--delay-ms") ?? 1200);
const limit = options.has("--limit") ? Number(options.get("--limit")) : Infinity;
if (!Number.isSafeInteger(delay) || delay < 0 || !(limit === Infinity || Number.isSafeInteger(limit) && limit > 0)) throw new Error("无效的 --delay-ms 或 --limit");
const mode = options.get("--with-danmakus");
if (mode && mode !== "paid" && mode !== "all") throw new Error("--with-danmakus 只能是 paid 或 all");
if (options.has("--from-raw") && uids.length !== 1) throw new Error("--from-raw 仅支持单个 UID");
const beijing = (ms: number) => new Date(ms + 8 * 3600000).toISOString();
const stamp = beijing(Date.now()).slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
const out = String(options.get("--out") ?? `backups/danmakus-${stamp}`);
const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
let lastRequest = 0;
async function request(url: string): Promise<Buffer> {
  for (let attempt = 0; ; attempt++) {
    await sleep(Math.max(0, delay - (Date.now() - lastRequest)));
    lastRequest = Date.now();
    try {
      const headers: Record<string, string> = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" };
      if (new URL(url).hostname.endsWith("hdslb.com")) headers.Referer = "https://live.bilibili.com/";
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
      if (!response.ok) {
        if ((response.status === 429 || response.status >= 500) && attempt < 3) {
          await response.body?.cancel();
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        throw new Error(`HTTP ${response.status}`);
      }
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt < 3 && (error instanceof TypeError || error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError"))) {
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      throw error;
    }
  }
}
async function exists(path: string) {
  try { await readFile(path); return true; } catch (e: any) { if (e.code === "ENOENT") return false; throw e; }
}
async function atomic(path: string, data: string | Uint8Array) {
  const temp = `${path}.tmp`;
  try { await writeFile(temp, data); await rename(temp, path); }
  catch (e) { await unlink(temp).catch(() => {}); throw e; }
}
const json = (x: unknown) => JSON.stringify(x, null, 2) + "\n";
const timestamp = (v: unknown): number | null => {
  if (typeof v !== "number" && (typeof v !== "string" || !v.trim())) return null;
  const n = new Date(v as string | number).getTime();
  return Number.isFinite(n) ? n : null;
};
const sql = (v: unknown): string => v == null ? "NULL" : typeof v === "number" ? Number.isFinite(v) ? String(v) : "NULL" : typeof v === "boolean" ? (v ? "1" : "0") : `'${String(v).replace(/\0/g, "").replace(/'/g, "''")}'`;
const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

async function run(uid: string) {
  const dir = join(out, uid);
  await mkdir(dir, { recursive: true });
  const raw = options.has("--from-raw")
    ? await readFile(String(options.get("--from-raw")))
    : await request(`https://api.ukamnads.icu/api/v2/channel?uId=${encodeURIComponent(uid)}`);
  // Preserve the exact response bytes before parsing or producing derived files.
  if (!options.has("--from-raw")) await atomic(join(dir, "channel-raw.json"), raw);
  const payload = JSON.parse(raw.toString("utf8"));
  if (payload?.code !== 200 || !Array.isArray(payload.data?.lives)) throw new Error(`${uid}: 无效的频道响应`);
  const data = payload.data, channel = data.channel ?? data;
  const records = data.lives.map((value: unknown) => {
    const l: Obj = value && typeof value === "object" && !Array.isArray(value) ? value as Obj : {};
    const startMs = timestamp(l.startDate), stopMs = timestamp(l.stopDate);
    const dt = startMs === null ? null : beijing(startMs);
    const durationSec = startMs !== null && stopMs !== null ? Math.round((stopMs - startMs) / 1000) : null;
    const normalized = {
      liveId: l.liveId ?? null, source: "danmakus", streamerUid: uid, roomId: l.roomId ?? channel.roomId ?? null,
      title: l.title ?? null, parentArea: l.parentArea ?? null, area: l.area ?? null, coverUrl: l.coverUrl ?? null,
      startMs, stopMs, durationSec, streamDate: dt?.slice(0, 10) ?? null, startTime: dt?.slice(11, 16) ?? null,
      isFinish: l.isFinish ?? null, isFull: l.isFull ?? null, isMerged: l.isMerged ?? null,
      eligibleForArchive: l.isFinish === true && durationSec !== null && durationSec >= 300,
      danmakusCount: l.danmakusCount ?? null, totalIncome: l.totalIncome ?? null, watchCount: l.watchCount ?? null,
      likeCount: l.likeCount ?? null, payCount: l.payCount ?? null, interactionCount: l.interactionCount ?? null, maxOnlineCount: l.maxOnlineCount ?? null,
    };
    return { raw: l, normalized };
  }).sort((a: Obj, b: Obj) => (b.normalized.startMs ?? -Infinity) - (a.normalized.startMs ?? -Infinity));
  const lives = records.map((r: Obj) => r.normalized);
  await atomic(join(dir, "lives-normalized.json"), json({ channel, fansHistory: data.fansHistory ?? null, lives }));
  const columns = ["liveId", "streamDate", "startTime", "durationSec", "isFinish", "eligibleForArchive", "parentArea", "area", "title", "danmakusCount", "totalIncome", "watchCount", "coverUrl"];
  await atomic(join(dir, "lives-summary.csv"), "\ufeff" + columns.join(",") + "\r\n" + lives.map((l: Obj) => columns.map(k => csv(l[k])).join(",")).join("\r\n") + "\r\n");
  const now = Date.now(), nowIso = new Date(now).toISOString();
  const statements = records.filter((r: Obj) => r.normalized.liveId != null && String(r.normalized.liveId).trim() && r.normalized.startMs !== null).map((r: Obj) => {
    const l = r.normalized, { versions: _versions, ...rawLive } = r.raw;
    const values = [l.liveId, l.source, l.streamerUid, l.roomId == null ? null : String(l.roomId), l.title, JSON.stringify([{ title: l.title, area: l.area || null, at: l.startMs }]), l.parentArea, l.area, l.coverUrl, l.startMs, l.stopMs, now, l.durationSec, l.streamDate, l.startTime, l.isFinish, l.danmakusCount, l.totalIncome, l.watchCount, JSON.stringify(rawLive), nowIso, nowIso];
    return `INSERT INTO live_sessions (live_id, source, streamer_uid, room_id, title, title_history_json, parent_area, area, cover_url, start_ms, stop_ms, last_seen_ms, duration_sec, stream_date, start_time, is_finish, danmakus_count, total_income, watch_count, raw_json, created_at, updated_at) VALUES (${values.map(sql).join(", ")}) ON CONFLICT(live_id) DO UPDATE SET title=excluded.title, parent_area=excluded.parent_area, area=excluded.area, cover_url=excluded.cover_url, stop_ms=excluded.stop_ms, last_seen_ms=excluded.last_seen_ms, duration_sec=excluded.duration_sec, is_finish=excluded.is_finish, danmakus_count=excluded.danmakus_count, total_income=excluded.total_income, watch_count=excluded.watch_count, raw_json=excluded.raw_json, updated_at=excluded.updated_at;`;
  });
  await atomic(join(dir, "d1-seed-live-sessions.sql"), statements.join("\n") + "\n");
  const dates = lives.map((l: Obj) => l.streamDate).filter(Boolean).sort();
  const manifest: Obj = { fetchedAt: new Date().toISOString(), uid, roomId: channel.roomId ?? null, uName: channel.uName ?? null, rawSha256: sha(raw), rawBytes: raw.length, totalLives: lives.length, eligibleLives: lives.filter((l: Obj) => l.eligibleForArchive).length, earliestDate: dates[0] ?? null, latestDate: dates.at(-1) ?? null, covers: { success: 0, failed: 0, skipped: 0 }, danmakus: { success: 0, failed: 0, skipped: 0 }, errors: [] };
  const saveManifest = () => atomic(join(dir, "manifest.json"), json(manifest));
  await saveManifest();
  const recent = lives.slice(0, limit);
  if (options.has("--with-covers")) {
    const coverDir = join(dir, "covers"); await mkdir(coverDir, { recursive: true });
    const urls = [...new Set([channel.faceUrl, channel.frameUrl, ...recent.map((l: Obj) => l.coverUrl)].filter((v): v is string => typeof v === "string" && !!v))];
    const index: Obj[] = [];
    for (const url of urls) try {
      const ext = extname(new URL(url).pathname).toLowerCase();
      const fileName = sha(url).slice(0, 16) + (/^\.[a-z0-9]{1,10}$/.test(ext) ? ext : ".bin");
      const file = join(coverDir, fileName);
      if (await exists(file)) manifest.covers.skipped++;
      else { await atomic(file, await request(url)); manifest.covers.success++; }
      const matched = recent.filter((l: Obj) => l.coverUrl === url);
      const kind = url === channel.faceUrl ? "face" : url === channel.frameUrl ? "frame" : "cover";
      const usedDates = matched.map((l: Obj) => l.streamDate).filter(Boolean).sort();
      index.push({ file: fileName, kind, url, liveCount: matched.length, earliestDate: usedDates[0] ?? null, latestDate: usedDates.at(-1) ?? null });
    } catch (e) { manifest.covers.failed++; manifest.errors.push({ kind: "cover", url, error: String(e) }); }
    await atomic(join(coverDir, "index.json"), json(index));
    await saveManifest();
  }
  if (mode) {
    const dmDir = join(dir, `danmakus-${mode}`); await mkdir(dmDir, { recursive: true });
    for (const l of recent) {
      try {
        if (!l.liveId || !l.streamDate || !/^[\w-]+$/.test(String(l.liveId))) throw new Error("无效 liveId 或日期");
        const file = join(dmDir, `${l.streamDate}_${l.liveId}.json.gz`);
        if (await exists(file)) { manifest.danmakus.skipped++; continue; }
        const pages: unknown[] = [];
        for (let page = 0; ; page++) {
          const q = new URLSearchParams({ liveId: String(l.liveId), useEmoji: "true", pageNum: String(page), pageSize: "2000" });
          if (mode === "paid") q.set("type", "1");
          const result = JSON.parse((await request(`https://api.ukamnads.icu/api/v2/live?${q}`)).toString("utf8"));
          if (result?.code !== 200 || !result.data || typeof result.data !== "object") throw new Error("无效弹幕响应");
          pages.push(result);
          if (result.data.hasMore !== true) break;
        }
        await atomic(file, gzipSync(json({ liveId: l.liveId, mode, pages })));
        manifest.danmakus.success++;
      } catch (e) { manifest.danmakus.failed++; manifest.errors.push({ kind: "danmakus", liveId: l.liveId, error: String(e) }); }
      await saveManifest();
    }
    await saveManifest();
  }
  console.log(JSON.stringify({ path: dir, ...manifest }, null, 2));
  if (manifest.errors.length) process.exitCode = 1;
}
for (const uid of [...new Set(uids)]) {
  try { await run(uid); } catch (e) { console.error(`${uid}: ${String(e)}`); process.exitCode = 1; }
}
