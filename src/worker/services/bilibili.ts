import type { VideoSourcePage } from "../../shared/types";

export class BilibiliLookupError extends Error {
  constructor(public status: 404 | 502, message: string) { super(message); }
}
const risk = () => new BilibiliLookupError(502, "B 站接口暂时触发风控，请手动填写录播信息");
const failed = () => new BilibiliLookupError(502, "拉取 B 站稿件信息失败，请稍后重试或手动填写");
let testFetcher: typeof fetch | undefined;
export function setBilibiliFetcherForTest(fetcher?: typeof fetch) { testFetcher = fetcher; }

export function normalizeHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try { const url = new URL(value.trim()); if (url.protocol !== "http:" && url.protocol !== "https:") return null; url.protocol = "https:"; return url.toString(); } catch { return null; }
}
export async function fetchBilibiliUserProfile(uid: string, fetcher: typeof fetch = testFetcher ?? fetch): Promise<{ name: string; avatarUrl: string | null }> {
  const risk = () => new BilibiliLookupError(502, "B 站接口暂时触发风控，无法自动获取昵称，请手动填写录播员名称");
  const missing = () => new BilibiliLookupError(404, "未找到该 UID 对应的 B 站用户，请检查 UID 或手动填写名称");
  const failed = () => new BilibiliLookupError(502, "自动获取 B 站昵称失败，请手动填写录播员名称");
  try {
    const response = await fetcher(`https://api.bilibili.com/x/web-interface/card?mid=${encodeURIComponent(uid)}`, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; MidoriArchive/1.0)", Accept: "application/json",
        Referer: `https://space.bilibili.com/${encodeURIComponent(uid)}` },
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 412) throw risk();
    if (!response.ok) throw failed();
    const json = await response.json() as { code?: number; data?: { card?: { name?: unknown; face?: unknown } } };
    if ([-352, -412, -401].includes(json.code!)) throw risk();
    if ([-404, -400].includes(json.code!)) throw missing();
    if (json.code !== 0) throw failed();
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
    const response = await fetcher(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; MidoriArchive/1.0)", Accept: "application/json", Referer: "https://www.bilibili.com/" },
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 412) throw risk();
    if (!response.ok) throw failed();
    const json = await response.json() as { code?: number; data?: { bvid?: unknown; title?: unknown; pic?: unknown; owner?: { name?: unknown; mid?: unknown; face?: unknown }; pubdate?: unknown; pages?: unknown } };
    if ([-352, -412, -401].includes(json.code!)) throw risk();
    if ([-404, 62002, 62004].includes(json.code!)) throw new BilibiliLookupError(404, "未找到对应的 B 站稿件，请检查 BV 号是否正确或稿件是否已失效");
    const data = json.data;
    if (json.code !== 0 || !data || typeof data.title !== "string" || typeof data.owner?.name !== "string") throw failed();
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
