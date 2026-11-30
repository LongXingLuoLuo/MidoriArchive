import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { createHash } from "node:crypto";
import { parseTimelineText } from "../src/shared/timelineParser.ts";
import type { UploaderDto, WorkDto, StreamDetailDto, StreamCategory, WorkLookupCandidate } from "../src/shared/types.ts";

type Obj = Record<string, any>;
type Video = Obj & { bvid: string; sourceType: string; uploader: UploaderDto; collection: string; tags: string[] };
type Stream = Obj & { startMs: number; stopMs: number; streamDate: string; sources: Video[]; categories: StreamCategory[]; works: WorkDto[] };
const args = process.argv.slice(2);
function option(name: string, fallback: string): string {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  if (!args[i + 1] || args[i + 1].startsWith("--")) throw new Error(`${name} 缺少参数`);
  return args[i + 1];
}
const days = Number(option("--days", "30"));
if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error("--days 须为 1–3650 的整数");
const api = option("--api", "http://127.0.0.1:5173").replace(/\/+$/, "");
const dryRun = args.includes("--dry-run");
const reportOut = option("--report-out", "C:\\Users\\LXLL\\AppData\\Local\\Temp\\opencode\\midori-ingest-recent-report.json");
const now = Date.now(), cutoff = now - days * 86400000, videoCutoff = cutoff - 3 * 86400000;
const report: Obj = { dryRun, days, generatedAt: new Date(now).toISOString(), warnings: [], skippedUploaders: [], uploaders: [], streams: [], unmatchedClips: [], unmatchedArchives: [], proposedWorks: [], timelineQueue: [] };
let cookie = "";
try {
  const vars = await readFile(".dev.vars", "utf8");
  const match = vars.match(/^\s*(?:export\s+)?BILIBILI_COOKIE\s*=\s*(.*?)\s*$/m);
  if (match) cookie = match[1].replace(/^(['"])(.*)\1$/, "$2");
} catch { /* optional */ }
async function local(path: string, method = "GET", body?: unknown): Promise<any> {
  if (dryRun && method !== "GET") throw new Error("dry-run 禁止写请求");
  const response = await fetch(api + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const data: any = await response.json();
  if (!response.ok || data.ok === false) throw new Error(`${path}: HTTP ${response.status} ${data.error ?? ""}`);
  return data;
}
let lastBili = 0;
let lastBiliCode: number | null = null;
async function bili(path: string): Promise<any | null> {
  const delay = Math.max(0, 500 - (Date.now() - lastBili));
  if (delay) await new Promise(resolve => setTimeout(resolve, delay));
  lastBili = Date.now();
  lastBiliCode = null;
  try {
    const headers: Record<string, string> = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", Referer: "https://www.bilibili.com/" };
    if (cookie) headers.Cookie = cookie;
    const r = await fetch("https://api.bilibili.com" + path, { headers, signal: AbortSignal.timeout(15000) });
    if (!r.ok) { lastBiliCode = -r.status; report.warnings.push(`${path}: HTTP ${r.status}`); return null; }
    const data: any = await r.json();
    if (data.code !== 0 && !(path === "/x/web-interface/nav" && data.code === -101 && data.data?.wbi_img)) { lastBiliCode = data.code; report.warnings.push(`${path}: code ${data.code}`); return null; }
    return data.data;
  } catch (e) { report.warnings.push(`${path}: ${String(e)}`); return null; }
}
const query = (obj: Record<string, string | number | boolean>) => new URLSearchParams(Object.entries(obj).map(([k,v]) => [k, String(v)])).toString();
const beijing = (ms: number) => new Date(ms + 8 * 3600000).toISOString().slice(0, 16);
const normalize = (s: string) => s.toLowerCase().replace(/[\p{P}\p{S}\s]/gu, "");
function names(w: WorkDto): string[] {
  return [...new Set([w.title, ...(w.aliases ?? []), w.title.split(/[：:]/)[0]].map(normalize).filter(x => x.length >= 2))];
}
function infer(text: string): StreamCategory[] {
  const rules: [StreamCategory, RegExp][] = [["game",/游戏|实况|通关|健身环|影之刃|影[（）()]*0美学|魂大人|深空当铺|黑神话|打会/],["movie",/电影|观影|恐怖片|布迪秀/],["anime",/番剧|动画|追番|看番|素晴|美好世界/],["tokusatsu",/特摄|奥特曼|假面骑士|伽古拉|红凯/],["chat",/杂谈|聊天|闲聊|吐槽/],["singing",/歌回|歌切|唱歌|翻唱|六等星|可念不可说/],["watch_together",/一起看|同看|看视频|S赛|BLG/i],["dream_flower",/梦境之花/],["radio",/电台/],["collab",/联动|连麦/],["special",/生日回|周年|纪念回|特别企划/]];
  return rules.filter(([,re]) => re.test(text)).map(([c]) => c);
}
function explicitDate(text: string, year: number): string | null {
  const m = text.match(/(?:(20\d{2}|\d{2})[.\/-])?(\d{1,2})[.月\/-](\d{1,2})(?:日)?/);
  if (!m) return null;
  const y = m[1] ? (m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1])) : year;
  const month = Number(m[2]), day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${y}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
}
function archiveMatch(v: Video, streams: Stream[]): Stream | undefined {
  const m = v.title.match(/(\d{4})(?:年|[.\/-])(\d{1,2})(?:月|[.\/-])(\d{1,2})(?:日)?\s*(?:(\d{1,2})点场)?/);
  let matches: Stream[];
  if (m) {
    const day = `${m[1]}-${m[2].padStart(2,"0")}-${m[3].padStart(2,"0")}`;
    if (m[4] !== undefined) {
      const time = Date.parse(`${day}T${m[4].padStart(2,"0")}:00:00+08:00`);
      matches = streams.filter(s => time >= s.startMs - 7200000 && time <= s.stopMs + 7200000);
    } else matches = streams.filter(s => s.streamDate === day);
  } else {
    const time = v.pubdate * 1000 - v.duration * 1000;
    matches = streams.filter(s => time >= s.startMs - 7200000 && time <= s.stopMs + 14400000);
  }
  return matches.length === 1 ? matches[0] : undefined;
}
function streamText(s: Stream): string {
  return [s.title, ...s.sources.flatMap(v => [v.title, v.desc, ...(v.pages ?? []).map((p: Obj) => p.part), ...v.tags, ...(v.timelineTexts ?? []).map((entry: Obj) => entry.text)])].filter(Boolean).join("\n");
}
async function main() {
  const health = await local("/api/health");
  if (!health.ok || health.d1?.connected === false) throw new Error("health 或 D1 不可用");
  await local("/api/admin/me");
  const uploaders: UploaderDto[] = (await local("/api/admin/uploaders?status=active")).items.filter((u: UploaderDto) => u.status === "active" && u.isTracked);
  const official = uploaders.filter(u => u.defaultSourceType === "official");
  const uid = option("--streamer-uid", official.length === 1 ? official[0].uid : "");
  if (!uid) throw new Error("无法唯一识别主播 UID，请传入 --streamer-uid");
  const streamer = uploaders.find(u => u.uid === uid);
  const works: WorkDto[] = (await local("/api/admin/works")).items;
  const summaries: Obj[] = (await local("/api/admin/streams")).items;
  const existing: StreamDetailDto[] = [];
  for (const s of summaries) existing.push((await local(`/api/admin/streams/${encodeURIComponent(s.id)}`)).item);
  const channelResponse = await fetch(`https://api.ukamnads.icu/api/v2/channel?${query({uId: uid})}`, { signal: AbortSignal.timeout(60000) });
  if (!channelResponse.ok) throw new Error(`Danmakus HTTP ${channelResponse.status}`);
  const channel: any = await channelResponse.json();
  const lives: Obj[] = channel.data?.lives ?? channel.lives ?? [];
  if (!Array.isArray(lives)) throw new Error("Danmakus 数据格式异常");
  const streams: Stream[] = lives.filter(l => l.isFinish === true && l.startDate >= cutoff && l.stopDate - l.startDate >= 300000).map(l => {
    const dt = beijing(l.startDate), date = dt.slice(0,10), time = dt.slice(11,16);
    const same = existing.filter(s => s.streamDate === date);
    const near = same.filter(s => s.startTime && Math.abs(Date.parse(`${date}T${s.startTime}:00+08:00`) - l.startDate) <= 90 * 60000);
    const match = near.length === 1 ? near[0] : near.length === 0 && same.length === 1 && !same[0].startTime ? same[0] : undefined;
    return { liveId:l.liveId, title:l.title, streamDate:date, startTime:time, startMs:l.startDate, stopMs:l.stopDate, durationMin:Math.round((l.stopDate-l.startDate)/60000), reusedExistingStreamId:match?.id ?? null, existing:match, sources:[], categories:match?.categories ?? [], works:[] };
  });
  const candidates = new Map<string, Video>();
  const searchUploaders: UploaderDto[] = [];
  for (const uploader of uploaders) {
    const stats: Obj = { uid:uploader.uid, name:uploader.name, candidates:0, matchedOfficial:0, matchedClips:0, unmatchedClips:0 };
    report.uploaders.push(stats);
    const list = await bili(`/x/polymer/web-space/seasons_series_list?${query({mid:uploader.uid,page_num:1,page_size:20})}`);
    if (!list) { report.skippedUploaders.push({uid:uploader.uid,name:uploader.name,reason:"公开合集请求失败"}); continue; }
    const seasons: Obj[] = list.items_lists?.seasons_list ?? [], series: Obj[] = list.items_lists?.series_list ?? [];
    if (!seasons.length && !series.length) {
      if (uploader.defaultSourceType === "archive_group" || uploader.defaultSourceType === "wild_backup") searchUploaders.push(uploader);
      else report.skippedUploaders.push({uid:uploader.uid,name:uploader.name,reason:cookie ? "无公开合集或系列" : "无公开合集且未配置 Cookie"});
      continue;
    }
    const relevant = (name: string) => !!(streamer?.name && (name.includes(streamer.name) || name.includes(streamer.name.slice(-2)))) || /一起看|歌切|录播|回放|切片|吐槽|水友|晚安/.test(name);
    for (const [kind, collections] of [["season",seasons],["series",series]] as const) for (const col of collections) {
      const meta = col.meta ?? col, name = String(meta.name ?? ""), id = meta.season_id ?? meta.series_id;
      if (!id || !(uploader.defaultSourceType === "official" ? (kind === "series" && /直播回放|录播/.test(name)) || (kind === "season" && /切片/.test(name)) : relevant(name))) continue;
      const sourceType = uploader.defaultSourceType === "official" ? (kind === "season" ? "clip" : "official") : uploader.defaultSourceType === "clip" || /切片|歌切/.test(name) ? "clip" : "archive_group";
      const getPage = async (page: number, reverse: boolean) => kind === "season"
        ? await bili(`/x/polymer/web-space/seasons_archives_list?${query({mid:uploader.uid,season_id:id,page_num:page,page_size:30,sort_reverse:reverse})}`)
        : await bili(`/x/series/archives?${query({mid:uploader.uid,series_id:id,only_normal:true,sort:"desc",pn:page,ps:30})}`);
      let reverse = kind === "season";
      let first = await getPage(1, reverse);
      if (kind === "season") {
        const max = (x: any) => Math.max(0, ...(x?.archives ?? []).map((a: Obj) => Number(a.pubdate) || 0));
        if (first && max(first) * 1000 < videoCutoff && Number(first.page?.total ?? meta.total ?? 0) > 30) {
          const other = await getPage(1, false);
          if (max(other) > max(first)) { first = other; reverse = false; }
        }
      }
      for (let page = 1; ; page++) {
        const data = page === 1 ? first : await getPage(page, reverse);
        if (!data) break;
        const archives: Obj[] = data.archives ?? [];
        if (!archives.length) break;
        for (const a of archives) if (a.bvid && a.pubdate * 1000 >= videoCutoff && !candidates.has(a.bvid)) {
          candidates.set(a.bvid, { ...a, bvid:a.bvid, sourceType, uploader, collection:name, tags:[] }); stats.candidates++;
        }
        if (Math.min(...archives.map(a => Number(a.pubdate) || 0)) * 1000 < videoCutoff || archives.length < 30) break;
        if (page >= 100) { report.warnings.push(`${uploader.name}/${name}: 达到翻页安全上限`); break; }
      }
    }
  }
  if (searchUploaders.length) {
    const originalCookie = cookie;
    if (!cookie) {
      const spi = await bili("/x/frontend/finger/spi");
      if (spi?.b_3 && spi?.b_4) cookie = `buvid3=${spi.b_3}; buvid4=${spi.b_4}`;
      else report.warnings.push("无法获取匿名 buvid，跳过 WBI 搜索");
    }
    const nav = cookie ? await bili("/x/web-interface/nav") : null;
    const img = nav?.wbi_img?.img_url?.split("/").pop()?.split(".")[0];
    const sub = nav?.wbi_img?.sub_url?.split("/").pop()?.split(".")[0];
    const table = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
    const key = img && sub ? table.map(i => (img + sub)[i] ?? "").join("").slice(0,32) : "";
    if (!key || key.length !== 32 || !streamer?.name) {
      report.warnings.push("WBI 搜索缺少签名密钥或主播名称");
      for (const uploader of searchUploaders) report.skippedUploaders.push({uid:uploader.uid,name:uploader.name,reason:"WBI 搜索初始化失败"});
    } else {
      let succeeded = false;
      for (let page = 1; page <= 5; page++) {
        const params: Record<string, string> = {keyword:`${streamer.name} 录播`,search_type:"video",order:"pubdate",page_size:"30",page:String(page),wts:String(Math.floor(Date.now()/1000))};
        const encoded = Object.entries(params).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v.replace(/[!'()*]/g,""))}`).join("&");
        const signature = createHash("md5").update(encoded + key).digest("hex");
        const data = await bili(`/x/web-interface/wbi/search/type?${encoded}&w_rid=${signature}`);
        if (!data) break;
        succeeded = true;
        const items: Obj[] = data.result ?? [];
        for (const item of items) {
          const uploader = searchUploaders.find(u => String(item.mid) === u.uid);
          if (!uploader || !item.bvid || Number(item.pubdate) * 1000 < videoCutoff || candidates.has(item.bvid)) continue;
          const duration = String(item.duration ?? "0").split(":").reduce((n: number, part: string) => n * 60 + Number(part), 0);
          candidates.set(item.bvid, {...item, title:String(item.title ?? "").replace(/<[^>]*>/g,""), duration, sourceType:uploader.defaultSourceType, uploader, collection:"WBI 搜索", tags:[]});
          const stats = report.uploaders.find((x: Obj) => x.uid === uploader.uid);
          stats.candidates++;
        }
        if (!items.length || Math.min(...items.map(x => Number(x.pubdate) || 0)) * 1000 < videoCutoff) break;
      }
      if (!succeeded) for (const uploader of searchUploaders) report.skippedUploaders.push({uid:uploader.uid,name:uploader.name,reason:"WBI 搜索失败"});
    }
    cookie = originalCookie;
  }
  for (const s of streams) {
    const bvids = [...candidates.values()].filter(v => v.sourceType === "official" && archiveMatch(v, streams) === s).map(v => v.bvid);
    const byBvid = existing.filter(e => e.sources.some(v => bvids.includes(v.bvid)));
    const found = byBvid.length ? byBvid : existing.filter(e => Math.abs(Date.parse(`${e.streamDate}T00:00:00+08:00`) - Date.parse(`${s.streamDate}T00:00:00+08:00`)) <= 86400000 && normalize(s.title).length >= 5 && normalize(e.title).includes(normalize(s.title)));
    if (found.length === 1) { s.existing = found[0]; s.reusedExistingStreamId = found[0].id; s.categories = found[0].categories; }
    else if (found.length > 1) throw new Error(`已有场次去重存在歧义：${s.streamDate} ${s.title}`);
  }
  const reusedIds = streams.map(s => s.reusedExistingStreamId).filter(Boolean);
  if (new Set(reusedIds).size !== reusedIds.length) throw new Error("多个直播匹配到同一已有场次，拒绝写入");
  for (const v of candidates.values()) if (v.sourceType !== "clip") {
    const s = archiveMatch(v, streams);
    if (s) { v.matchReason = "录播日期/时间区间唯一匹配"; s.sources.push(v); }
    else report.unmatchedArchives.push({bvid:v.bvid,title:v.title,uploader:v.uploader.name});
  }
  const clips = [...candidates.values()].filter(v => {
    if (v.sourceType !== "clip") return false;
    const prefix = v.title.match(/^【([^】]+)】/);
    return !prefix || !streamer?.name || prefix[1].includes(streamer.name) || prefix[1].includes(streamer.name.slice(-2));
  }).sort((a,b) => b.pubdate - a.pubdate).slice(0, 150);
  for (const v of clips) {
    const detail = await bili(`/x/web-interface/view?${query({bvid:v.bvid})}`);
    if (!detail) { v.detailUnavailable = true; continue; }
    Object.assign(v, detail, { pic:String(detail.pic ?? "").replace(/^http:/, "https:") });
  }
  for (const v of clips.filter(v => !v.detailUnavailable).sort((a,b) => (b.stat?.view ?? 0) - (a.stat?.view ?? 0) || b.pubdate - a.pubdate)) {
    const text = `${v.title}\n${v.desc ?? ""}\n${v.tags.join(" ")}`, pub = v.pubdate * 1000;
    const descDate = (v.desc ?? "").split(/\r?\n/, 1)[0].match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
    const date = descDate ? `${descDate[1]}-${descDate[2].padStart(2,"0")}-${descDate[3].padStart(2,"0")}` : explicitDate(text, Number(beijing(pub).slice(0,4)));
    let matches: Stream[] = [];
    let reason = "";
    if (date) { matches = streams.filter(s => s.streamDate === date); reason = `明确日期 ${date}`; }
    else {
      const eligible = streams.filter(s => s.startMs <= pub && pub <= s.stopMs + 72 * 3600000);
      const norm = normalize(text);
      matches = eligible.filter(s => works.some(w => names(w).some(n => norm.includes(n) && normalize(streamText(s)).includes(n))));
      reason = "作品关键词唯一命中";
      if (!matches.length) { matches = eligible.filter(s => s.streamDate === beijing(pub).slice(0,10) && pub - s.startMs <= 36 * 3600000); reason = "投稿同日唯一场次"; }
    }
    const existingClips = matches.length === 1 ? (matches[0].existing?.sources ?? []).filter((source: Obj) => source.sourceType === "clip") : [];
    const selectedIds = new Set([...existingClips.map((source: Obj) => source.bvid), ...(matches[0]?.sources ?? []).filter(source => source.sourceType === "clip").map(source => source.bvid)]);
    if (matches.length === 1 && (selectedIds.has(v.bvid) || selectedIds.size < 4)) { v.matchReason = reason; matches[0].sources.push(v); }
    else if (matches.length === 1) report.unmatchedClips.push({bvid:v.bvid,title:v.title,uploader:v.uploader.name,reason:"场次切片数量达到上限 4"});
    else report.unmatchedClips.push({bvid:v.bvid,title:v.title,uploader:v.uploader.name,reason:date ? `日期 ${date} 非唯一匹配` : "缺乏唯一可靠线索"});
  }
  let replyFailures = 0;
  for (const s of streams) for (const v of s.sources) {
    const detail = v.sourceType === "clip" ? v : await bili(`/x/web-interface/view?${query({bvid:v.bvid})}`);
    if (!detail) { v.detailUnavailable = true; continue; }
    Object.assign(v, detail, { pic: String(detail.pic ?? "").replace(/^http:/, "https:") });
    if (v.sourceType === "official" || v.sourceType === "archive_group") {
      let reply: any = null;
      if (replyFailures < 2) {
        reply = await bili(`/x/v2/reply/main?${query({type:1,oid:v.aid,mode:3,ps:5})}`);
        replyFailures = [-403,-352,-412].includes(lastBiliCode ?? 0) ? replyFailures + 1 : 0;
        if (replyFailures === 2) report.warnings.push("评论接口连续风控，已熔断");
      }
      const texts = [
        {text:v.desc,source:"desc",authorUid:null,authorName:null},
        ...(reply?.replies ?? []).map((r: Obj) => ({text:r.content?.message,source:"reply",authorUid:r.member?.mid == null ? null : String(r.member.mid),authorName:r.member?.uname ?? null})),
      ].filter(entry => typeof entry.text === "string" && entry.text);
      v.timelineTexts = texts.filter(entry => parseTimelineText(entry.text).segments.length >= 2);
      for (const entry of v.timelineTexts) report.timelineQueue.push({bvid:v.bvid,...entry,segments:parseTimelineText(entry.text).segments});
    }
  }
  const proposed = new Map<string, WorkLookupCandidate>();
  for (const s of streams) {
    const text = streamText(s), norm = normalize(text);
    s.categories = [...new Set([...s.categories, ...infer(text)])];
    s.works = works.filter(w => names(w).some(n => norm.includes(n)));
    if (/素晴|达克尼斯|惠惠/.test(text)) {
      const choices = works.filter(w => w.title.includes("为美好的世界献上祝福"));
      const preferred = choices.find(w => w.progressStatus === "in_progress") ?? choices.find(w => /第一季|第1季/.test(w.title)) ?? choices[0];
      if (preferred) { s.works = s.works.filter(w => !choices.includes(w)); s.works.push(preferred); }
    }
    if (/偶不奥特曼|伽古拉|红凯/.test(norm)) {
      const w = works.find(w => w.title.includes("欧布奥特曼") && /起源传奇|原生之初/.test(w.title)) ?? works.find(w => w.title.includes("欧布奥特曼")); if (w && !s.works.includes(w)) s.works.push(w);
    }
    const candidateTitles = new Set<string>();
    for (const v of s.sources) {
      if (/歌切|翻唱/.test(v.collection) && !/游戏|电影|番剧|特摄/.test(`${v.title} ${v.desc}`)) continue;
      for (const m of `${v.title}\n${v.desc ?? ""}`.matchAll(/《([^《》]{2,30})》/g)) candidateTitles.add(m[1].trim());
    }
    if (/影之刃|魂大人|影[（）()]*0美学/.test(text)) candidateTitles.add("影之刃零");
    if (/健身环/.test(text)) candidateTitles.add("健身环大冒险");
    if (/逃出布迪秀|布迪秀/.test(text)) candidateTitles.add("逃出布迪秀");
    s.proposedWorks = [];
    for (const title of candidateTitles) {
      if (works.some(w => names(w).includes(normalize(title)))) continue;
      let candidate = proposed.get(normalize(title));
      if (!candidate) {
        try {
          const lookup = await local(`/api/admin/works/lookup?${query({q:title,category:"all"})}`);
          for (const warning of lookup.warnings ?? []) report.warnings.push(`lookup ${title}: ${warning}`);
          candidate = lookup.items.find((x: WorkLookupCandidate) => [x.title,x.originalTitle,...(x.aliases ?? [])].some(n => n && [normalize(n), normalize(n.split(/[：:]/)[0])].includes(normalize(title))) && x.coverUrl && x.posterUrl);
          if (candidate) { proposed.set(normalize(title), candidate); report.proposedWorks.push({query:title,...candidate}); }
        } catch (e) { report.warnings.push(`lookup ${title}: ${String(e)}`); }
      }
      if (candidate) s.proposedWorks.push(candidate);
    }
  }
  for (const s of streams) for (const v of s.sources) {
    const stats = report.uploaders.find((x: Obj) => x.uid === v.uploader.uid);
    if (v.sourceType === "clip") stats.matchedClips++; else stats.matchedOfficial++;
  }
  for (const v of report.unmatchedClips) { const stats = report.uploaders.find((x: Obj) => x.name === v.uploader); if (stats) stats.unmatchedClips++; }
  report.streams = streams;
  report.summary = { streams:streams.length, reused:streams.filter(s => s.reusedExistingStreamId).length, official:streams.flatMap(s => s.sources).filter(v => v.sourceType === "official").length, clips:streams.flatMap(s => s.sources).filter(v => v.sourceType === "clip").length, unmatchedClips:report.unmatchedClips.length, existingWorks:new Set(streams.flatMap(s => s.works.map(w => w.id))).size, proposedWorks:report.proposedWorks.length, missingWorkClues:streams.filter(s => !s.works.length && !s.proposedWorks.length).length };
  report.summary.timelineContributors = [];
  if (!dryRun) {
    let contributors: Obj[] | null = null;
    const thankTimelineAuthor = async (entry: Obj) => {
      if (entry.source !== "reply" || !entry.authorUid) return;
      contributors ??= (await local("/api/admin/contributors")).items;
      let contributor = contributors!.find(c => c.uid === entry.authorUid);
      if (!contributor) {
        const payload: Obj = {uid:entry.authorUid,role:"课代表",contributionNote:"评论区时间轴整理"};
        try { contributor = (await local("/api/admin/contributors", "POST", payload)).item; }
        catch (firstError) {
          if (!entry.authorName) throw firstError;
          contributor = (await local("/api/admin/contributors", "POST", {...payload,name:entry.authorName})).item;
        }
        contributors!.push(contributor!);
      }
      if (!report.summary.timelineContributors.some((c: Obj) => c.uid === entry.authorUid)) report.summary.timelineContributors.push({uid:entry.authorUid,name:entry.authorName ?? contributor?.name ?? null});
    };
    const workIds = new Map(works.filter(w => w.externalRef).map(w => [w.externalRef!, w.id]));
    for (const p of report.proposedWorks) {
      if (p.existingWorkId) { workIds.set(p.externalRef, p.existingWorkId); continue; }
      if (!workIds.has(p.externalRef)) {
        const result = await local("/api/admin/works", "POST", {title:p.title,category:p.category,aliases:p.aliases,totalEpisodes:p.totalEpisodes,externalRef:p.externalRef,coverUrl:p.coverUrl,posterUrl:p.posterUrl,progressStatus:"in_progress"});
        workIds.set(p.externalRef, result.item.id);
      }
    }
    for (const s of streams) {
      let id = s.reusedExistingStreamId;
      if (!id) {
        const result = await local("/api/admin/streams", "POST", {streamDate:s.streamDate,startTime:s.startTime,title:s.title,status:"draft",categories:s.categories});
        id = result.item.id;
        s.createdStreamId = id;
      } else if (s.categories.some(c => !s.existing.categories.includes(c))) {
        await local(`/api/admin/streams/${encodeURIComponent(id)}`, "PATCH", {categories:s.categories});
      }
      const existingSources = new Set((s.existing?.sources ?? []).map((v: Obj) => v.bvid));
      for (const v of s.sources) {
        if (existingSources.has(v.bvid) || v.detailUnavailable) continue;
        const result = await local(`/api/admin/streams/${encodeURIComponent(id)}/sources`, "POST", {bvid:v.bvid,title:v.title,uploaderId:v.uploader.id,uploaderName:v.uploader.name,uploaderUid:v.uploader.uid,sourceType:v.sourceType,coverUrl:v.pic || null,pages:(v.pages ?? []).map((p: Obj) => ({page:p.page,part:p.part,durationSec:p.duration}))});
        existingSources.add(v.bvid);
        if ((v.sourceType === "official" || v.sourceType === "archive_group") && v.timelineTexts?.[0]) {
          const entry = v.timelineTexts[0];
          const imported = await local(`/api/admin/streams/${encodeURIComponent(id)}/segments/import`, "POST", {sourceId:result.item.id,rawText:entry.text,mode:"append"});
          if (imported.importedCount > 0) await thankTimelineAuthor(entry);
        }
      }
      const linked = new Set((s.existing?.works ?? []).map((w: Obj) => w.workId));
      for (const workId of [...s.works.map(w => w.id), ...s.proposedWorks.map((p: WorkLookupCandidate) => workIds.get(p.externalRef))]) {
        if (!workId || linked.has(workId)) continue;
        await local(`/api/admin/streams/${encodeURIComponent(id)}/works/${encodeURIComponent(workId)}`, "PUT", {});
        linked.add(workId);
      }
    }
  }
}
try { await main(); } catch (e) { report.error = String(e); process.exitCode = 1; }
await mkdir(dirname(reportOut), { recursive:true });
await writeFile(reportOut, JSON.stringify(report, null, 2), "utf8");
console.log(JSON.stringify({summary:report.summary, error:report.error, reportOut}, null, 2));
