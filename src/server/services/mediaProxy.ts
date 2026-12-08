import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from "node:fs/promises";
import { isIP } from "node:net";
import { join, resolve } from "node:path";
import { MEDIA_PROXY_ALLOWED_HOSTS } from "../../shared/mediaProxy";
import type { ImageCachePruneResultDto, ImageCacheStatsDto } from "../../shared/types";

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

type CacheFile = { name: string; size: number; accessedAt: number };
const cacheOperations = new Map<string, Promise<unknown>>();

async function withCacheOperation<T>(dir: string, operation: () => Promise<T>): Promise<T> {
  const previous = cacheOperations.get(dir);
  const pending = previous ? previous.catch(() => {}).then(operation) : operation();
  cacheOperations.set(dir, pending);
  try { return await pending; }
  finally { if (cacheOperations.get(dir) === pending) cacheOperations.delete(dir); }
}

function isMissingFile(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

async function scanCacheFiles(cacheDir: string): Promise<CacheFile[]> {
  let names: string[];
  try { names = await readdir(cacheDir); }
  catch (error) { if (isMissingFile(error)) return []; throw error; }
  const files: CacheFile[] = [];
  for (const name of names) {
    if (!/^[a-f0-9]{64}\.(bin|json)$/.test(name)) continue;
    try {
      const stat = await lstat(join(cacheDir, name));
      if (stat.isFile()) files.push({ name, size: stat.size, accessedAt: stat.mtimeMs });
    } catch (error) { if (!isMissingFile(error)) throw error; }
  }
  return files;
}

function cacheStats(files: CacheFile[], maxBytes: number): ImageCacheStatsDto {
  return { fileCount: files.length, totalBytes: files.reduce((sum, file) => sum + file.size, 0),
    maxBytes, maxMb: maxBytes / (1024 * 1024) };
}

async function clearCacheFiles(dir: string, maxBytes: number, mode: "limit" | "all"): Promise<ImageCachePruneResultDto> {
  const files = await scanCacheFiles(dir);
  const initial = cacheStats(files, maxBytes);
  let removedFiles = 0, freedBytes = 0;
  if (mode === "all" || initial.totalBytes > maxBytes) {
    const groups = new Map<string, CacheFile[]>();
    for (const file of files) {
      const key = file.name.slice(0, 64);
      const group = groups.get(key) ?? [];
      group.push(file);
      groups.set(key, group);
    }
    const oldestFirst = await Promise.all([...groups.values()].map(async files => {
      let accessedAt = Math.max(...files.map(file => file.accessedAt));
      const metadata = files.find(file => file.name.endsWith(".json"));
      if (metadata) {
        try {
          const parsed = JSON.parse(await readFile(join(dir, metadata.name), "utf8")) as Metadata;
          if (Number.isFinite(parsed.lastAccessedMs)) accessedAt = parsed.lastAccessedMs;
        } catch { /* Use the file timestamp when metadata is unreadable. */ }
      }
      return { files, accessedAt };
    }));
    oldestFirst.sort((a, b) => a.accessedAt - b.accessedAt);
    for (const { files } of oldestFirst) {
      if (mode === "limit" && initial.totalBytes - freedBytes <= maxBytes * 0.85) break;
      for (const file of files) {
        try { await unlink(join(dir, file.name)); }
        catch (error) { if (isMissingFile(error)) continue; throw error; }
        removedFiles++;
        freedBytes += file.size;
      }
    }
  }
  return { mode, removedFiles, freedBytes, stats: removedFiles ? cacheStats(await scanCacheFiles(dir), maxBytes) : initial };
}

export async function getImageCacheStats(cacheDir: string, maxBytes: number): Promise<ImageCacheStatsDto> {
  const dir = resolve(cacheDir);
  return withCacheOperation(dir, async () => cacheStats(await scanCacheFiles(dir), maxBytes));
}

export function clearImageCache(cacheDir: string, maxBytes: number, mode: "limit" | "all"): Promise<ImageCachePruneResultDto> {
  const dir = resolve(cacheDir);
  return withCacheOperation(dir, () => clearCacheFiles(dir, maxBytes, mode));
}

export async function pruneImageCache(cacheDir: string, maxBytes: number): Promise<void> {
  await clearImageCache(cacheDir, maxBytes, "limit");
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
    const cached = await withCacheOperation(cacheDir, async () => {
      try {
        const meta = JSON.parse(await readFile(json, "utf8")) as Metadata;
        const bytes = await readFile(bin);
        if (!meta.contentType?.startsWith("image/") || bytes.length !== meta.size || bytes.length > LIMIT) return null;
        await atomicWrite(json, JSON.stringify({ ...meta, lastAccessedMs: Date.now() })).catch(() => {});
        return { key, bytes, contentType: meta.contentType, size: bytes.length };
      } catch { return null; }
    });
    if (cached) return cached;
    const { bytes, contentType } = await download(target);
    await withCacheOperation(cacheDir, async () => {
      await atomicWrite(bin, bytes);
      await atomicWrite(json, JSON.stringify({ contentType, size: bytes.length, lastAccessedMs: Date.now() }));
      await clearCacheFiles(cacheDir, maxBytes, "limit");
    });
    return { key, bytes, contentType, size: bytes.length };
  })();
  flights.set(flightKey, flight);
  try { return await flight; } finally { flights.delete(flightKey); }
}
