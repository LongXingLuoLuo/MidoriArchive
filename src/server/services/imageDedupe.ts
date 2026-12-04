import { decode as decodePng } from "fast-png";
import jpeg from "jpeg-js";
import type { WorkArtworkOption, WorkArtworkProvider } from "../../shared/types";

/** A 9×8 difference hash. Invalid and unsupported images have no hash. */
export function computeDHash(bytes: Uint8Array, _contentType?: string): bigint | null {
  try {
    let width: number, height: number, channels: number, depth = 8;
    let data: ArrayLike<number>;
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      const image = jpeg.decode(bytes, { useTArray: true, maxMemoryUsageInMB: 128 });
      ({ width, height, data } = image);
      channels = 4;
    } else if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      const image = decodePng(bytes);
      ({ width, height, data, channels, depth } = image);
    } else return null;
    if (!width || !height || !channels || !data.length) return null;
    const grey = (x: number, y: number) => {
      const i = (Math.min(height - 1, Math.floor((y + 0.5) * height / 8)) * width +
        Math.min(width - 1, Math.floor((x + 0.5) * width / 9))) * channels;
      const r = data[i], g = channels >= 3 ? data[i + 1] : r, b = channels >= 3 ? data[i + 2] : r;
      return (r * 299 + g * 587 + b * 114) / (depth > 8 ? 65535 : 255);
    };
    let hash = 0n;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++)
      hash = (hash << 1n) | (grey(x, y) > grey(x + 1, y) ? 1n : 0n);
    return hash;
  } catch { return null; }
}

export function hammingDistance(a: bigint, b: bigint): number {
  let value = BigInt.asUintN(64, a ^ b), count = 0;
  while (value) { value &= value - 1n; count++; }
  return count;
}

function steamCapsule(item: WorkArtworkOption): { app: string; high: boolean } | null {
  try {
    const url = new URL(item.url);
    if (item.provider !== "steam") return null;
    const match = /\/apps\/(\d+)\/(.+)/i.exec(url.pathname);
    if (!match || !/(?:library_capsule|library_600x900|1200x1800)/i.test(match[2])) return null;
    return { app: match[1], high: /library_capsule.*2x|library_600x900_2x|1200x1800/i.test(match[2]) || (item.width === 1200 && item.height === 1800) };
  } catch { return null; }
}

export function dedupeArtworkOptionsStructurally(items: WorkArtworkOption[]): WorkArtworkOption[] {
  const high = new Set(items.map(steamCapsule).filter((x) => x?.high).map((x) => x!.app));
  const seen = new Set<string>();
  return items.filter((item) => {
    const capsule = steamCapsule(item);
    if (capsule && !capsule.high && high.has(capsule.app)) return false;
    let key = item.url;
    try {
      const url = new URL(item.url);
      if (item.provider === "steam") url.searchParams.delete("t");
      key = url.toString();
    } catch { /* retain exact URL */ }
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const priority: Record<WorkArtworkProvider, number> = {
  steam: 7, igdb: 6, steamgriddb: 5, tmdb: 4, anilist: 3, bangumi: 2, vndb: 1,
};

export async function dedupeArtworkOptionsVisually(items: WorkArtworkOption[], opts: {
  fetcher?: typeof fetch; threshold?: number; concurrency?: number; maxItems?: number; timeoutMs?: number;
  resolveSampleUrl?: (item: WorkArtworkOption) => string;
} = {}): Promise<WorkArtworkOption[]> {
  const limit = Math.max(0, Math.min(items.length, Math.floor(opts.maxItems ?? 14)));
  const hashes: Array<bigint | null> = Array(limit).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < limit) {
      const index = next++;
      try {
        const response = await (opts.fetcher ?? fetch)(opts.resolveSampleUrl?.(items[index]) ?? items[index].url, { signal: AbortSignal.timeout(Math.max(1, opts.timeoutMs ?? 1500)) });
        if (response.ok) hashes[index] = computeDHash(new Uint8Array(await response.arrayBuffer()), response.headers.get("content-type") ?? undefined);
      } catch { /* Failed fetches remain in the output. */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, Math.max(1, Math.floor(opts.concurrency ?? 8))) }, worker));
  const ranked = Array.from({ length: limit }, (_, i) => i).sort((a, b) =>
    (items[b].width ?? 0) * (items[b].height ?? 0) - (items[a].width ?? 0) * (items[a].height ?? 0) ||
    priority[items[b].provider] - priority[items[a].provider] || a - b);
  const kept: number[] = [], removed = new Set<number>();
  for (const index of ranked) {
    const hash = hashes[index];
    if (hash !== null && kept.some((other) => hashes[other] !== null && hammingDistance(hash, hashes[other]!) <= (opts.threshold ?? 5))) removed.add(index);
    else kept.push(index);
  }
  return items.filter((_, index) => !removed.has(index));
}
