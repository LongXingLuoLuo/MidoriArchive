import type { WorkCategory, WorkLookupCandidate } from "../../shared/types";

type Fetcher = typeof fetch;
let testFetcher: Fetcher | undefined;
export function setWorkLookupFetcherForTest(fetcher?: Fetcher): void { testFetcher = fetcher; }

type Item = Record<string, any>;
const text = (value: unknown): string | null => typeof value === "string" && value.trim() ? value.trim() : null;
function cleanDate(value: unknown): string | null {
  const date = text(value)?.match(/^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/ )?.[1];
  if (!date || date.startsWith("0000")) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}
function mapBangumiType(type: unknown, requested: WorkCategory | "all"): WorkCategory {
  if (requested !== "all" && requested !== "other") return requested;
  switch (type) { case 1: return "book"; case 2: return "anime"; case 4: return "game"; case 6: return "drama"; default: return "other"; }
}
const candidate = (provider: WorkLookupCandidate["provider"], externalRef: string, category: WorkCategory,
  title: string, originalTitle: string | null, releaseDate: string | null,
  totalEpisodes: number | null, coverUrl: string | null): WorkLookupCandidate => ({
  provider, externalRef, category, title, originalTitle, aliases: originalTitle ? [originalTitle] : [],
  releaseDate, totalEpisodes, coverUrl, existingWorkId: null,
});

async function json(fetcher: Fetcher, url: string, headers?: HeadersInit): Promise<Item> {
  const response = await fetcher(url, { headers, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return await response.json() as Item;
}

async function bangumi(query: string, category: WorkCategory | "all", fetcher: Fetcher, typeOverride?: number, limit = 16): Promise<WorkLookupCandidate[]> {
  const type: Partial<Record<WorkCategory, number>> = { book: 1, anime: 2, game: 4, movie: 6, drama: 6, tokusatsu: 6 };
  const requestedType = typeOverride ?? (category === "all" ? undefined : type[category]);
  const url = `https://api.bgm.tv/search/subject/${encodeURIComponent(query)}?responseGroup=large&max_results=${limit}${requestedType ? `&type=${requestedType}` : ""}`;
  const result = await json(fetcher, url, { "User-Agent": "MidoriArchive/1.0", Accept: "application/json" });
  return (Array.isArray(result.list) ? result.list : []).slice(0, limit).flatMap((item: Item) => {
    const title = text(item.name_cn) ?? text(item.name);
    if (!title || item.id == null) return [];
    const original = text(item.name);
    const cover = text(item.images?.common) ?? text(item.images?.medium) ?? text(item.images?.large);
    return [{ ...candidate("bangumi", `bgm:${item.id}`, mapBangumiType(item.type, category), title, original !== title ? original : null,
      cleanDate(item.air_date), item.eps_count || item.eps || null, cover?.replace(/^http:\/\/lain\.bgm\.tv\//i, "https://lain.bgm.tv/") ?? null),
      categoryEditable: item.type === 6 }];
  });
}

async function steam(query: string, fetcher: Fetcher): Promise<WorkLookupCandidate[]> {
  const result = await json(fetcher, `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(query)}&l=schinese&cc=CN`);
  const items: Item[] = Array.isArray(result.items) ? result.items.slice(0, 6) : [];
  const mapped = await Promise.all(items.map(async (item): Promise<WorkLookupCandidate | null> => {
    const title = text(item.name);
    if (!title || item.id == null) return null;
    const base = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${item.id}`;
    let cover = `${base}/header.jpg`;
    try {
      const response = await fetcher(`${base}/library_600x900.jpg`, { method: "HEAD", signal: AbortSignal.timeout(3000) });
      if (response.status === 200) cover = `${base}/library_600x900.jpg`;
    } catch { /* use the standard header when probing fails */ }
    return { ...candidate("steam", `steam:${item.id}`, "game", title, null, null, null, cover || text(item.tiny_image)), categoryEditable: false };
  }));
  return mapped.filter((item): item is WorkLookupCandidate => item !== null);
}

async function tmdb(query: string, category: WorkCategory | "all", token: string, fetcher: Fetcher): Promise<WorkLookupCandidate[]> {
  const kind = category === "all" ? "multi" : category === "movie" ? "movie" : "tv";
  const result = await json(fetcher, `https://api.themoviedb.org/3/search/${kind}?query=${encodeURIComponent(query)}&language=zh-CN&page=1`,
    { Authorization: `Bearer ${token}`, Accept: "application/json" });
  const results: Item[] = Array.isArray(result.results) ? result.results : [];
  return results.flatMap((item: Item) => {
    const itemKind = kind === "multi" ? item.media_type : kind;
    if (itemKind !== "movie" && itemKind !== "tv") return [];
    const title = text(itemKind === "movie" ? item.title : item.name);
    if (!title || item.id == null) return [];
    const original = text(itemKind === "movie" ? item.original_title : item.original_name);
    return [{ ...candidate("tmdb", `tmdb:${itemKind}:${item.id}`, category === "all" ? (itemKind === "movie" ? "movie" : "drama") : category, title, original !== title ? original : null,
      cleanDate(itemKind === "movie" ? item.release_date : item.first_air_date), null,
      text(item.poster_path) ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : null), categoryEditable: itemKind === "tv" }];
  }).slice(0, kind === "multi" ? 6 : 8);
}

export async function lookupExternalWorks(input: {
  query: string; category: WorkCategory | "all"; tmdbToken?: string | null; fetcher?: Fetcher;
}): Promise<{ items: WorkLookupCandidate[]; warnings: string[] }> {
  const { query, category } = input;
  const fetcher = input.fetcher ?? testFetcher ?? fetch;
  const jobs: Array<{ name: string; run: () => Promise<WorkLookupCandidate[]> }> = [];
  const token = input.tmdbToken?.trim();
  if (category === "all") {
    jobs.push({ name: "bangumi-anime", run: () => bangumi(query, "all", fetcher, 2, 10) },
      { name: "steam", run: () => steam(query, fetcher) },
      { name: "bangumi-live", run: () => bangumi(query, "all", fetcher, 6, 6) },
      { name: "bangumi-game", run: () => bangumi(query, "all", fetcher, 4, 5) });
    if (token) jobs.push({ name: "tmdb", run: () => tmdb(query, "all", token, fetcher) });
  } else {
  if (category === "game") jobs.push({ name: "steam", run: () => steam(query, fetcher) });
  const useTmdb = !!token && (category === "movie" || category === "drama" || category === "anime" || category === "tokusatsu");
  if (useTmdb && (category === "movie" || category === "drama")) jobs.push({ name: "tmdb", run: () => tmdb(query, category, token!, fetcher) });
  jobs.push({ name: "bangumi", run: () => bangumi(query, category, fetcher) });
  if (useTmdb && (category === "anime" || category === "tokusatsu")) jobs.push({ name: "tmdb", run: () => tmdb(query, category, token!, fetcher) });
  }
  const results = await Promise.all(jobs.map(async (job) => {
    try { return { items: await job.run(), warning: null }; }
    catch { return { items: [] as WorkLookupCandidate[], warning: `${job.name} 查询失败` }; }
  }));
  const seen = new Set<string>();
  const items = results.flatMap((result) => result.items).filter((item) => {
    if (seen.has(item.externalRef)) return false;
    seen.add(item.externalRef); return true;
  });
  return { items, warnings: results.flatMap((result) => result.warning ? [result.warning] : []) };
}
