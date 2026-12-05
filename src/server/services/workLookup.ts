import type { WorkCategory, WorkLookupCandidate, WorkLookupConfig } from "../../shared/types";
import { enrichCandidatesArtwork, fetchSteamAssetsBatch } from "./workArtwork";
import { DEFAULT_WORK_LOOKUP_CONFIG } from "./siteSettings";
import { queryIgdb, queryVndb, igdbSteamId, vndbSteamId, igdbImage, vndbImage } from "./gameProviders";

type Fetcher = typeof fetch;
let testFetcher: Fetcher | undefined;
export function setWorkLookupFetcherForTest(fetcher?: Fetcher): void { testFetcher = fetcher; }

type Item = Record<string, any>;
const steamIds = new WeakMap<WorkLookupCandidate, string>();
const normalizeName = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]/gu, "");
const chinese = (s: string) => /[\u3400-\u9fff]/u.test(s);

async function igdb(query: string, clientId: string, clientSecret: string, fetcher: Fetcher, config: WorkLookupConfig): Promise<WorkLookupCandidate[]> {
  const rows = await queryIgdb({ query, clientId, clientSecret, fetcher, config });
  return rows.flatMap((row) => {
    const name = text(row.name); if (!name || row.id == null) return [];
    const names: string[] = (Array.isArray(row.alternative_names) ? row.alternative_names : []).map((x: Item) => text(x.name)).filter((x): x is string => Boolean(x));
    const title = names.find(chinese) ?? name;
    const original = !chinese(name) ? name : names.find((x) => !chinese(x)) ?? null;
    const date = typeof row.first_release_date === "number" && Number.isFinite(row.first_release_date) ? new Date(row.first_release_date * 1000) : null;
    const item = candidate("igdb", `igdb:${row.id}`, "game", title, original === title ? null : original,
      date && !isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : null, null,
      igdbImage(row.artworks?.[0]?.image_id ?? row.screenshots?.[0]?.image_id, "t_screenshot_big", config),
      igdbImage(row.cover?.image_id, "t_cover_big", config));
    item.aliases = [...new Set([name, ...names].filter((x) => x !== title))];
    const id = igdbSteamId(row); if (id) steamIds.set(item, id);
    return [item];
  });
}
async function vndb(query: string, fetcher: Fetcher, config: WorkLookupConfig): Promise<WorkLookupCandidate[]> {
  return (await queryVndb({ query, fetcher, config })).flatMap((row) => {
    const name = text(row.title); if (!name || !/^v\d+$/.test(String(row.id))) return [];
    const names: string[] = (Array.isArray(row.titles) ? row.titles : []).map((x: Item) => text(x.title)).filter((x): x is string => Boolean(x));
    const title = text(row.titles?.find((x: Item) => x.lang === "zh-Hans" || x.lang === "zh-Hant")?.title) ?? name;
    const original = [text(row.alttitle), name, ...names].find((x): x is string => !!x && !chinese(x) && x !== title) ?? null;
    const item = candidate("vndb", `vndb:${row.id}`, "game", title, original, cleanDate(row.released), null, null, vndbImage(row.image?.url, config));
    item.aliases = [...new Set([name, text(row.alttitle), ...names].filter((x): x is string => !!x && x !== title))];
    const id = vndbSteamId(row); if (id) steamIds.set(item, id);
    return [item];
  });
}

