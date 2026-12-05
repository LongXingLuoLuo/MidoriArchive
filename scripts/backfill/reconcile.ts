import { siteConfig } from "../../src/config/site.config";
import { stripBilibiliImageParams } from "../../src/shared/bilibiliImage";
import type { BackfillManifest, BackfillStreamSpec, CachedVideoView, MergedLiveSession, OfficialReplayArchive, OpusArticleRaw, ParsedOpusEntry, UkammnadsLive, UpSpaceArchive } from "./types";

const normalizedTitle = (s: string) => s.toLowerCase().replace(/【明前奶绿录播】|「明前奶绿」|【奶绿】|【直播录像】|【直播回放】|明前奶绿|录播|(?<!\d)20\d{2}[.年/-]\d{1,2}[.月/-]\d{1,2}日?(?:\s*\d{1,2}点(?:场)?)?(?!\d)|[\s\p{P}\p{S}]/gu, "");
function similarity(a: string, b: string): number {
  a = normalizedTitle(a); b = normalizedTitle(b);
  if (!a || !b) return 0;
  if (a.includes(b) || b.includes(a)) return Math.min(a.length, b.length) / Math.max(a.length, b.length);
  const aa = new Set([...a]), bb = new Set([...b]);
  return [...aa].filter(c => bb.has(c)).length / Math.max(aa.size, bb.size);
}
export function mergeLiveSessions(lives: UkammnadsLive[]): MergedLiveSession[] {
  const merged: MergedLiveSession[] = [];
  for (const live of [...lives].sort((a, b) => a.startDate - b.startDate)) {
    if (!Number.isFinite(live.startDate) || !Number.isFinite(live.stopDate) || live.stopDate < live.startDate) continue;
    const previous = merged.at(-1);
    if (previous && (live.startDate - previous.stopDate <= 600_000 || (live.startDate - previous.stopDate <= 1_200_000 && normalizedTitle(live.title) !== "" && normalizedTitle(live.title) === normalizedTitle(previous.lives.at(-1)!.title)))) {
      previous.stopDate = Math.max(previous.stopDate, live.stopDate);
      previous.lives.push(live);
    } else merged.push({ id: live.liveId, startDate: live.startDate, stopDate: live.stopDate, title: live.title, lives: [live] });
  }
  return merged;
}
function duration(v: number | string): number {
  if (typeof v === "number") return v;
  return v.split(":").reduce((a, s) => a * 60 + Number(s), 0);
}
function titleTime(title: string): number | null {
  const m = title.match(/(20\d{2})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2})点场/);
  if (!m) return null;
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]! - 8);
}
function videoTime(video: OfficialReplayArchive, label = ""): { ms: number; precise: boolean } | undefined {
  const page = "pages" in video && Array.isArray(video.pages) ? video.pages[0]?.part ?? "" : "";
  const make = (year: number, month: number, day: number, hour = 12, minute = 0, second = 0, precise = false) => {
    const local = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    if (local.getUTCFullYear() !== year || local.getUTCMonth() !== month - 1 || local.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return undefined;
    return { ms: local.getTime() - 28_800_000, precise };
  };
  const record = `${page} ${video.title}`.match(/录制-\d+-(20\d{2})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/);
  if (record) return make(+record[1]!, +record[2]!, +record[3]!, +record[4]!, +record[5]!, +record[6]!, true);
  const precise = titleTime(video.title);
  if (precise !== null) return { ms: precise, precise: true };
  const input = `${video.title} ${page} ${label}`;
  const hour = input.match(/(?<!\d)(20\d{2})-(\d{1,2})-(\d{1,2})\s+(\d{1,2})点/);
  if (hour) return make(+hour[1]!, +hour[2]!, +hour[3]!, +hour[4]!, 0, 0, true);
  const full = input.match(/(?<!\d)(20\d{2})[.年/-](\d{1,2})[.月/-](\d{1,2})(?:日)?(?!\d)/);
  if (full) return make(+full[1]!, +full[2]!, +full[3]!);
  const compact = input.match(/(?<!\d)(2\d)(\d{2})(\d{2})(?!\d)/);
  if (compact) return make(2000 + +compact[1]!, +compact[2]!, +compact[3]!);
  const short = input.match(/(?<![\d.])(\d{1,2})\.(\d{1,2})(?![\d.])/);
  if (short && video.pubdate > 0) return make(new Date(video.pubdate * 1000 + 28_800_000).getUTCFullYear(), +short[1]!, +short[2]!);
  return undefined;
}
function matchSession(sessions: MergedLiveSession[], video: OfficialReplayArchive, label = "", strictFallback = false): MergedLiveSession | undefined {
  const score = (s: MergedLiveSession) => {
    const d = duration(video.duration) * 1000;
    const pub = video.pubdate * 1000;
    return similarity(s.title, video.title) * 4 + (d > 0 ? Math.max(0, 1 - Math.abs((s.stopDate - s.startDate) - d) / Math.max(d, s.stopDate - s.startDate)) : 0) + (pub > 0 ? Math.max(0, 1 - Math.abs(pub - s.stopDate) / 86_400_000) : 0);
  };
  const parsedTime = videoTime(video, label);
  const best = (candidates: MergedLiveSession[], fallback = false) => {
    const sorted = [...candidates].sort((a, b) => {
      if (parsedTime?.precise && !fallback) {
        const distance = Math.abs(a.startDate - parsedTime.ms) - Math.abs(b.startDate - parsedTime.ms);
        if (distance) return distance;
      }
      return score(b) - score(a);
    });
    if (sorted.length > 1 && (!parsedTime?.precise || fallback) && Math.abs(score(sorted[0]!) - score(sorted[1]!)) <= 1e-6) return undefined;
    return sorted[0];
  };
  let t = parsedTime?.ms ?? null;
  const date = (video.title + " " + label).match(/(?:^|\D)(2[0-9])(\d{2})(\d{2})(?:\D|$)/);
  if (t === null && date) t = Date.UTC(2000 + +date[1]!, +date[2]! - 1, +date[3]!, 12);
  if (t !== null) {
    if (parsedTime && !parsedTime.precise) {
      const sameDay = sessions.filter(s => Math.floor((s.startDate + 28_800_000) / 86_400_000) === Math.floor((t! + 28_800_000) / 86_400_000));
      if (sameDay.length) return best(sameDay);
    }
    const inWindow = sessions.filter(s => t! >= s.startDate - 3_600_000 && t! <= s.stopDate + 3_600_000);
    if (inWindow.length) return best(inWindow);
    const replayTitle = normalizedTitle(video.title);
    const titleMatches = sessions.filter(s => {
      const title = normalizedTitle(s.title);
      return title.length >= 3 && replayTitle.length >= 3 && (title.includes(replayTitle) || replayTitle.includes(title)) &&
        Math.abs(Math.floor((s.startDate + 28_800_000) / 86_400_000) - Math.floor((t! + 28_800_000) / 86_400_000)) <= 1;
    });
    if (titleMatches.length) return best(titleMatches);
    if (date) {
      const sameDay = sessions.filter(s => Math.floor((s.startDate + 28_800_000) / 86_400_000) === Math.floor((t! + 28_800_000) / 86_400_000));
      if (sameDay.length === 1) return sameDay[0];
    }
  }
  const start = (video.pubdate - duration(video.duration)) * 1000;
  if (!Number.isFinite(start) || start <= 0) return undefined;
  const candidates = sessions.filter(s => strictFallback && !parsedTime
    ? Math.abs(start - s.startDate) <= 4 * 3_600_000 && similarity(s.title, video.title) >= 0.4
    : start >= s.startDate - 3_600_000 && start <= s.stopDate + 3_600_000);
  return candidates.length ? best(candidates, true) : undefined;
}
export function reconcile(lives: UkammnadsLive[], replays: OfficialReplayArchive[], collections: OfficialReplayArchive[], entries: ParsedOpusEntry[], views: Record<string, CachedVideoView> = {}, articles: OpusArticleRaw[] = [], minDate = "2022-06-01", upArchives: UpSpaceArchive[] = []): BackfillManifest {
  const cutoff = Date.parse(`${minDate}T00:00:00+08:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(minDate) || !Number.isFinite(cutoff)) throw new Error(`Invalid minDate: ${minDate}`);
  const sessions = mergeLiveSessions(lives.filter(live => live.startDate >= cutoff));
  const videoStart = (v: OfficialReplayArchive, label = ""): number | undefined => {
    const explicit = videoTime(v, label);
    if (explicit) return explicit.ms;
    const seconds = duration(v.duration);
    return v.pubdate > 0 && Number.isFinite(seconds) ? (v.pubdate - Math.max(0, seconds)) * 1000 : undefined;
  };
  const streamMap = new Map<string, BackfillStreamSpec>();
  const replaySessions = new Map<string, MergedLiveSession>();
  const inferredSessions = new Map<string, MergedLiveSession>();
  const opusVideoSessions = new Map<string, MergedLiveSession>();
  const anomalies = entries.flatMap(e => e.anomalies.map(a => ({ ...a, ...(["missing_bvid", "invalid_bvid", "broken_bvid"].includes(a.type) ? { workKey: `${e.category}:${e.title}` } : {}) })));
  const getStream = (s: MergedLiveSession) => {
    let stream = streamMap.get(s.id);
    if (!stream) {
      stream = { id: s.id, startDate: s.startDate, stopDate: s.stopDate, title: s.title, quickTags: [...siteConfig.defaultStreamQuickTags].filter(t => s.title.includes(t)), videos: [], ...(s.id.startsWith("replay-gap:") ? { inferredFromReplay: true } : {}) };
      streamMap.set(s.id, stream);
    }
    return stream;
  };
  const addVideo = (s: MergedLiveSession, v: OfficialReplayArchive) => {
    const stream = getStream(s);
    let video = stream.videos.find(x => x.bvid === v.bvid);
    if (!video) {
      const cachedView = views[v.bvid];
      const view = cachedView?.missing ? undefined : cachedView;
      const owner = view?.owner ?? v.owner ?? (replays.some(x => x.bvid === v.bvid) ? { mid: Number(siteConfig.streamerUid), name: siteConfig.streamerName } : collections.some(x => x.bvid === v.bvid) ? { mid: 82679456, name: "明前奶姊" } : undefined);
      const pic = view?.pic ?? v.pic;
      const coverUrl = pic ? stripBilibiliImageParams(pic.replace(/^http:\/\//i, "https://")) : null;
      const seconds = duration(view?.duration ?? v.duration);
      const pages = view?.pages?.length ? view.pages : Number.isFinite(seconds) && seconds > 0 ? [{ page: 1, part: v.title, duration: seconds }] : [];
      video = { bvid: v.bvid, title: v.title, partIndex: 0, works: [], ...(cachedView?.missing ? { availability: "broken" } : {}), uploaderUid: owner ? String(owner.mid) : null, uploaderName: owner?.name ?? null, coverUrl, pages };
      stream.videos.push(video);
    }
    for (const tag of siteConfig.defaultStreamQuickTags) if (v.title.includes(tag) && !stream.quickTags.includes(tag)) stream.quickTags.push(tag);
    return video;
  };
  for (const replay of [...replays].sort((a, b) => (titleTime(a.title) ?? Infinity) - (titleTime(b.title) ?? Infinity))) {
    const replayView = views[replay.bvid];
    const start = videoStart(replayView && !replayView.missing ? replayView : replay);
    if (start !== undefined && start < cutoff) continue;
    let s = matchSession(sessions.filter(x => !x.id.startsWith("replay-gap:")), replay);
    const t = titleTime(replay.title);
    if (!s && t !== null && !sessions.some(x => !x.id.startsWith("replay-gap:") && t >= x.startDate - 8 * 3600000 && t <= x.stopDate + 8 * 3600000)) {
      const d = Math.max(0, duration(replay.duration) * 1000);
      const previous = sessions.find(x => x.id.startsWith("replay-gap:") && t >= x.startDate && t - x.stopDate <= 8 * 3600000 && similarity(x.title, replay.title) >= 0.7);
      if (previous) { previous.stopDate = Math.max(previous.stopDate, t + d); s = previous; const stream = streamMap.get(previous.id); if (stream) stream.stopDate = previous.stopDate; }
      else {
        const date = new Date(t + 28_800_000).toISOString().slice(0, 10);
        s = { id: `replay-gap:${date}-${replay.bvid}`, startDate: t, stopDate: t + d, title: replay.title, lives: [] };
        sessions.push(s);
      }
    }
    if (!s) { anomalies.push({ type: "unmatched_replay", raw: replay.bvid, detail: replay.title }); continue; }
    replaySessions.set(replay.bvid, s); addVideo(s, replay);
  }
  const works = new Map<string, BackfillManifest["works"][number]>();
  for (const entry of entries) {
    const key = `${entry.category}:${entry.title}`;
    if (!works.has(key)) works.set(key, { title: entry.title, aliases: entry.aliases, category: entry.category, status: entry.status });
    for (const link of entry.links) {
      if (!link.bvid) continue;
      const cachedView = views[link.bvid];
      if (cachedView?.missing) anomalies.push({ type: "broken_bvid", raw: link.bvid, detail: `${entry.title}: ${link.label}`, workKey: key });
      const v = (cachedView?.missing ? undefined : cachedView) ?? replays.find(r => r.bvid === link.bvid) ?? collections.find(r => r.bvid === link.bvid);
      if (!v && cachedView?.missing) continue;
      const start = v ? videoStart(v, link.dateHint ?? link.label) : undefined;
      if (start !== undefined && start < cutoff) continue;
      let s = replaySessions.get(link.bvid) ?? opusVideoSessions.get(link.bvid) ?? (v ? matchSession(sessions, v, link.dateHint ?? link.label) : undefined);
      if (!s && v) {
        const parsed = videoTime(v, link.dateHint ?? link.label);
        const seconds = duration(v.duration);
        const fallback = v.pubdate > 0 ? (v.pubdate - (Number.isFinite(seconds) ? seconds : 0)) * 1000 : 0;
        const time = parsed?.ms ?? fallback;
        if (Number.isFinite(time) && time > 0) {
          const local = new Date(time + 28_800_000);
          const date = local.toISOString().slice(0, 10);
          const timeKey = parsed?.precise ? String(local.getUTCHours()).padStart(2, "0") : "unknown";
          const key = `${date}:${timeKey}`;
          s = inferredSessions.get(key);
          const end = time + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0);
          if (!s) {
            s = { id: `opus-backfill:${date}-${v.bvid}`, startDate: time, stopDate: end, title: v.title, lives: [] };
            inferredSessions.set(key, s);
          } else {
            s.startDate = Math.min(s.startDate, time);
            s.stopDate = Math.max(s.stopDate, end);
            const stream = streamMap.get(s.id);
            if (stream) { stream.startDate = s.startDate; stream.stopDate = s.stopDate; }
          }
        }
      }
      if (!s || !v) { anomalies.push({ type: "unmatched_opus", raw: link.bvid, detail: `${entry.title}: ${link.label}` }); continue; }
      opusVideoSessions.set(link.bvid, s);
      const video = addVideo(s, v);
      if (!video.works.some(w => w.title === entry.title && w.category === entry.category && JSON.stringify(w.anchor) === JSON.stringify(link.anchor))) {
        const ref = { title: entry.title, category: entry.category, anchor: link.anchor, ...(link.episodeEnd !== undefined ? { episodeEnd: link.episodeEnd } : {}), ...(link.progressNote ? { progressNote: link.progressNote } : {}) };
        video.works.push(ref);
      }
    }
  }
  for (const s of sessions) if (s.stopDate - s.startDate >= 300_000) getStream(s);
  const initiallyEmpty = new Set([...streamMap.values()].filter(s => !s.videos.length).map(s => s.id));
  const seen = new Set([...streamMap.values()].flatMap(s => s.videos.map(v => v.bvid)));
  const videoTimes = new Map<string, number>();
  for (const archive of [...replays, ...collections]) {
    const view = views[archive.bvid];
    const start = videoStart(view && !view.missing ? view : archive);
    if (start !== undefined) videoTimes.set(archive.bvid, start);
  }
  for (const view of Object.values(views)) if (!view.missing) {
    const start = videoStart(view);
    if (start !== undefined) videoTimes.set(view.bvid, start);
  }
  for (const archive of [...upArchives].sort((a, b) => a.created - b.created)) {
    if (archive.durationSec < 1200 || !Number.isFinite(archive.durationSec) || seen.has(archive.bvid) || !/明前奶绿|奶绿|奶姐|25034104/.test(archive.title)) continue;
    const video: OfficialReplayArchive = { bvid: archive.bvid, title: archive.title, duration: archive.durationSec, pubdate: archive.created, pic: archive.pic, owner: { mid: Number(archive.mid), name: archive.author } };
    const session = matchSession([...sessions, ...inferredSessions.values()], video, "", true);
    if (!session || !streamMap.has(session.id)) continue;
    addVideo(session, video);
    if (initiallyEmpty.has(session.id)) getStream(session).filledFromUpSpace = true;
    seen.add(archive.bvid);
    videoTimes.set(archive.bvid, (archive.created - archive.durationSec) * 1000);
  }
  for (const stream of streamMap.values()) {
    stream.videos.sort((a, b) => (videoTimes.get(a.bvid) ?? titleTime(a.title) ?? 0) - (videoTimes.get(b.bvid) ?? titleTime(b.title) ?? 0) || a.bvid.localeCompare(b.bvid));
    const groups = new Map<string, typeof stream.videos>();
    for (const video of stream.videos) {
      const key = video.uploaderUid ?? video.uploaderName ?? "";
      const group = groups.get(key) ?? [];
      group.push(video); groups.set(key, group);
    }
    for (const group of groups.values()) group.forEach((v, i) => { v.partIndex = group.length === 1 ? null : i + 1; });
  }
  for (const a of anomalies.filter(a => a.type === "invalid_bvid")) {
    const title = a.detail?.split(":")[0] ?? "";
    a.candidates = [...replays, ...collections].filter(v => v.bvid.startsWith(a.raw) || (title.length >= 2 && normalizedTitle(v.title).includes(normalizedTitle(title)))).map(v => `${v.bvid} ${v.title}`);
    const ids = new Set(a.candidates.flatMap(candidate => {
      const bvid = candidate.split(" ")[0]!;
      const archive = [...replays, ...collections].find(v => v.bvid === bvid);
      const session = replaySessions.get(bvid) ?? opusVideoSessions.get(bvid) ?? (archive ? matchSession(sessions, archive) : undefined);
      return session ? [session.id] : [];
    }));
    if (ids.size === 1) a.streamId = [...ids][0];
  }
  for (const a of anomalies.filter(a => a.type === "missing_bvid")) {
    const date = a.raw.match(/(?:20)?(\d{2})[.\/-](\d{1,2})[.\/-](\d{1,2})/);
    if (!date) continue;
    const day = Date.UTC(2000 + Number(date[1]), Number(date[2]) - 1, Number(date[3]));
    const matches = sessions.filter(s => Math.floor((s.startDate + 28_800_000) / 86_400_000) === Math.floor(day / 86_400_000));
    if (matches.length === 1) a.streamId = matches[0]!.id;
  }
  const contributors = articles.flatMap(a => a.author ? [{ uid: String(a.author.mid), name: a.author.name }] : []);
  const trackedUps = [...new Map([...streamMap.values()].flatMap(s => s.videos.flatMap(v => v.uploaderUid && v.uploaderName ? [{ uid: v.uploaderUid, name: v.uploaderName }] : [])).map(u => [u.uid, u])).values()];
  // Normalize any source cover before it can be used by a future manifest extension.
  for (const v of [...replays, ...collections]) if (v.pic) stripBilibiliImageParams(v.pic);
  const workKeys = new Set([...streamMap.values()].flatMap(s => s.videos.flatMap(v => v.works.map(w => `${w.category}:${w.title}`))));
  for (const anomaly of anomalies) if (anomaly.workKey) workKeys.add(anomaly.workKey);
  return { works: [...works.entries()].filter(([key]) => workKeys.has(key)).map(([, work]) => work), streams: [...streamMap.values()].sort((a, b) => a.startDate - b.startDate), anomalies, trackedUps, contributors };
}
export function buildReport(m: BackfillManifest): string {
  const shared = m.streams.filter(s => new Set(s.videos.flatMap(v => v.works.map(w => w.category === "game" ? "game" : "watch"))).size > 1);
  const lines = ["# 历史数据回填报告", "", `作品：${m.works.length}；场次：${m.streams.length}；异常：${m.anomalies.length}；跨域场次：${shared.length}`, "", "## 回放推断场次", ...m.streams.filter(s => s.id.startsWith("replay-gap:")).map(s => `- ${s.title} (${s.id})`), "", "## 专栏推断早期场次", ...m.streams.filter(s => s.id.startsWith("opus-backfill:")).map(s => `- ${s.title} (${s.id})`), "", "## 跨域场次", ...shared.map(s => `- ${s.title} (${s.id})`), "", "## 异常与未匹配", ...m.anomalies.map(a => `- ${a.type}: ${a.raw} ${a.detail ?? ""} ${(a.candidates ?? []).join(" / ")}`), "", "## 作品", ...m.works.map(w => `- ${w.title} (${w.category}, ${w.status})`), "", "## 录播员候选", ...m.trackedUps.map(u => `- ${u.name} (${u.uid})`), "", "## 贡献者候选", ...m.contributors.map(u => `- ${u.name} (${u.uid})`)];
  lines.push("", "## 第三方录播补齐空缺场次", `补齐场次：${m.streams.filter(s => s.filledFromUpSpace).length}`, ...m.streams.filter(s => s.filledFromUpSpace).map(s => `- ${s.title} (${s.id})`));
  return lines.join("\n") + "\n";
}
