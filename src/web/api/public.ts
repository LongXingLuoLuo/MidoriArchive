import { buildBilibiliUrl, formatSeconds, normalizeBvid } from "@/shared/bilibili";
import { DEFAULT_ABOUT_PAGE_CONFIG, getWorkStatusLabel, siteConfig } from "@/config/site.config";
import type {
  PublicAboutDto,
  PublicMetaResponse,
  PublicRecapEntryMeta,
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

const FALLBACK_RECAP_ENTRY: PublicRecapEntryMeta = {
  visibilityMode: "window",
  windowStart: "12-15",
  windowEnd: "01-15",
  isEntryVisible: false,
  defaultYear: new Date().getFullYear(),
  availableYears: [],
};

export function isRecapMonthDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{2}-\d{2}$/.test(value)) return false;
  const [month, day] = value.split("-").map(Number);
  return month >= 1 && month <= 12 && day >= 1 &&
    day <= new Date(Date.UTC(2000, month, 0)).getUTCDate();
}

export const FALLBACK_PUBLIC_META: PublicMetaResponse = {
  name: siteConfig.name,
  subtitle: siteConfig.subtitle,
  streamerName: siteConfig.streamerName,
  streamerUid: siteConfig.streamerUid,
  streamerRoomId: siteConfig.streamerRoomId,
  defaultTheme: siteConfig.defaultTheme,
  disclaimer: siteConfig.disclaimer,
  repositoryUrl: siteConfig.repositoryUrl,
  timezone: siteConfig.timezone,
  phase: siteConfig.phase,
  recapEntry: FALLBACK_RECAP_ENTRY,
};

export async function fetchPublicMeta(
  signal?: AbortSignal,
): Promise<PublicMetaResponse> {
  const payload = await requestJson<Partial<PublicMetaResponse>>(
    "/api/public/meta",
    signal,
  );
  const recap = payload.recapEntry;
  const mode = recap?.visibilityMode;
  return {
    recapEntry: {
      visibilityMode: mode === "always" || mode === "hidden" ? mode : "window",
      windowStart: isRecapMonthDay(recap?.windowStart)
        ? recap.windowStart
        : FALLBACK_RECAP_ENTRY.windowStart,
      windowEnd: isRecapMonthDay(recap?.windowEnd)
        ? recap.windowEnd
        : FALLBACK_RECAP_ENTRY.windowEnd,
      isEntryVisible: recap?.isEntryVisible === true,
      defaultYear: recap && Number.isInteger(recap.defaultYear)
        ? recap.defaultYear
        : FALLBACK_RECAP_ENTRY.defaultYear,
      availableYears: Array.isArray(recap?.availableYears)
        ? recap.availableYears.filter(Number.isInteger)
        : FALLBACK_RECAP_ENTRY.availableYears,
    },
    name:
      typeof payload.name === "string" && payload.name.trim()
        ? payload.name
        : FALLBACK_PUBLIC_META.name,
    subtitle:
      typeof payload.subtitle === "string"
        ? payload.subtitle
        : FALLBACK_PUBLIC_META.subtitle,
    streamerName:
      typeof payload.streamerName === "string" && payload.streamerName.trim()
        ? payload.streamerName
        : FALLBACK_PUBLIC_META.streamerName,
    streamerUid:
      typeof payload.streamerUid === "string" && payload.streamerUid.trim()
        ? payload.streamerUid
        : FALLBACK_PUBLIC_META.streamerUid,
    streamerRoomId:
      typeof payload.streamerRoomId === "string" && payload.streamerRoomId.trim()
        ? payload.streamerRoomId
        : FALLBACK_PUBLIC_META.streamerRoomId,
    defaultTheme:
      payload.defaultTheme === "dark" || payload.defaultTheme === "light"
        ? payload.defaultTheme
        : FALLBACK_PUBLIC_META.defaultTheme,
    disclaimer:
      typeof payload.disclaimer === "string"
        ? payload.disclaimer
        : FALLBACK_PUBLIC_META.disclaimer,
    repositoryUrl:
      typeof payload.repositoryUrl === "string"
        ? payload.repositoryUrl
        : FALLBACK_PUBLIC_META.repositoryUrl,
    timezone:
      typeof payload.timezone === "string" && payload.timezone.trim()
        ? payload.timezone
        : FALLBACK_PUBLIC_META.timezone,
    phase:
      typeof payload.phase === "string" && payload.phase.trim()
        ? payload.phase
        : FALLBACK_PUBLIC_META.phase,
  };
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
  /** 按钮显示文案：有精准起点时为 `14:20` / `P2` / `P2 14:20`，从头播放时为 `观看` */
  label: string;
  /** 仅在有精准落点时有值（`14:20` / `P2` / `P2 14:20`），从头播放（合并原 L1 + L4）时为 null */
  badgeLabel: string | null;
  /** 是否有精准落点（用于按钮高亮与样式区分） */
  isPrecise: boolean;
  level: 1 | 2 | 3 | 4;
}

export const isWorkAnchorExcluded = (anchor?: WorkAnchor | null): boolean => anchor?.level === 0;

export function resolveWorkAnchorAction(
  bvid: string,
  anchor: WorkAnchor | null | undefined,
  options?: { totalPages?: number },
): AnchorActionMeta {
  const level = anchor?.level ?? 4;
  const isSinglePage = (options?.totalPages ?? 1) <= 1;

  if (level === 3) {
    const page = anchor?.page && anchor.page >= 1 ? anchor.page : 1;
    const startSec =
      typeof anchor?.startSec === "number" && anchor.startSec >= 0
        ? Math.floor(anchor.startSec)
        : 0;

    if (startSec > 0) {
      const badgeLabel =
        isSinglePage && page === 1
          ? formatSeconds(startSec)
          : `P${page} ${formatSeconds(startSec)}`;
      return {
        href: safeBuildBilibiliVideoUrl(bvid, { pageNum: page, startSec }),
        label: badgeLabel,
        badgeLabel,
        isPrecise: true,
        level: 3,
      };
    }

    if (page > 1) {
      const badgeLabel = `P${page}`;
      return {
        href: safeBuildBilibiliVideoUrl(bvid, { pageNum: page }),
        label: badgeLabel,
        badgeLabel,
        isPrecise: true,
        level: 3,
      };
    }

    return {
      href: safeBuildBilibiliVideoUrl(bvid),
      label: "观看",
      badgeLabel: null,
      isPrecise: false,
      level: 3,
    };
  }

  if (level === 2) {
    const page = anchor?.page && anchor.page >= 1 ? anchor.page : 1;
    if (page > 1 || !isSinglePage) {
      const badgeLabel = `P${page}`;
      return {
        href: safeBuildBilibiliVideoUrl(bvid, { pageNum: page }),
        label: badgeLabel,
        badgeLabel,
        isPrecise: true,
        level: 2,
      };
    }

    return {
      href: safeBuildBilibiliVideoUrl(bvid),
      label: "观看",
      badgeLabel: null,
      isPrecise: false,
      level: 2,
    };
  }

  return {
    href: safeBuildBilibiliVideoUrl(bvid),
    label: "观看",
    badgeLabel: null,
    isPrecise: false,
    level: level === 1 ? 1 : 4,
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
