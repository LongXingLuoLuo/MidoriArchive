import { normalizeBvid } from "../../src/shared/bilibili";
import type { WorkAnchor, WorkCategory } from "../../src/shared/types";
import type { OpusArticleRaw, OpusNode, ParsedOpusEntry, ParsedOpusVideoLink } from "./types";

const corrections: Record<string, string> = { "Vteber模拟器": "Vtuber模拟器", "IDOL MANAGDR": "Idol Manager", storycllcr: "Storyteller", cloudpnk: "Cloudpunk", "古剑奇潭三": "古剑奇谭三", "隐形守护": "隐形守护者", "人狼村之迷": "人狼村之谜", animals: "Animals" };
const dateFix: Record<string, string> = { "260739": "260729", "260734": "260724", "2306230": "230623", "23203": "231203", "22111": "221111" };
type DetailedLink = ParsedOpusVideoLink;
const cleanWatchTitle = (s: string) => {
  const title = s.replace(/（[^）]*(?:解说|说动漫)[^）]*）/g, "").replace(/（LLL联动观影）/g, "").trim();
  return title === "剧场版 [新篇] 叛逆的物语" ? "魔法少女小圆 剧场版 [新篇] 叛逆的物语" : title;
};
function canonicalGame(s: string): string {
  let title = s.replace(/^(?:(?:联动|工商|接)\s*)+/i, "").replace(/^(?:20\d{6}|2\d{4,6})\s*/g, "")
    .replace(/\s*(?:\bda(?:y)?\s*\d+(?:\.\d+)?|接day\s*\d+).*$/i, "").replace(/\s*(?:20\d{6}|2\d{4,6})\s*$/, "").replace(/[（(][^）)]*[）)]/g, "").trim();
  title = title.replace(/^(?:(?:联动|工商|接)\s*)+/i, "").trim();
  if (/^(?:懒狗)?健身环(?:大冒险)?$/.test(title)) return "健身环大冒险";
  title = title.replace(/^(生化危机[234])\s*重置版.*$/, "$1 重制版");
  return Object.entries(corrections).find(([k]) => k.toLowerCase() === title.toLowerCase())?.[1] ?? title;
}
const text = (n: OpusNode) => n.word?.words ?? n.link?.show_text ?? "";
function anchor(node: OpusNode, adjacent: string): WorkAnchor {
  let url: URL | undefined;
  try { url = new URL(node.link?.link ?? ""); } catch { /* absent */ }
  const annotation = `${node.link?.show_text ?? ""} ${adjacent}`.match(/【\s*(?:P(\d+)\s*)?(\d+:\d{2}(?::\d{2})?)\s*】/i);
  const page = Number(url?.searchParams.get("p") ?? annotation?.[1]) || undefined;
  const parts = annotation?.[2]?.split(":").map(Number);
  const annotated = parts?.reduce((a, b) => a * 60 + b, 0);
  const rawSec = url?.searchParams.get("t");
  const sec = rawSec !== null && rawSec !== undefined ? Number(rawSec) : node.link?.content_card?.card_info?.content_video?.play_from_time ?? annotated;
  if (sec !== undefined && Number.isFinite(sec) && sec >= 0) return { level: 3, page: page ?? 1, startSec: sec };
  if (page) return { level: 2, page };
  return { level: 4 };
}
function link(node: OpusNode, adjacent: string): DetailedLink | null {
  const url = node.link?.link ?? "";
  const rawBvid = url.match(/\/video\/(BV[0-9A-Za-z]+)/i)?.[1];
  if (!rawBvid) return null;
  const label = node.link?.show_text ?? "";
  const date = label.match(/(?<!\d)(?:20\d{6}|2\d{4,6})(?!\d)/)?.[0];
  const range = label.match(/(?:\d+)\s*[-~—至]\s*(\d+)/);
  return { bvid: normalizeBvid(rawBvid), rawBvid, label, url, anchor: anchor(node, adjacent), ...(date ? { dateHint: dateFix[date] ?? date } : {}), ...(range ? { episodeEnd: Number(range[1]) } : {}), ...(label ? { progressNote: label } : {}) };
}
function parse(article: OpusArticleRaw, game: boolean): ParsedOpusEntry[] {
  const result: ParsedOpusEntry[] = [];
  let category: WorkCategory | null = game ? "game" : null;
  let section = "", current: ParsedOpusEntry | undefined, parentWatch = "", gameTitle = "", singlePlayList = false;
  const gameWorks = new Map<string, ParsedOpusEntry>();
  const addLinks = (entry: ParsedOpusEntry, links: DetailedLink[]) => {
    entry.links.push(...links);
    for (const l of links) {
      if (!l.bvid) entry.anomalies.push({ type: "invalid_bvid", raw: l.rawBvid ?? "", detail: `${entry.title}: ${l.label}` });
      for (const [wrong, fixed] of Object.entries(dateFix)) if (new RegExp(`(?<!\\d)${wrong}(?!\\d)`).test(l.label)) entry.anomalies.push({ type: "date_typo", raw: l.label, detail: `${wrong} → ${fixed}` });
    }
  };
  const makeEntry = (title: string, original: string, links: DetailedLink[], raw: string, tried = false) => {
    const cleaned = game ? canonicalGame(title) : cleanWatchTitle(title);
    if (!cleaned) return undefined;
    let entry = game ? gameWorks.get(cleaned.toLowerCase()) : undefined;
    if (!entry) {
      entry = { title: cleaned, aliases: cleaned === original.trim() ? [] : [original.trim()], category: !game && cleaned === "春晚" ? "other" : category!, status: game && /^(健身环大冒险|糖王争霸赛)$/.test(cleaned) ? "recurring" : game && /没有(?:完全?)?播完|没播完|未播完|没打完/.test(raw) ? "paused" : tried ? "paused" : category === "movie" || /完结|通关|结局/.test(raw) ? "completed" : "in_progress", links: [], raw, anomalies: [] };
      result.push(entry);
      if (game) gameWorks.set(cleaned.toLowerCase(), entry);
    } else {
      if (original.trim() !== cleaned && !entry.aliases.includes(original.trim())) entry.aliases.push(original.trim());
      if (game && entry.status !== "recurring" && /没有(?:完全?)?播完|没播完|未播完|没打完/.test(raw)) entry.status = "paused";
    }
    addLinks(entry, links);
    return entry;
  };
  for (const p of article.opus.content.paragraphs) {
    const nodes = p.text?.nodes ?? [], raw = nodes.map(text).join("").trim();
    if (game && /来自亚空间深处的回响/.test(raw)) break;
    if (p.para_type === 3) { current = undefined; parentWatch = ""; continue; }
    if (!raw) continue;
    if (p.para_type === 9) {
      section = raw;
      if (!game && p.format?.heading_type === 1) {
        category = /影视剧/.test(raw) ? "series" : /番剧/.test(raw) ? "anime" : /电影/.test(raw) ? "movie" : /漫画解说|春晚/.test(raw) ? "other" : null;
      }
      current = undefined;
      parentWatch = "";
      continue;
    }
    if (!category) continue;
    const videoLinks = nodes.flatMap((n, i) => { const l = link(n, nodes[i + 1]?.word?.words ?? ""); return l ? [l] : []; });
    if (game && !videoLinks.length && !nodes.some(n => n.link)) {
      if (/只玩了一次/.test(raw)) singlePlayList = true;
      else if (!/生化危机系列|恐怖悬疑类游戏|写在前面|记录了明前奶绿|感谢|明前奶绿#|来自亚空间|那是不能忘却/.test(raw) && raw.length < 80 && !/[。！？]/.test(raw)) gameTitle = raw;
      continue;
    }
    if (!game && !videoLinks.length && !nodes.some(n => n.link) && !/JO5.*完结/.test(raw)) {
      const title = raw.replace(/^[\d.、\s]+/, "").trim();
      current = makeEntry(title, title, [], raw);
      parentWatch = current?.title ?? "";
      continue;
    }
    if (game) {
      if (!videoLinks.length) continue;
      const prefix = nodes.slice(0, nodes.findIndex(n => n.link?.link?.includes("/video/"))).map(text).join("").trim();
      for (const l of videoLinks) {
        const source = prefix || l.label;
        const names = source.split("/").map(s => canonicalGame(s)).filter(Boolean);
        if (!names.length && gameTitle) names.push(canonicalGame(gameTitle));
        for (const name of names) makeEntry(name, prefix || l.label.replace(/\s*day\s*\d.*$/i, "").trim(), [l], raw, singlePlayList || /只玩了一次/.test(section));
      }
      singlePlayList = false;
      continue;
    }
    const firstLinkIndex = nodes.findIndex(n => !!link(n, ""));
    const prefix = firstLinkIndex < 0 ? "" : nodes.slice(0, firstLinkIndex).map(text).join("").trim();
    if (prefix && /[^\s，。]/.test(prefix)) {
      const season = prefix.match(/^S\d+$/i);
      const title = season && parentWatch ? `${parentWatch} ${prefix}` : prefix;
      current = makeEntry(title, title, [], raw);
      if (!season) parentWatch = current?.title ?? "";
    }
    const isRange = (s: string) => /^(?:【|[（(])?(?:S\d|\d|上篇|下篇|后续篇|总集篇|蕾塞篇|完结|P\d)/i.test(s.trim());
    if (videoLinks.length && !prefix && (!current || videoLinks.some(l => !isRange(l.label) && !/^【/.test(l.label)))) {
      for (const l of videoLinks) {
        if (current && isRange(l.label)) { addLinks(current, [l]); continue; }
        for (const title of l.label.split(/[，/]/).map(s => s.trim()).filter(Boolean)) makeEntry(title, title, [l], raw);
      }
      continue;
    }
    if (!current) continue;
    addLinks(current, videoLinks);
    if (/完结/.test(raw)) current.status = "completed";
    for (const n of nodes) {
      const missing = n.word?.words?.match(/(?:JO5\s*)?\d+\s*[-~—至]\s*完结【[^】]+】/g) ?? [];
      for (const item of missing) current.anomalies.push({ type: "missing_bvid", raw: item });
    }
  }
  return result.filter(entry => entry.links.length > 0 || entry.anomalies.length > 0);
}
export const parseWatchOpus = (article: OpusArticleRaw) => parse(article, false);
export const parseGameOpus = (article: OpusArticleRaw) => parse(article, true);
