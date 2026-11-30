export function normalizeBvid(input: string): string | null {
  const value = input.trim();
  let candidate = value;
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (!/^(?:www\.)?bilibili\.com$/i.test(url.hostname)) return null;
      const match = url.pathname.match(/^\/video\/(BV[0-9A-Za-z]{10})\/?$/i);
      if (!match) return null;
      candidate = match[1];
    } catch { return null; }
  }
  return /^BV[0-9A-Za-z]{10}$/i.test(candidate) ? `BV${candidate.slice(2)}` : null;
}

export function buildBilibiliSpaceUrl(uid: string): string {
  return `https://space.bilibili.com/${encodeURIComponent(uid.trim())}`;
}

export function normalizeBilibiliUid(input: string): string | null {
  const value = input.trim();
  if (/^\d{1,20}$/.test(value)) return value;
  return value.match(/space\.bilibili\.com\/(\d{1,20})(?:[/?#]|$)/i)?.[1] ?? null;
}

export function buildBilibiliUrl(bvid: string, options?: { pageNum?: number; startSec?: number }): string {
  const normalized = normalizeBvid(bvid);
  if (!normalized) throw new Error("Invalid Bilibili BV ID");
  const params = new URLSearchParams();
  if (options?.pageNum !== undefined) params.set("p", String(options.pageNum));
  if (options?.startSec !== undefined) params.set("t", String(options.startSec));
  const query = params.toString();
  return `https://www.bilibili.com/video/${normalized}${query ? `?${query}` : ""}`;
}

export function formatSeconds(sec: number): string {
  const total = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const seconds = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}