export function mergeGameCandidates(items: WorkLookupCandidate[]): WorkLookupCandidate[] {
  const parent = items.map((_, i) => i);
  const root = (i: number): number => parent[i] === i ? i : (parent[i] = root(parent[i]));
  const names = items.map((x) => new Set([x.title, x.originalTitle, ...x.aliases].filter((v): v is string => !!v).map(normalizeName).filter(Boolean)));
  const ids = items.map((x) => steamIds.get(x) ?? /^steam:(\d+)$/.exec(x.externalRef)?.[1]);
  for (let i = 0; i < items.length; i++) for (let j = 0; j < i; j++) {
    if (items[i].category !== "game" || items[j].category !== "game") continue;
    if ((ids[i] && ids[i] === ids[j]) || [...names[i]].some((name) => names[j].has(name))) parent[root(i)] = root(j);
  }
  const groups = new Map<number, WorkLookupCandidate[]>();
  items.forEach((item, i) => { const key = root(i); const group = groups.get(key) ?? []; group.push(item); groups.set(key, group); });
  const refRank: Record<string, number> = { igdb: 4, steam: 3, bangumi: 2, vndb: 1 };
  const imageRank: Record<string, number> = { steam: 4, igdb: 3, bangumi: 2, vndb: 1 };
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const ordered = [...group].sort((a, b) => (refRank[b.provider] ?? 0) - (refRank[a.provider] ?? 0));
    const main = ordered[0];
    const allNames = [...new Set(group.flatMap((x) => [x.title, x.originalTitle, ...x.aliases]).filter((x): x is string => !!x))];
    const title = allNames.find(chinese) ?? [...allNames].sort((a, b) => b.length - a.length)[0];
    const originalTitle = allNames.find((x) => !chinese(x) && x !== title) ?? null;
    const images = [...group].sort((a, b) => (imageRank[b.provider] ?? 0) - (imageRank[a.provider] ?? 0));
    return { ...main, title, originalTitle, aliases: allNames.filter((x) => x !== title),
      releaseDate: group.find((x) => x.releaseDate)?.releaseDate ?? null,
      coverUrl: images.find((x) => x.coverUrl)?.coverUrl ?? null, posterUrl: images.find((x) => x.posterUrl)?.posterUrl ?? null,
      alternateRefs: [...new Set(group.flatMap((x) => [x.externalRef, ...(x.alternateRefs ?? [])]))].filter((x) => x !== main.externalRef),
      mergedProviders: [...new Set(group.flatMap((x) => x.mergedProviders ?? [x.provider]))] };
  });
}
const text = (value: unknown): string | null => typeof value === "string" && value.trim() ? value.trim() : null;
function cleanDate(value: unknown): string | null {
  const date = text(value)?.match(/^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/ )?.[1];
  if (!date || date.startsWith("0000")) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}
function mapBangumiType(type: unknown): WorkCategory {
  switch (type) { case 2: return "anime"; case 4: return "game"; case 6: return "series"; default: return "other"; }
}
const candidate = (provider: WorkLookupCandidate["provider"], externalRef: string, category: WorkCategory,
  title: string, originalTitle: string | null, releaseDate: string | null,
  totalEpisodes: number | null, coverUrl: string | null, posterUrl: string | null = null): WorkLookupCandidate => ({
  provider, externalRef, category, title, originalTitle, aliases: originalTitle ? [originalTitle] : [],
  releaseDate, totalEpisodes, coverUrl, posterUrl, existingWorkId: null,
});

