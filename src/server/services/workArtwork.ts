import type { WorkArtworkLookupResult, WorkArtworkOption, WorkArtworkProvider, WorkCategory, WorkLookupCandidate, WorkLookupConfig } from "../../shared/types";
import { DEFAULT_WORK_LOOKUP_CONFIG } from "./siteSettings";
import { dedupeArtworkOptionsStructurally, dedupeArtworkOptionsVisually } from "./imageDedupe";
import { queryIgdb, queryVndb, igdbSteamId, igdbImage, vndbImage } from "./gameProviders";

type Fetcher = typeof fetch;
type Json = Record<string, any>;
let testFetcher: Fetcher | undefined;
export function setWorkArtworkFetcherForTest(fetcher?: Fetcher): void { testFetcher = fetcher; }
const https = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  try { return new URL(value).protocol === "https:" ? value : null; } catch { return null; }
};
const bgmUrl = (value: unknown, config: WorkLookupConfig): string | null => https(typeof value === "string" ? value.replace(/^https?:\/\/lain\.bgm\.tv(?=\/)/i, config.providers.bangumi.imageBaseUrl ?? "https://lain.bgm.tv") : value);
const anilistUrl = (value: unknown, config: WorkLookupConfig): string | null => https(typeof value === "string" && config.providers.anilist.imageBaseUrl ? value.replace(/^https:\/\/s4\.anilist\.co(?=\/|$)/i, config.providers.anilist.imageBaseUrl) : value);
const baseSteam = (id: string, config: WorkLookupConfig) => `${config.providers.steam.imageBaseUrl ?? "https://shared.fastly.steamstatic.com"}/store_item_assets/steam/apps/${id}`;
const stripSeason = (value: string) => value.replace(/第[一二三四五六七八九十\d]+[季部期]|season\s*\d+|oad|ova|剧场版|電影|电影|ー.*?ー|bonus\s*stage/gi, "").trim();
const key = (value: string | null) => stripSeason(value ?? "").normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]/gu, "");
async function getJson(fetcher: Fetcher, url: string, init: RequestInit = {}, timeout = 8000): Promise<Json> {
  const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return await response.json() as Json;
}
async function head(fetcher: Fetcher, url: string): Promise<boolean> {
  return (await fetcher(url, { method: "HEAD", signal: AbortSignal.timeout(3000) })).status === 200;
}
const gqlHeaders = { Accept: "application/json", "Content-Type": "application/json" };
const bgmHeaders = { Accept: "application/json", "User-Agent": "MidoriArchive/1.0" };
type SteamArtwork = { landscapes: WorkArtworkOption[]; portraits: WorkArtworkOption[] };
async function fetchSteamGridImages(input: { appId?: string | null; terms: string[]; apiKey: string; fetcher: Fetcher; config: WorkLookupConfig }): Promise<Json[][]> {
  const base = input.config.providers.steamgriddb.apiBaseUrl ?? "https://www.steamgriddb.com";
  const headers = { Authorization: `Bearer ${input.apiKey}`, Accept: "application/json" };
  let id: unknown;
  if (input.appId && /^\d+$/.test(input.appId)) {
    try { id = (await getJson(input.fetcher, `${base}/api/v2/games/steam/${input.appId}`, { headers })).data?.id; } catch { /* fall back to names */ }
  }
  for (const term of input.terms.slice(0, 2)) {
    if (id) break;
    try {
      const found = await getJson(input.fetcher, `${base}/api/v2/search/autocomplete/${encodeURIComponent(term)}`, { headers });
      id = Array.isArray(found.data) ? found.data[0]?.id : found.data?.id;
    } catch { /* try the next term */ }
  }
  if (!id || !/^\d+$/.test(String(id))) return [[], [], []];
  const paths = [`heroes/game/${id}`, `grids/game/${id}?dimensions=600x900`, `grids/game/${id}?dimensions=460x215,920x430`];
  const settled = await Promise.allSettled(paths.map((path) => getJson(input.fetcher, `${base}/api/v2/${path}`, { headers })));
  if (settled.every((row) => row.status === "rejected")) throw new Error("SteamGridDB artwork unavailable");
  return settled.map((row) => row.status === "fulfilled" && Array.isArray(row.value.data) ? row.value.data : []);
}
function steamGridUrl(value: unknown, config: WorkLookupConfig): string | null {
  const url = https(value);
  return url && config.providers.steamgriddb.imageBaseUrl
    ? url.replace(/^https:\/\/cdn2?\.steamgriddb\.com(?=\/)/i, config.providers.steamgriddb.imageBaseUrl) : url;
}
const steamAssets = [
  ["main_capsule", "Steam 16:9 封面", 616, 353, true],
  ["header", "Steam 商店头图", 460, 215, true],
  ["library_hero", "Steam 宽幅主视觉", 1920, 620, true],
  ["library_capsule_2x", "Steam 高清竖版封面", 1200, 1800, false],
  ["library_capsule", "Steam 竖版封面", 600, 900, false],
] as const;
const legacyAssets = ["capsule_616x353.jpg", "header.jpg", "library_hero.jpg", "library_600x900_2x.jpg", "library_600x900.jpg"] as const;

