let testFetcher: typeof fetch | undefined;

export function setBilibiliAuthFetcherForTest(fetcher?: typeof fetch) {
  testFetcher = fetcher;
}

type Profile = { uid: string; name: string; avatarUrl: string | null };
type PollResult = { status: "pending" | "scanned" | "expired" } | { status: "confirmed"; profile: Profile };

export async function generateBilibiliQrCode(fetcher: typeof fetch = testFetcher ?? fetch) {
  const response = await fetcher("https://passport.bilibili.com/x/passport-login/web/qrcode/generate");
  if (!response.ok) throw new Error("获取 B 站登录二维码失败");
  const json = await response.json() as { code?: number; data?: { url?: unknown; qrcode_key?: unknown } };
  if (json.code !== 0 || typeof json.data?.url !== "string" || typeof json.data.qrcode_key !== "string") throw new Error("获取 B 站登录二维码失败");
  return { url: json.data.url, qrcodeKey: json.data.qrcode_key };
}

export async function pollBilibiliQrCode(qrcodeKey: string, fetcher: typeof fetch = testFetcher ?? fetch): Promise<PollResult> {
  const response = await fetcher(`https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(qrcodeKey)}`);
  if (!response.ok) throw new Error("查询 B 站登录状态失败");
  const json = await response.json() as { code?: number; data?: { code?: number; url?: string } };
  if (json.code !== 0) throw new Error("查询 B 站登录状态失败");
  if (json.data?.code === 86101) return { status: "pending" };
  if (json.data?.code === 86090) return { status: "scanned" };
  if (json.data?.code === 86038) return { status: "expired" };
  if (json.data?.code !== 0) throw new Error("查询 B 站登录状态失败");

  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const cookies = [...(headers.getSetCookie?.() ?? []), headers.get("set-cookie") ?? ""].join("; ");
  const fromCookie = (name: string) => cookies.match(new RegExp(`(?:^|[;,]\\s*)${name}=([^;,\u0020]*)`, "i"))?.[1];
  let params = new URLSearchParams();
  try { if (json.data.url) params = new URL(json.data.url).searchParams; } catch { /* Ignore malformed redirect URL. */ }
  const sessdata = fromCookie("SESSDATA") ?? params.get("SESSDATA") ?? "";
  const csrf = fromCookie("bili_jct") ?? params.get("bili_jct") ?? "";
  const cookie = `SESSDATA=${sessdata}; bili_jct=${csrf}`;
  try {
    if (!sessdata || !csrf) throw new Error("B 站登录凭据不完整");
    const nav = await fetcher("https://api.bilibili.com/x/web-interface/nav", { headers: { Cookie: cookie } });
    if (!nav.ok) throw new Error("验证 B 站身份失败");
    const result = await nav.json() as { code?: number; data?: { mid?: unknown; uname?: unknown; face?: unknown } };
    const { mid, uname, face } = result.data ?? {};
    if (result.code !== 0 || !/^\d+$/.test(String(mid)) || typeof uname !== "string" || !uname.trim()) throw new Error("验证 B 站身份失败");
    let avatarUrl: string | null = null;
    if (typeof face === "string") {
      try {
        const url = new URL(face.split("@")[0]);
        if (url.protocol === "http:" || url.protocol === "https:") { url.protocol = "https:"; avatarUrl = url.toString(); }
      } catch { /* Ignore invalid avatar. */ }
    }
    return { status: "confirmed", profile: { uid: String(mid), name: uname, avatarUrl } };
  } finally {
    try {
      await fetcher("https://passport.bilibili.com/login/exit/v2", {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ biliCSRF: csrf }).toString(),
      });
    } catch { /* Logout is best effort, but must always be attempted. */ }
  }
}

const windowMs = 15 * 60 * 1000;
const buckets = new Map<string, number[]>();

/** Sliding-window limiter; callers choose whether to count an attempt. */
export function checkAuthRateLimit(bucket: "qr" | "one-time-code" | "emergency-password", ip: string, count = false): boolean {
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const entries = (buckets.get(key) ?? []).filter(timestamp => timestamp > now - windowMs);
  const limit = bucket === "qr" ? 20 : 5;
  if (entries.length >= limit) { buckets.set(key, entries); return false; }
  if (count) entries.push(now);
  if (entries.length) buckets.set(key, entries); else buckets.delete(key);
  return true;
}

export function clearAuthRateLimit(bucket: "qr" | "one-time-code" | "emergency-password", ip: string) {
  buckets.delete(`${bucket}:${ip}`);
}

export function resetAuthRateLimitersForTest() { buckets.clear(); }