async function json(fetcher: Fetcher, url: string, headers?: NonNullable<Parameters<Fetcher>[1]>["headers"]): Promise<Item> {
  const response = await fetcher(url, { headers, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return await response.json() as Item;
}

async function bangumi(query: string, category: WorkCategory | "all", fetcher: Fetcher, config: WorkLookupConfig, typeOverride?: number, limit = config.providers.bangumi.maxResults): Promise<WorkLookupCandidate[]> {
  const type: Partial<Record<WorkCategory, number>> = { anime: 2, game: 4, movie: 6, series: 6 };
  const requestedType = typeOverride ?? (category === "all" ? undefined : type[category]);
  const url = `${config.providers.bangumi.apiBaseUrl ?? "https://api.bgm.tv"}/search/subject/${encodeURIComponent(query)}?responseGroup=large&max_results=${limit}${requestedType ? `&type=${requestedType}` : ""}`;
  const result = await json(fetcher, url, { "User-Agent": "MidoriArchive/1.0", Accept: "application/json" });
  return (Array.isArray(result.list) ? result.list : []).slice(0, limit).flatMap((item: Item) => {
    const title = text(item.name_cn) ?? text(item.name);
    if (!title || item.id == null) return [];
    const original = text(item.name);
    const cover = text(item.images?.common) ?? text(item.images?.medium) ?? text(item.images?.large);
    return [{ ...candidate("bangumi", `bgm:${item.id}`, mapBangumiType(item.type), title, original !== title ? original : null,
      cleanDate(item.air_date), item.eps_count || item.eps || null, null, cover?.replace(/^https?:\/\/lain\.bgm\.tv(?=\/)/i, config.providers.bangumi.imageBaseUrl ?? "https://lain.bgm.tv") ?? null),
      categoryEditable: item.type === 6 }];
  });
}

async function steam(query: string, fetcher: Fetcher, config: WorkLookupConfig): Promise<WorkLookupCandidate[]> {
  const result = await json(fetcher, `${config.providers.steam.apiBaseUrl ?? "https://store.steampowered.com"}/api/storesearch/?term=${encodeURIComponent(query)}&l=schinese&cc=CN`);
  const items: Item[] = Array.isArray(result.items) ? result.items.slice(0, config.providers.steam.maxResults) : [];
  const mapped = items.map((item): WorkLookupCandidate | null => {
    const title = text(item.name);
    if (!title || item.id == null) return null;
    return { ...candidate("steam", `steam:${item.id}`, "game", title, null, null, null, null), categoryEditable: false };
  });
  return mapped.filter((item): item is WorkLookupCandidate => item !== null);
}

async function tmdb(query: string, category: WorkCategory | "all", token: string, fetcher: Fetcher, config: WorkLookupConfig): Promise<WorkLookupCandidate[]> {
  const kind = category === "movie" ? "movie" : category === "series" || category === "anime" ? "tv" : "multi";
  const result = await json(fetcher, `${config.providers.tmdb.apiBaseUrl ?? "https://api.themoviedb.org"}/3/search/${kind}?query=${encodeURIComponent(query)}&language=zh-CN&page=1`,
    { Authorization: `Bearer ${token}`, Accept: "application/json" });
  const results: Item[] = Array.isArray(result.results) ? result.results : [];
  return results.flatMap((item: Item) => {
    const itemKind = kind === "multi" ? item.media_type : kind;
    if (itemKind !== "movie" && itemKind !== "tv") return [];
    const title = text(itemKind === "movie" ? item.title : item.name);
    if (!title || item.id == null) return [];
    const original = text(itemKind === "movie" ? item.original_title : item.original_name);
    const animated = itemKind === "tv" && Array.isArray(item.genre_ids) && item.genre_ids.includes(16) && Array.isArray(item.origin_country) && item.origin_country.includes("JP");
    return [{ ...candidate("tmdb", `tmdb:${itemKind}:${item.id}`, itemKind === "movie" ? "movie" : animated ? "anime" : "series", title, original !== title ? original : null,
      cleanDate(itemKind === "movie" ? item.release_date : item.first_air_date), null,
      text(item.backdrop_path) ? `${config.providers.tmdb.imageBaseUrl ?? "https://image.tmdb.org"}/t/p/w780${item.backdrop_path}` : null,
      text(item.poster_path) ? `${config.providers.tmdb.imageBaseUrl ?? "https://image.tmdb.org"}/t/p/w500${item.poster_path}` : null), categoryEditable: itemKind === "tv" && !animated }];
  }).slice(0, config.providers.tmdb.maxResults);
}

export function rankLookupCandidates(items: WorkLookupCandidate[], input: { query: string; category: WorkCategory | "all"; config: WorkLookupConfig }): WorkLookupCandidate[] {
  const normalize = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]/gu, "");
  const q = normalize(input.query); const tokens = input.query.normalize("NFKC").toLowerCase().split(/[\s\p{P}\p{S}]+/u).map(normalize).filter((x) => x.length >= 2);
  const score = (item: WorkLookupCandidate) => {
    const names = [item.title, item.originalTitle ?? "", ...item.aliases].map(normalize).filter(Boolean);
    let relevance = 0;
    if (q && names.some((n) => n === q)) relevance = 1000;
    else if (q && names.some((n) => n.startsWith(q) || q.startsWith(n))) relevance = 700;
    else if (q && names.some((n) => n.includes(q) || q.includes(n))) relevance = 500;
    else if (names.some((n) => tokens.some((t) => n.includes(t)) || [...q].some((_, i) => i + 1 < q.length && n.includes(q.slice(i, i + 2))))) relevance = 250;
    const r = input.config.ranking; const rank = input.config.categoryProviders[input.category].indexOf(item.provider);
    const quality = (item.totalEpisodes && item.totalEpisodes > 0 ? r.hasEpisodesWeight : 0) + (item.releaseDate ? r.hasReleaseDateWeight : 0) +
      (item.originalTitle ? r.hasOriginalTitleWeight : 0) + (item.coverUrl && item.posterUrl ? r.hasDualArtworkWeight : item.coverUrl || item.posterUrl ? r.hasAnyArtworkWeight : 0) +
      (rank < 0 ? 0 : Math.max(0, 8 - rank * 4));
    return { relevance: relevance || (r.demoteUnmatchedNoise ? -500 : 0), quality };
  };
  return items.map((item, index) => ({ item, index, ...score(item) })).sort((a, b) => b.relevance - a.relevance || b.quality - a.quality || a.index - b.index).map((x) => x.item);
}
export async function lookupExternalWorks(input: {
  query: string; category: WorkCategory | "all"; tmdbToken?: string | null; igdbClientId?: string | null; igdbClientSecret?: string | null; steamGridDbApiKey?: string | null; fetcher?: Fetcher; config?: WorkLookupConfig;
}): Promise<{ items: WorkLookupCandidate[]; warnings: string[] }> {
  const { query, category } = input;
  const fetcher = input.fetcher ?? testFetcher ?? fetch;
  const config = input.config ?? DEFAULT_WORK_LOOKUP_CONFIG;
  const jobs: Array<{ name: string; run: () => Promise<WorkLookupCandidate[]> }> = [];
  const token = input.tmdbToken?.trim();
  const clientId = input.igdbClientId?.trim(), clientSecret = input.igdbClientSecret?.trim();
  for (const provider of config.categoryProviders[category]) {
    if (!config.providers[provider].enabled) continue;
    if (provider === "tmdb" && token) jobs.push({ name: "tmdb", run: () => tmdb(query, category, token, fetcher, config) });
    if (provider === "steam") jobs.push({ name: "steam", run: () => steam(query, fetcher, config) });
    if (provider === "igdb" && clientId && clientSecret) jobs.push({ name: "igdb", run: () => igdb(query, clientId, clientSecret, fetcher, config) });
    if (provider === "vndb") jobs.push({ name: "vndb", run: () => vndb(query, fetcher, config) });
    if (provider === "bangumi") {
      if (category === "all") for (const [type, limit] of [[2, 10], [6, 6], [4, 5]] as const)
        jobs.push({ name: `bangumi-${type}`, run: () => bangumi(query, category, fetcher, config, type, Math.min(limit, config.providers.bangumi.maxResults)) });
      else jobs.push({ name: "bangumi", run: () => bangumi(query, category, fetcher, config) });
    }
  }
  const results = await Promise.all(jobs.map(async (job) => {
    try { return { items: await job.run(), warning: null }; }
    catch { return { items: [] as WorkLookupCandidate[], warning: `${job.name} 查询失败` }; }
  }));
  const first = results.flatMap((result) => result.items);
  const terms = [...new Set(first.filter((x) => x.category === "game" && x.originalTitle && normalizeName(x.originalTitle) !== normalizeName(query)).map((x) => x.originalTitle!))].slice(0, 3);
  const extra = await Promise.all(terms.flatMap((term) => {
    const jobs: Promise<WorkLookupCandidate[]>[] = [];
    const covered = (provider: string) => first.some((x) => x.provider === provider && [x.title, x.originalTitle, ...x.aliases].some((name) => name && normalizeName(name) === normalizeName(term)));
    if (config.categoryProviders[category].includes("steam") && config.providers.steam.enabled && !covered("steam")) jobs.push(steam(term, fetcher, config).catch(() => []));
    if (config.categoryProviders[category].includes("igdb") && config.providers.igdb.enabled && clientId && clientSecret && !covered("igdb")) jobs.push(igdb(term, clientId, clientSecret, fetcher, config).catch(() => []));
    return jobs;
  }));
  const seen = new Set<string>();
  const items = [...first, ...extra.flat()].filter((item) => {
    if (seen.has(item.externalRef)) return false;
    seen.add(item.externalRef); return true;
  });
  await Promise.all([
    enrichCandidatesArtwork(items, { tmdbToken: token, steamGridDbApiKey: input.steamGridDbApiKey, resolveSteamId: (item) => steamIds.get(item), fetcher, config }),
    (async () => {
      if (!config.providers.steam.enabled) return;
      const linked = items.filter((item) => steamIds.has(item));
      const assets = await fetchSteamAssetsBatch(linked.map((item) => Number(steamIds.get(item))), { imgBase: config.providers.steam.imageBaseUrl ?? "https://shared.fastly.steamstatic.com", fetcher });
      for (const item of linked) {
        const images = assets.get(Number(steamIds.get(item)));
        if (images?.landscapes[0]) item.coverUrl = images.landscapes[0].url;
        if (images?.portraits[0]) item.posterUrl = images.portraits[0].url;
      }
    })(),
    ...(config.enrichTmdbTvEpisodes && token && config.providers.tmdb.enabled ? items.filter((x) => /^tmdb:tv:\d+$/.test(x.externalRef) && x.totalEpisodes == null).slice(0, 4).map(async (item) => {
      try {
        const response = await fetcher(`${config.providers.tmdb.apiBaseUrl ?? "https://api.themoviedb.org"}/3/tv/${item.externalRef.split(":")[2]}?language=zh-CN`,
          { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(3500) });
        if (!response.ok) return; const data = await response.json() as { number_of_episodes?: unknown };
        if (typeof data.number_of_episodes === "number" && Number.isInteger(data.number_of_episodes) && data.number_of_episodes > 0) item.totalEpisodes = data.number_of_episodes;
      } catch { /* optional metadata */ }
    }) : []),
  ]);
  return { items: rankLookupCandidates(mergeGameCandidates(items), { query, category, config }), warnings: results.flatMap((result) => result.warning ? [result.warning] : []) };
}