export async function fetchSteamAssetsBatch(appIds: number[], options: { imgBase: string; fetcher: Fetcher }): Promise<Map<number, SteamArtwork>> {
  const found = new Map<number, SteamArtwork>();
  const ids = [...new Set(appIds)].filter((id) => Number.isSafeInteger(id) && id > 0);
  if (!ids.length) return found;
  const input = { ids: ids.map((appid) => ({ appid })), context: { language: "schinese", country_code: "CN" }, data_request: { include_assets: true } };
  try {
    const data = await getJson(options.fetcher, `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`, { headers: { Accept: "application/json" } }, 6000);
    const items = data.response?.store_items;
    if (!Array.isArray(items)) return found;
    for (const item of items) {
      if (!ids.includes(item.appid)) continue;
      const assets = item.assets; const format = assets?.asset_url_format;
      if (typeof format !== "string" || !format.startsWith("steam/apps/") || !format.includes("${FILENAME}")) continue;
      const images: SteamArtwork = { landscapes: [], portraits: [] }; const seen = new Set<string>();
      for (const [field, label, width, height, landscape] of steamAssets) {
        const filename = assets[field];
        if (typeof filename !== "string" || !filename.trim() || /[\\?#]/.test(filename) ||
          filename.split("/").some((part: string) => !part || part === "." || part === "..")) continue;
        const url = `${options.imgBase.replace(/\/+$/, "")}/store_item_assets/${format.replace("${FILENAME}", filename)}`;
        if (seen.has(url)) continue; seen.add(url);
        (landscape ? images.landscapes : images.portraits).push({ url, provider: "steam", label, width, height });
      }
      if (images.landscapes.length || images.portraits.length) found.set(item.appid, images);
    }
  } catch { /* fixed paths are the fallback for missing or unavailable metadata */ }
  return found;
}

async function legacySteamAssets(id: string, config: WorkLookupConfig, fetcher: Fetcher, landscape = true, portrait = true): Promise<SteamArtwork> {
  const result: SteamArtwork = { landscapes: [], portraits: [] };
  const rows = await Promise.all(steamAssets.map(async ([, label, width, height, isLandscape], index) => {
    if ((isLandscape && !landscape) || (!isLandscape && !portrait)) return null;
    const url = `${baseSteam(id, config)}/${legacyAssets[index]}`;
    return await head(fetcher, url).catch(() => false) ? { url, provider: "steam" as const, label, width, height, isLandscape } : null;
  }));
  for (const row of rows) if (row) {
    const { isLandscape, ...option } = row; (isLandscape ? result.landscapes : result.portraits).push(option);
  }
  return result;
}

export async function enrichCandidatesArtwork(candidates: WorkLookupCandidate[], options: { tmdbToken?: string | null; steamGridDbApiKey?: string | null; resolveSteamId?: (item: WorkLookupCandidate) => string | undefined; fetcher?: Fetcher; config?: WorkLookupConfig } = {}): Promise<void> {
  const fetcher = options.fetcher ?? testFetcher ?? fetch;
  const config = options.config ?? DEFAULT_WORK_LOOKUP_CONFIG;
  const backdrops = candidates.filter((item) => item.provider === "tmdb" && item.coverUrl?.startsWith(`${config.providers.tmdb.imageBaseUrl ?? "https://image.tmdb.org"}/t/p/w780/`))
    .map((item) => ({ cover: item.coverUrl!, keys: [key(item.title), key(item.originalTitle)].filter((x) => [...x].length >= 2) }));
  for (const item of candidates) {
    if (item.provider !== "bangumi" || item.category === "game") continue;
    const names = [key(item.title), key(item.originalTitle)].filter((x) => [...x].length >= 2);
    const match = backdrops.find((row) => names.some((a) => row.keys.some((b) => a.includes(b) || b.includes(a))));
    if (match) item.coverUrl = match.cover;
  }
  const steam = config.providers.steam.enabled ? candidates.filter((item) => item.provider === "steam") : [];
  const anime = config.providers.anilist.enabled ? candidates.filter((item) => item.provider === "bangumi" && item.category === "anime" && !item.coverUrl).slice(0, Math.min(8, config.providers.anilist.maxResults)) : [];
  await Promise.all([
    (async () => {
      const ids = steam.flatMap((item) => { const id = /^steam:(\d+)$/.exec(item.externalRef)?.[1]; return id ? [Number(id)] : []; });
      const images = await fetchSteamAssetsBatch(ids, { imgBase: config.providers.steam.imageBaseUrl ?? "https://shared.fastly.steamstatic.com", fetcher });
      await Promise.all(steam.map(async (item) => {
        const id = /^steam:(\d+)$/.exec(item.externalRef)?.[1]; if (!id) return;
        const assets = images.get(Number(id)); const fallback = await legacySteamAssets(id, config, fetcher, !assets?.landscapes.length, !assets?.portraits.length);
        item.coverUrl = assets?.landscapes[0]?.url ?? fallback.landscapes[0]?.url ?? null;
        item.posterUrl = assets?.portraits[0]?.url ?? fallback.portraits[0]?.url ?? null;
      }));
      const matches = steam.filter((item) => item.coverUrl).map((item) => ({
        cover: item.coverUrl!, keys: [key(item.title), key(item.originalTitle)].filter((x) => [...x].length >= 2),
      }));
      for (const item of candidates) {
        if (item.provider !== "bangumi" || item.category !== "game" || item.coverUrl) continue;
        const names = [key(item.title), key(item.originalTitle)].filter((x) => [...x].length >= 2);
        const match = matches.find((row) => names.some((a) => row.keys.includes(a)));
        if (match) item.coverUrl = match.cover;
      }
    })(),
    (async () => {
      if (!anime.length) return;
      const variables = Object.fromEntries(anime.map((item, i) => [`q${i}`, item.originalTitle || item.title]));
      const params = anime.map((_, i) => `$q${i}: String`).join(", ");
      const fields = anime.map((_, i) => `m${i}: Media(search: $q${i}, type: ANIME) { bannerImage }`).join("\n");
      try {
        const result = await getJson(fetcher, config.providers.anilist.apiBaseUrl ?? "https://graphql.anilist.co", { method: "POST", headers: gqlHeaders,
          body: JSON.stringify({ query: `query (${params}) {\n${fields}\n}`, variables }) }, 4000);
        anime.forEach((item, i) => { const url = anilistUrl(result.data?.[`m${i}`]?.bannerImage, config); if (url) item.coverUrl = url; });
      } catch { /* optional enrichment */ }
    })(),
  ]);
  const gridKey = options.steamGridDbApiKey?.trim();
  if (gridKey && config.providers.steamgriddb.enabled) {
    const missing = candidates.filter((item) => item.category === "game" && (!item.coverUrl || !item.posterUrl)).slice(0, 4);
    await Promise.all(missing.map(async (item) => {
      try {
        const appId = options.resolveSteamId?.(item) ?? /^steam:(\d+)$/.exec(item.externalRef)?.[1] ??
          item.alternateRefs?.map((ref) => /^steam:(\d+)$/.exec(ref)?.[1]).find(Boolean);
        const rows = await fetchSteamGridImages({ appId, terms: [item.originalTitle || item.title], apiKey: gridKey, fetcher, config });
        item.coverUrl ??= [...rows[0], ...rows[2]].map((row) => steamGridUrl(row.url, config)).find(Boolean) ?? null;
        item.posterUrl ??= rows[1].map((row) => steamGridUrl(row.url, config)).find(Boolean) ?? null;
      } catch { /* optional enrichment */ }
    }));
  }
}

export async function lookupWorkArtwork(input: {
  title: string; aliases: string[]; category: WorkCategory; externalRef: string | null;
  query?: string; tmdbToken?: string | null; fetcher?: Fetcher; config?: WorkLookupConfig;
  visualDedupe?: boolean; imageFetcher?: Fetcher;
  igdbClientId?: string | null; igdbClientSecret?: string | null; steamGridDbApiKey?: string | null;
}): Promise<WorkArtworkLookupResult> {
  const fetcher = input.fetcher ?? testFetcher ?? fetch;
  const config = input.config ?? DEFAULT_WORK_LOOKUP_CONFIG;
  const token = input.tmdbToken?.trim(); const custom = input.query?.trim();
  const igdbClientId = input.igdbClientId?.trim(), igdbClientSecret = input.igdbClientSecret?.trim(), steamGridDbApiKey = input.steamGridDbApiKey?.trim();
  const query = custom || stripSeason(input.title) || input.aliases[0] || input.title;
  const searchTerms = custom ? [custom] : [...new Set([input.title, ...input.aliases].map(stripSeason).filter(Boolean))]
    .sort((a, b) => Number(!/^[\x00-\x7f]+$/.test(a)) - Number(!/^[\x00-\x7f]+$/.test(b)));
  const jobs: Array<{ name: string; run: () => Promise<{ landscapes: WorkArtworkOption[]; portraits: WorkArtworkOption[] }> }> = [];
  const samples = new WeakMap<WorkArtworkOption, string>();
  const option = (url: string, provider: WorkArtworkProvider, label: string, width: number | null = null, height: number | null = null): WorkArtworkOption =>
    ({ url, provider, label, width, height });
  const empty = () => ({ landscapes: [] as WorkArtworkOption[], portraits: [] as WorkArtworkOption[] });
  if (config.providers.tmdb.enabled && token && input.category !== "game") jobs.push({ name: "TMDB", run: async () => {
    const result = empty(); const ref = !custom && /^tmdb:(movie|tv):(\d+)$/.exec(input.externalRef ?? "");
    let kind: string | undefined = ref ? ref[1] : undefined; let id: string | number | undefined = ref ? ref[2] : undefined;
    let selected: Json | undefined;
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    if (!id) {
      const searchKind = input.category === "movie" ? "movie" : ["series", "anime"].includes(input.category) ? "tv" : "multi";
      for (const term of [...new Set([query, ...searchTerms])].slice(0, 2)) {
        const data = await getJson(fetcher, `${config.providers.tmdb.apiBaseUrl ?? "https://api.themoviedb.org"}/3/search/${searchKind}?query=${encodeURIComponent(term)}&language=zh-CN&page=1`, { headers });
        selected = (Array.isArray(data.results) ? data.results : []).find((x: Json) => x.id != null && (searchKind !== "multi" || x.media_type === "movie" || x.media_type === "tv"));
        if (selected) break;
      }
      if (!selected) return result;
      kind = searchKind === "multi" ? selected.media_type : searchKind; id = selected.id;
    }
    const images = await getJson(fetcher, `${config.providers.tmdb.apiBaseUrl ?? "https://api.themoviedb.org"}/3/${kind}/${id}/images?include_image_language=zh,ja,en,null`, { headers });
    const add = (rows: unknown, list: WorkArtworkOption[], size: string, label: string) => {
      if (!Array.isArray(rows)) return;
      for (const row of rows.slice(0, 12)) if (typeof row.file_path === "string" && row.file_path.startsWith("/"))
        list.push(option(`${config.providers.tmdb.imageBaseUrl ?? "https://image.tmdb.org"}/t/p/${size}${row.file_path}`, "tmdb", label, typeof row.width === "number" ? row.width : null, typeof row.height === "number" ? row.height : null));
    };
    add(images.backdrops, result.landscapes, "w780", "TMDB 剧照"); add(images.posters, result.portraits, "w500", "TMDB 海报");
    if (!result.landscapes.length && selected?.backdrop_path) add([{ file_path: selected.backdrop_path }], result.landscapes, "w780", "TMDB 剧照");
    if (!result.portraits.length && selected?.poster_path) add([{ file_path: selected.poster_path }], result.portraits, "w500", "TMDB 海报");
    return result;
  } });
  const steamRef = !custom ? /^steam:(\d+)$/.exec(input.externalRef ?? "") : null;
  const igdbRef = !custom ? /^igdb:(\d+)$/.exec(input.externalRef ?? "") : null;
  const vndbRef = !custom ? /^vndb:(v\d+)$/.exec(input.externalRef ?? "") : null;
  const gameLike = input.category === "game" || input.category === "other" || !!steamRef || !!igdbRef || !!vndbRef;
  const igdbRows = config.providers.igdb.enabled && igdbClientId && igdbClientSecret && gameLike
    ? queryIgdb({ id: igdbRef?.[1], query: searchTerms[0] ?? query, clientId: igdbClientId, clientSecret: igdbClientSecret, fetcher, config }) : null;
  // Attach a rejection handler immediately; jobs consume the same promise below.
  igdbRows?.catch(() => {});
  const resolvedSteamIds: Promise<string[]> = steamRef ? Promise.resolve([steamRef[1]]) :
    config.providers.steam.enabled && (input.category === "game" || input.category === "other")
      ? Promise.all(searchTerms.map(async (term) =>
        (await getJson(fetcher, `${config.providers.steam.apiBaseUrl ?? "https://store.steampowered.com"}/api/storesearch/?term=${encodeURIComponent(term)}&l=schinese&cc=CN`).catch(() => ({} as Json))).items?.slice(0, Math.min(2, config.providers.steam.maxResults)).map((x: Json) => String(x.id)).filter((x: string) => /^\d+$/.test(x)) ?? []))
        .then((lists) => [...new Set<string>(lists.flat())])
      : Promise.resolve([]);
  if (config.providers.steam.enabled && (steamRef || input.category === "game" || input.category === "other")) jobs.push({ name: "Steam", run: async () => {
    const result = empty();
    const ids = [...await resolvedSteamIds];
    if (igdbRows) for (const row of await igdbRows.catch(() => [])) { const id = igdbSteamId(row); if (id && !ids.includes(id)) ids.push(id); }
    const batch = await fetchSteamAssetsBatch(ids.map(Number), { imgBase: config.providers.steam.imageBaseUrl ?? "https://shared.fastly.steamstatic.com", fetcher });
    const all = await Promise.all(ids.map(async (id) => {
      const assets = batch.get(Number(id));
      const fallback = await legacySteamAssets(id, config, fetcher, !assets?.landscapes.length, !assets?.portraits.length);
      return { landscapes: assets?.landscapes.length ? assets.landscapes : fallback.landscapes,
        portraits: assets?.portraits.length ? assets.portraits : fallback.portraits };
    }));
    result.landscapes.push(...all.flatMap((x) => x.landscapes)); result.portraits.push(...all.flatMap((x) => x.portraits));
    return result;
  } });
  if (config.providers.anilist.enabled && (input.category === "anime" || input.category === "other")) jobs.push({ name: "AniList", run: async () => {
    const result = empty();
    const data = await getJson(fetcher, config.providers.anilist.apiBaseUrl ?? "https://graphql.anilist.co", { method: "POST", headers: gqlHeaders, body: JSON.stringify({
      query: "query ($q: String) { Page(perPage: 5) { media(search: $q, type: ANIME) { title { native romaji } bannerImage coverImage { extraLarge large } } } }",
      variables: { q: searchTerms[0] ?? query },
    }) }, 4000);
    for (const media of data.data?.Page?.media ?? []) {
      const banner = anilistUrl(media.bannerImage, config); const cover = anilistUrl(media.coverImage?.extraLarge, config) ?? anilistUrl(media.coverImage?.large, config);
      if (banner) result.landscapes.push(option(banner, "anilist", "AniList 横图"));
      if (cover) result.portraits.push(option(cover, "anilist", "AniList 海报"));
    }
    return result;
  } });
  const bgm = async () => {
    const result = empty(); const ref = !custom && /^bgm:(\d+)$/.exec(input.externalRef ?? "");
    const base = config.providers.bangumi.apiBaseUrl ?? "https://api.bgm.tv";
    const data = await getJson(fetcher, ref ? `${base}/v0/subjects/${ref[1]}` : `${base}/search/subject/${encodeURIComponent(query)}?max_results=${Math.min(5, config.providers.bangumi.maxResults)}`, { headers: bgmHeaders });
    const entries = ref ? [data] : Array.isArray(data.list) ? data.list.slice(0, Math.min(5, config.providers.bangumi.maxResults)) : [];
    for (const item of entries) { const url = bgmUrl(item.images?.large, config) ?? bgmUrl(item.images?.medium, config) ?? bgmUrl(item.images?.common, config); if (url) result.portraits.push(option(url, "bangumi", "Bangumi 海报")); }
    return result;
  };
  if (config.providers.bangumi.enabled) jobs.push({ name: "Bangumi", run: bgm });
  if (igdbRows) jobs.push({ name: "IGDB", run: async () => {
    const result = empty();
    for (const row of await igdbRows) {
      const cover = igdbImage(row.cover?.image_id, "t_cover_big", config);
      if (cover) {
        const item = option(cover, "igdb", "IGDB 封面");
        const thumb = igdbImage(row.cover?.image_id, "t_thumb", config); if (thumb) samples.set(item, thumb);
        result.portraits.push(item);
      }
      for (const image of [...(row.artworks ?? []), ...(row.screenshots ?? [])]) {
        const url = igdbImage(image.image_id, "t_screenshot_big", config);
        if (url) {
          const item = option(url, "igdb", "IGDB 截图");
          const thumb = igdbImage(image.image_id, "t_thumb", config); if (thumb) samples.set(item, thumb);
          result.landscapes.push(item);
        }
      }
    }
    return result;
  } });
  if (config.providers.vndb.enabled && (input.category === "game" || vndbRef)) jobs.push({ name: "VNDB", run: async () => {
    const result = empty();
    for (const row of await queryVndb({ id: vndbRef?.[1], query: searchTerms[0] ?? query, fetcher, config, screenshots: true })) {
      const cover = vndbImage(row.image?.url, config);
      if (cover) result.portraits.push(option(cover, "vndb", "VNDB 封面"));
      for (const image of row.screenshots ?? []) { const url = vndbImage(image.url, config); if (url) result.landscapes.push(option(url, "vndb", "VNDB 截图")); }
    }
    return result;
  } });
  if (config.providers.steamgriddb.enabled && steamGridDbApiKey && gameLike) jobs.push({ name: "SteamGridDB", run: async () => {
    const result = empty();
    const associated = steamRef?.[1] ?? (igdbRows ? (await igdbRows.catch(() => [])).map(igdbSteamId).find(Boolean) : null) ?? (await resolvedSteamIds)[0];
    const rows = await fetchSteamGridImages({ appId: associated, terms: searchTerms, apiKey: steamGridDbApiKey, fetcher, config });
    rows.forEach((data, i) => { for (const image of data) {
      const url = steamGridUrl(image.url, config); if (!url) continue;
      const item = option(url, "steamgriddb", "SteamGridDB", typeof image.width === "number" ? image.width : null, typeof image.height === "number" ? image.height : null);
      const thumb = steamGridUrl(image.thumb, config); if (thumb) samples.set(item, thumb);
      (i === 1 ? result.portraits : result.landscapes).push(item);
    } });
    return result;
  } });
  const settled = await Promise.all(jobs.map(async (job) => {
    try { return { ...await job.run(), warning: null }; } catch { return { ...empty(), warning: `${job.name} 查询失败` }; }
  }));
  if (config.providers.bangumi.enabled && input.category === "game" && !jobs.some((job) => job.name === "Bangumi") && settled.every((result) => !result.landscapes.length && !result.portraits.length)) {
    try { settled.push({ ...await bgm(), warning: null }); } catch { settled.push({ ...empty(), warning: "Bangumi 查询失败" }); }
  }
  let landscapes = dedupeArtworkOptionsStructurally(settled.flatMap((x) => x.landscapes));
  let portraits = dedupeArtworkOptionsStructurally(settled.flatMap((x) => x.portraits));
  if (input.visualDedupe ?? (!!input.imageFetcher || (!input.fetcher && !testFetcher))) {
    [landscapes, portraits] = await Promise.all([landscapes, portraits].map((items) =>
      dedupeArtworkOptionsVisually(items, { fetcher: input.imageFetcher, resolveSampleUrl: (item) => samples.get(item) ?? item.url })));
  }
  return { landscapes, portraits,
    tmdbConfigured: !!token, igdbConfigured: !!(igdbClientId && igdbClientSecret), steamGridDbConfigured: !!steamGridDbApiKey,
    warnings: settled.flatMap((x) => x.warning ? [x.warning] : []) };
}
