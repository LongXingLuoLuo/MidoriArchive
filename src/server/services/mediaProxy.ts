import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { isIP } from "node:net";
import { join, resolve } from "node:path";
import { MEDIA_PROXY_ALLOWED_HOSTS } from "../../shared/mediaProxy";

const LIMIT = 10 * 1024 * 1024;
type Metadata = { contentType: string; size: number; lastAccessedMs: number };
export type CachedImageResult = { key: string; bytes: Uint8Array; contentType: string; size: number };
export class MediaProxyError extends Error {
  constructor(public status: 400 | 403 | 413 | 502, message: string) { super(message); }
}
let testFetcher: typeof fetch | undefined;
export function setMediaProxyFetcherForTest(fetcher?: typeof fetch): void { testFetcher = fetcher; }
const flights = new Map<string, Promise<CachedImageResult>>();

export function isPrivateOrReservedHost(host: string): boolean {
  const name = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (name === "localhost" || name.endsWith(".localhost") || name.endsWith(".local")) return true;
  if (isIP(name) === 6) {
    // IP literals are not useful proxy targets: reject all, including mapped and unusual encodings.
    return true;
  }
  if (isIP(name) === 4) {
    const [a, b] = name.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  return false;
}

function validate(raw: string, redirect = false): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw new MediaProxyError(redirect ? 403 : 400, "Invalid URL"); }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443"))
    throw new MediaProxyError(redirect ? 403 : 400, "Invalid URL");
  if (isPrivateOrReservedHost(url.hostname) || !(MEDIA_PROXY_ALLOWED_HOSTS as readonly string[]).includes(url.hostname.toLowerCase()))
    throw new MediaProxyError(403, "Forbidden host");
  url.hash = "";
  return url;
}

export function isAllowedMediaRequest(request: Request, trustProxy = process.env.TRUST_PROXY === "true"): boolean {
  let origin = new URL(request.url).origin;
  if (trustProxy) {
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))?.split(",")[0]?.trim();
    try { if (proto && host && (proto === "http" || proto === "https")) origin = new URL(`${proto}://${host}`).origin; } catch { return false; }
  }
  const referer = request.headers.get("referer");
  const sourceOrigin = request.headers.get("origin");
  if (referer) {
    try { if (new URL(referer).origin !== origin) return false; } catch { return false; }
  }
  if (sourceOrigin && sourceOrigin !== origin) return false;
  if (request.headers.get("sec-fetch-site")?.toLowerCase() === "cross-site" && sourceOrigin !== origin) return false;
  return true;
}

async function atomicWrite(path: string, data: string | Uint8Array): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  try { await writeFile(temp, data); await rename(temp, path); }
  finally { await rm(temp, { force: true }).catch(() => {}); }
}

export async function pruneImageCache(cacheDir: string, maxBytes: number): Promise<void> {
  let names: string[];
  try { names = await readdir(cacheDir); } catch { return; }
  const entries: Array<{ key: string; meta: Metadata }> = [];
  for (const name of names) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    try {
      const meta = JSON.parse(await readFile(join(cacheDir, name), "utf8")) as Metadata;
      if (Number.isFinite(meta.size) && meta.size >= 0 && Number.isFinite(meta.lastAccessedMs))
        entries.push({ key: name.slice(0, 64), meta });
    } catch { /* Ignore malformed metadata. */ }
  }
  let total = entries.reduce((sum, entry) => sum + entry.meta.size, 0);
  if (total <= maxBytes) return;
  entries.sort((a, b) => a.meta.lastAccessedMs - b.meta.lastAccessedMs);
  for (const entry of entries) {
    if (total <= maxBytes * 0.85) break;
    await Promise.all(["bin", "json"].map(ext => rm(join(cacheDir, `${entry.key}.${ext}`), { force: true })));
    total -= entry.meta.size;
  }
}

async function download(target: URL): Promise<{ bytes: Uint8Array; contentType: string }> {
  let url = target;
  const signal = AbortSignal.timeout(10_000);
  for (let hops = 0; ; hops++) {
    let response: Response;
    try { response = await (testFetcher ?? fetch)(url.href, { redirect: "manual", signal }); }
    catch { throw new MediaProxyError(502, "Upstream failed"); }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel().catch(() => {});
      if (hops >= 3) throw new MediaProxyError(502, "Too many redirects");
      const location = response.headers.get("location");
      if (!location) throw new MediaProxyError(502, "Missing redirect location");
      let next: string;
      try { next = new URL(location, url).href; } catch { throw new MediaProxyError(403, "Invalid redirect"); }
      url = validate(next, true);
      continue;
    }
    if (!response.ok) { await response.body?.cancel().catch(() => {}); throw new MediaProxyError(502, "Upstream failed"); }
    const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!contentType.startsWith("image/")) { await response.body?.cancel().catch(() => {}); throw new MediaProxyError(502, "Invalid content type"); }
    if (Number(response.headers.get("content-length")) > LIMIT) { await response.body?.cancel().catch(() => {}); throw new MediaProxyError(413, "Image too large"); }
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = []; let size = 0;
    if (reader) {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > LIMIT) { await reader.cancel().catch(() => {}); throw new MediaProxyError(413, "Image too large"); }
          chunks.push(value);
        }
      } catch (error) { if (error instanceof MediaProxyError) throw error; throw new MediaProxyError(502, "Upstream failed"); }
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return { bytes, contentType };
  }
}

export async function resolveMediaImage(raw: string, options: { cacheDir?: string; maxBytes?: number } = {}): Promise<CachedImageResult> {
  const target = validate(raw);
  const key = createHash("sha256").update(target.href).digest("hex");
  const cacheDir = resolve(options.cacheDir ?? join(process.env.DATA_DIR || "./data", "image-cache"));
  const configured = Number(process.env.IMAGE_CACHE_MAX_MB);
  const maxBytes = options.maxBytes ?? (Number.isFinite(configured) && configured > 0 ? configured : 1024) * 1024 * 1024;
  const flightKey = `${cacheDir}:${key}`;
  const existing = flights.get(flightKey);
  if (existing) return existing;
  const flight = (async () => {
    await mkdir(cacheDir, { recursive: true });
    const bin = join(cacheDir, `${key}.bin`); const json = join(cacheDir, `${key}.json`);
    try {
      const meta = JSON.parse(await readFile(json, "utf8")) as Metadata;
      const bytes = await readFile(bin);
      if (!meta.contentType?.startsWith("image/") || bytes.length !== meta.size || bytes.length > LIMIT) throw new Error("Invalid cache");
      await atomicWrite(json, JSON.stringify({ ...meta, lastAccessedMs: Date.now() })).catch(() => {});
      return { key, bytes, contentType: meta.contentType, size: bytes.length };
    } catch { /* Cache miss or incomplete pair. */ }
    const { bytes, contentType } = await download(target);
    await atomicWrite(bin, bytes);
    await atomicWrite(json, JSON.stringify({ contentType, size: bytes.length, lastAccessedMs: Date.now() }));
    await pruneImageCache(cacheDir, maxBytes);
    return { key, bytes, contentType, size: bytes.length };
  })();
  flights.set(flightKey, flight);
  try { return await flight; } finally { flights.delete(flightKey); }
}
