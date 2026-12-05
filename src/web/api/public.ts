import { buildBilibiliUrl, formatSeconds, normalizeBvid } from "@/shared/bilibili";
import { DEFAULT_ABOUT_PAGE_CONFIG, getWorkStatusLabel, siteConfig } from "@/config/site.config";
import type {
  PublicAboutDto,
  PublicStreamDetailDto,
  PublicStreamListResponse,
  PublicWorkDetailDto,
  PublicWorkListResponse,
  WorkAnchor,
  WorkCategory,
  WorkDomain,
  WorkStatus,
} from "@/shared/types";

export class PublicApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "PublicApiError";
    this.status = status;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

async function requestJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  const payload = (await response.json().catch(() => null)) as
    | ({ ok?: boolean; error?: string } & Record<string, unknown>)
    | null;

  if (!response.ok || payload?.ok === false) {
    const message =
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error
        : `请求失败（${response.status}）`;
    throw new PublicApiError(response.status, message);
  }

  return payload as T;
}

export interface FetchPublicWorksParams {
  group?: WorkDomain | "all";
  category?: WorkCategory | "all";
  includeCommentary?: boolean;
  status?: WorkStatus | "all";
  hasActiveVideo?: boolean;
  q?: string;
  sort?: "desc" | "asc";
}

export async function fetchPublicWorks(
  params: FetchPublicWorksParams,
  signal?: AbortSignal,
): Promise<PublicWorkListResponse> {
  const query = new URLSearchParams();
  if (params.group) query.set("group", params.group);
  if (params.sort === "asc") query.set("sort", "asc");
  if (params.includeCommentary === false) query.set("includeCommentary", "0");
  if (params.category && params.category !== "all") {
    query.set("category", params.category);
  }
  if (params.status && params.status !== "all") {
    query.set("status", params.status);
  }
  if (params.hasActiveVideo) {
    query.set("hasActiveVideo", "1");
  }
  const trimmedQ = params.q?.trim() ?? "";
  if (trimmedQ) {
    query.set("q", trimmedQ);
  }

  const suffix = query.toString();
  return requestJson<PublicWorkListResponse>(
    `/api/public/works${suffix ? `?${suffix}` : ""}`,
    signal,
  );
}

export async function fetchPublicWorkDetail(
  slug: string,
  signal?: AbortSignal,
): Promise<PublicWorkDetailDto> {
  const payload = await requestJson<{ ok: true; item: PublicWorkDetailDto }>(
    `/api/public/works/${encodeURIComponent(slug)}`,
    signal,
  );
  return payload.item;
}

export interface FetchPublicStreamsParams {
  month?: string | null;
  date?: string | null;
  hasActiveVideo?: boolean;
  quickTag?: string | null;
  q?: string;
  limit?: number;
  offset?: number;
}

export async function fetchPublicStreams(
  params: FetchPublicStreamsParams,
  signal?: AbortSignal,
): Promise<PublicStreamListResponse> {
  const query = new URLSearchParams();
  if (params.month) {
    query.set("month", params.month);
  }
  if (params.date) {
    query.set("date", params.date);
  }
  if (params.hasActiveVideo) {
    query.set("hasActiveVideo", "1");
  }
  if (params.quickTag) {
    query.set("quickTag", params.quickTag);
  }
  const trimmedQ = params.q?.trim() ?? "";
  if (trimmedQ) {
    query.set("q", trimmedQ);
  }
  if (typeof params.limit === "number") {
    query.set("limit", String(params.limit));
  }
  if (typeof params.offset === "number" && params.offset > 0) {
    query.set("offset", String(params.offset));
  }

  const suffix = query.toString();
  return requestJson<PublicStreamListResponse>(
    `/api/public/streams${suffix ? `?${suffix}` : ""}`,
    signal,
  );
}

export async function fetchPublicStreamDetail(
  id: string,
  signal?: AbortSignal,
): Promise<PublicStreamDetailDto> {
  const payload = await requestJson<{ ok: true; item: PublicStreamDetailDto }>(
    `/api/public/streams/${encodeURIComponent(id)}`,
    signal,
  );
  return payload.item;
}

