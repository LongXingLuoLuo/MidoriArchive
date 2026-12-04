import type { VideoSourcePage } from "../../shared/types";

export class BilibiliLookupError extends Error {
  constructor(public status: 404 | 502, message: string) { super(message); }
}
const risk = () => new BilibiliLookupError(502, "B 站接口暂时触发风控，请手动填写录播信息");
const failed = () => new BilibiliLookupError(502, "拉取 B 站稿件信息失败，请稍后重试或手动填写");
let testFetcher: typeof fetch | undefined;
let visitorMode = false;
let visitorCookie: { value: string; expires: number } | undefined;
let visitorFlight: Promise<string | null> | undefined;
let lastRefresh = 0;
let generation = 0;
const browserHeaders = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "zh-CN,zh;q=0.9",
  Origin: "https://www.bilibili.com",
};
export function resetBilibiliVisitorCacheForTest() {
  generation++;
  visitorCookie = undefined;
  visitorFlight = undefined;
  lastRefresh = 0;
}
export function setBilibiliVisitorCookieModeForTest(enabled = false) {
  visitorMode = enabled;
  resetBilibiliVisitorCacheForTest();
}
export function setBilibiliFetcherForTest(fetcher?: typeof fetch) {
  testFetcher = fetcher;
  visitorMode = false;
  resetBilibiliVisitorCacheForTest();
}

async function getVisitorCookie(fetcher: typeof fetch): Promise<string | null> {
  if (visitorCookie && visitorCookie.expires > Date.now()) return visitorCookie.value;
  if (visitorFlight) return visitorFlight;
  const currentGeneration = generation;
  const flight = (async () => {
    try {
      const response = await fetcher("https://api.bilibili.com/x/frontend/finger/spi", {
        headers: { ...browserHeaders, Referer: "https://www.bilibili.com/" },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return null;
      const json = await response.json() as { code?: number; data?: { b_3?: unknown; b_4?: unknown } };
      if (json.code !== 0) return null;
      const parts = ([["buvid3", json.data?.b_3], ["buvid4", json.data?.b_4]] as const)
        .filter((entry): entry is readonly ["buvid3" | "buvid4", string] => typeof entry[1] === "string" && !!entry[1])
        .map(([name, value]) => `${name}=${value}`);
      const value = parts.join("; ");
      if (!value) return null;
      if (currentGeneration === generation) visitorCookie = { value, expires: Date.now() + 6 * 60 * 60 * 1000 };
      return value;
    } catch { return null; }
  })();
  visitorFlight = flight;
  try { return await flight; }
  finally { if (visitorFlight === flight) visitorFlight = undefined; }
}

async function lookup(fetcher: typeof fetch, endpoint: string, url: string, referer: string) {
  const enabled = visitorMode || fetcher === fetch;
  let cookie = enabled ? await getVisitorCookie(fetcher) : null;
  for (let attempt = 0; ; attempt++) {
    const response = await fetcher(url, {
      headers: { ...browserHeaders, Referer: referer, ...(cookie ? { Cookie: cookie } : {}) },
      signal: AbortSignal.timeout(8000),
    });
    const json = response.ok ? await response.json() as { code?: number; data?: any } : undefined;
    const retryable = response.status === 412 || json?.code === -412;
    if (retryable && enabled && attempt === 0 && (!lastRefresh || Date.now() - lastRefresh >= 10_000)) {
      lastRefresh = Date.now();
      visitorCookie = undefined;
      cookie = await getVisitorCookie(fetcher);
      continue;
    }
    if (response.status === 412 || (json?.code !== undefined && [-352, -412, -401].includes(json.code))) {
      console.warn("[bilibili] risk-control triggered", { endpoint, status: response.status, code: json?.code });
    }
    return { response, json };
  }
}

export function normalizeHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try { const url = new URL(value.trim()); if (url.protocol !== "http:" && url.protocol !== "https:") return null; url.protocol = "https:"; return url.toString(); } catch { return null; }
}
export async function fetchBilibiliUserProfile(uid: string, fetcher: typeof fetch = testFetcher ?? fetch): Promise<{ name: string; avatarUrl: string | null }> {
  const risk = () => new BilibiliLookupError(502, "B 站接口暂时触发风控，无法自动获取昵称，请手动填写录播员名称");
  const missing = () => new BilibiliLookupError(404, "未找到该 UID 对应的 B 站用户，请检查 UID 或手动填写名称");
  const failed = () => new BilibiliLookupError(502, "自动获取 B 站昵称失败，请手动填写录播员名称");
  try {
    const { response, json } = await lookup(fetcher, "/x/web-interface/card",
      `https://api.bilibili.com/x/web-interface/card?mid=${encodeURIComponent(uid)}`,
      `https://space.bilibili.com/${encodeURIComponent(uid)}`);
    if (response.status === 412) throw risk();
    if (!response.ok) throw failed();
    if ([-352, -412, -401].includes(json?.code!)) throw risk();
    if ([-404, -400].includes(json?.code!)) throw missing();
    if (json?.code !== 0) throw failed();
    const name = json.data?.card?.name;
    if (typeof name !== "string" || !name.trim()) throw missing();
    return { name: name.trim(), avatarUrl: normalizeHttpsUrl(json.data?.card?.face) };
  } catch (error) {
    if (error instanceof BilibiliLookupError) throw error;
    throw failed();
  }
}
export async function fetchBilibiliUploaderName(uid: string, fetcher?: typeof fetch): Promise<string> {
  return (await fetchBilibiliUserProfile(uid, fetcher)).name;
}

export async function fetchBilibiliVideoMetadata(bvid: string, fetcher: typeof fetch = testFetcher ?? fetch): Promise<{
  bvid: string; title: string; uploaderName: string; uploaderUid: string; uploaderAvatarUrl: string | null; coverUrl: string | null; pubDate: string | null; pages: VideoSourcePage[];
}> {
  try {
    const { response, json } = await lookup(fetcher, "/x/web-interface/view",
      `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, "https://www.bilibili.com/");
    if (response.status === 412) throw risk();
    if (!response.ok) throw failed();
    if ([-352, -412, -401].includes(json?.code!)) throw risk();
    if ([-404, 62002, 62004].includes(json?.code!)) throw new BilibiliLookupError(404, "未找到对应的 B 站稿件，请检查 BV 号是否正确或稿件是否已失效");
    const data = json?.data;
    if (json?.code !== 0 || !data || typeof data.title !== "string" || typeof data.owner?.name !== "string") throw failed();
    const pubDate = typeof data.pubdate === "number" && data.pubdate > 0 ? new Date(data.pubdate * 1000).toISOString() : null;
    const pages: VideoSourcePage[] = Array.isArray(data.pages) ? data.pages.map((page: { page: number; part: string; duration: number }) => ({
      page: page.page, part: page.part, durationSec: Math.max(0, Math.round(page.duration)),
    })) : [];
    return { bvid: typeof data.bvid === "string" ? data.bvid : bvid, title: data.title, uploaderName: data.owner.name,
      uploaderUid: data.owner.mid == null ? "" : String(data.owner.mid), uploaderAvatarUrl: normalizeHttpsUrl(data.owner.face), coverUrl: normalizeHttpsUrl(data.pic), pubDate, pages };
  } catch (error) {
    if (error instanceof BilibiliLookupError) throw error;
    throw failed();
  }
}