export const FALLBACK_PUBLIC_ABOUT: PublicAboutDto = {
  site: { name: siteConfig.name, subtitle: siteConfig.subtitle, streamerName: siteConfig.streamerName,
    disclaimer: siteConfig.disclaimer, license: siteConfig.license, timezone: siteConfig.timezone,
    purpose: siteConfig.aboutPurpose, principles: siteConfig.aboutPrinciples },
  config: structuredClone(DEFAULT_ABOUT_PAGE_CONFIG),
  stats: { watchWorkCount: 0, gameWorkCount: 0, completedWorkCount: 0, publishedStreamCount: 0,
    activeVideoCount: 0, activeClipCount: 0, earliestStreamDate: null, latestStreamDate: null },
  trackedUps: [], contributors: [],
};

export async function fetchPublicAbout(
  signal?: AbortSignal,
): Promise<PublicAboutDto> {
  const payload = await requestJson<PublicAboutDto & { ok?: boolean }>(
    "/api/public/about",
    signal,
  );
  return {
    site: payload.site ?? FALLBACK_PUBLIC_ABOUT.site,
    config: { ...FALLBACK_PUBLIC_ABOUT.config, ...payload.config },
    stats: { ...FALLBACK_PUBLIC_ABOUT.stats, ...payload.stats },
    trackedUps: Array.isArray(payload.trackedUps) ? payload.trackedUps : [],
    contributors: Array.isArray(payload.contributors)
      ? payload.contributors
      : [],
  };
}

export function safeBuildBilibiliVideoUrl(
  bvid: string,
  options?: { pageNum?: number; startSec?: number },
): string {
  const normalized = normalizeBvid(bvid);
  if (normalized) {
    return buildBilibiliUrl(normalized, options);
  }
  return `https://www.bilibili.com/video/${encodeURIComponent(bvid.trim())}`;
}

export interface AnchorActionMeta {
  href: string;
  label: string;
  level: 1 | 2 | 3 | 4;
}

export const isWorkAnchorExcluded = (anchor?: WorkAnchor | null): boolean => anchor?.level === 0;

export function resolveWorkAnchorAction(
  bvid: string,
  anchor: WorkAnchor | null | undefined,
): AnchorActionMeta {
  const level = anchor?.level ?? 4;

  if (level === 1) {
    return {
      href: safeBuildBilibiliVideoUrl(bvid),
      label: "独立稿件",
      level: 1,
    };
  }

  if (level === 2) {
    const page = anchor?.page && anchor.page >= 1 ? anchor.page : 1;
    return {
      href: safeBuildBilibiliVideoUrl(bvid, { pageNum: page }),
      label: `P${page} 直达`,
      level: 2,
    };
  }

  if (level === 3) {
    const page = anchor?.page && anchor.page >= 1 ? anchor.page : 1;
    const startSec =
      typeof anchor?.startSec === "number" && anchor.startSec >= 0
        ? Math.floor(anchor.startSec)
        : 0;
    return {
      href: safeBuildBilibiliVideoUrl(bvid, { pageNum: page, startSec }),
      label: `空降 P${page} ${formatSeconds(startSec)}`,
      level: 3,
    };
  }

  return {
    href: safeBuildBilibiliVideoUrl(bvid),
    label: "原稿开头",
    level: 4,
  };
}

export function formatStreamDuration(durationSec: number | null): string | null {
  if (durationSec === null || !Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }
  const totalMinutes = Math.round(durationSec / 60);
  if (totalMinutes < 1) {
    return "不足 1 分钟";
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) {
    return `${minutes} 分钟`;
  }
  if (minutes === 0) {
    return `${hours} 小时`;
  }
  return `${hours} 小时 ${minutes} 分`;
}

export function formatWorkProgressSummary(work: {
  category?: WorkCategory;
  status: WorkStatus;
  currentEpisode: number | null;
  totalEpisodes: number | null;
  progressSummary?: string | null;
}): string {
  if (work.category === "game") return work.progressSummary || getWorkStatusLabel(work.status, "game");
  if (work.currentEpisode !== null && work.totalEpisodes !== null) {
    return `已看 ${work.currentEpisode}/${work.totalEpisodes} 集`;
  }
  if (work.currentEpisode !== null) {
    return `已看 ${work.currentEpisode} 集`;
  }
  return getWorkStatusLabel(work.status, "watch");
}
