import { siteConfig } from "@/config/site.config";
import { buildBilibiliUrl, formatSeconds } from "@/shared/bilibili";
import { WORK_CATEGORY_VALUES } from "@/shared/types";
import type {
  BilibiliVideoLookupResult,
  StreamStatus,
  TrackedUpRole,
  VideoAvailability,
  WorkAnchor,
  WorkArtworkProvider,
  WorkLookupProvider,
  WorkStatus,
} from "@/shared/types";
import { AdminApiError } from "@/web/api/admin";
import type { BadgeProps } from "@/web/components/ui";

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

export const STREAM_STATUS_META: Record<
  StreamStatus,
  { label: string; variant: BadgeVariant }
> = {
  draft: { label: "待审草稿", variant: "warn" },
  published: { label: "已发布", variant: "success" },
  archived: { label: "已归档", variant: "default" },
};

export const VIDEO_AVAILABILITY_META: Record<
  VideoAvailability,
  { label: string; variant: BadgeVariant; order: number }
> = {
  active: { label: "可用", variant: "success", order: 0 },
  broken: { label: "已失效", variant: "destructive", order: 1 },
};

export const WORK_CATEGORIES = WORK_CATEGORY_VALUES;

export const WORK_STATUSES: readonly WorkStatus[] = [
  "in_progress",
  "completed",
  "paused",
];

export const WORK_STATUS_VARIANT: Record<WorkStatus, BadgeVariant> = {
  in_progress: "accent",
  completed: "success",
  paused: "warn",
};

export const TRACKED_UP_ROLES: readonly TrackedUpRole[] = [
  "archiver",
  "clipper",
];

export const TRACKED_UP_ROLE_META: Record<
  TrackedUpRole,
  { label: string; description: string; variant: BadgeVariant }
> = {
  archiver: {
    label: siteConfig.trackedUpRoles.archiver.label,
    description: "完整录播员 · 追踪全场直播回放",
    variant: "accent",
  },
  clipper: {
    label: siteConfig.trackedUpRoles.clipper.label,
    description: "固定切片员 · 追踪看剧与高光切片",
    variant: "default",
  },
};

export const WORK_ANCHOR_LEVEL_META: Record<
  WorkAnchor["level"],
  { short: string; label: string; variant: BadgeVariant }
> = {
  1: { short: "L1", label: "独立稿件直达", variant: "success" },
  2: { short: "L2", label: "分 P 精准定位", variant: "accent" },
  3: { short: "L3", label: "精确时间戳空降", variant: "success" },
  4: { short: "L4", label: "原稿开头兜底", variant: "default" },
};

export const WORK_LOOKUP_PROVIDER_LABEL: Record<WorkLookupProvider, string> = {
  bangumi: "Bangumi",
  steam: "Steam",
  tmdb: "TMDB",
};

export const WORK_ARTWORK_PROVIDER_LABEL: Record<WorkArtworkProvider, string> =
  {
    tmdb: "TMDB",
    steam: "Steam",
    anilist: "AniList",
    bangumi: "Bangumi",
  };

export function getWorkCategoryLabel(cat: string): string {
  return (
    (siteConfig.workCategories as Record<string, { label: string }>)[cat]
      ?.label ?? cat
  );
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function getBeijingParts(date: Date): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: siteConfig.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes, fallback: string) =>
    parts.find((p) => p.type === type)?.value ?? fallback;
  const rawHour = pick("hour", "00");
  return {
    year: pick("year", "2026"),
    month: pick("month", "01"),
    day: pick("day", "01"),
    hour: rawHour === "24" ? "00" : rawHour,
    minute: pick("minute", "00"),
  };
}

export function getTodayBeijingDate(): string {
  const { year, month, day } = getBeijingParts(new Date());
  return `${year}-${month}-${day}`;
}

export function getBeijingDateFromIso(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  const { year, month, day } = getBeijingParts(parsed);
  return `${year}-${month}-${day}`;
}

export function formatBeijingDateTime(iso: string | null): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: siteConfig.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed);
}

export function formatDurationLabel(durationSec: number | null): string | null {
  if (
    durationSec === null ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0
  ) {
    return null;
  }
  const totalMinutes = Math.round(durationSec / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours} 小时 ${minutes} 分钟`;
  if (hours > 0) return `${hours} 小时`;
  return `${Math.max(1, minutes)} 分钟`;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 2018 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function extractDateFromTitle(
  title: string,
  fallbackYear?: number,
  fallbackMonth?: number,
): string | null {
  // 1. 完整年月日：2025年3月1日 / 2025.03.01 / 2025-03-01 / 2025/3/1
  const fullSep = title.match(
    /(20\d{2})\s*[年./\-_]\s*(0?[1-9]|1[0-2])\s*[月./\-_]\s*(0?[1-9]|[12]\d|3[01])(?:\s*[日号])?/,
  );
  if (fullSep) {
    const y = Number(fullSep[1]);
    const m = Number(fullSep[2]);
    const d = Number(fullSep[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 2. 8 位紧凑日期：20250301
  const fullCompact = title.match(
    /(?<!\d)(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/,
  );
  if (fullCompact) {
    const y = Number(fullCompact[1]);
    const m = Number(fullCompact[2]);
    const d = Number(fullCompact[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 3. 两位年份分隔：25年3月1日 / 25.03.01 / 25-3-1
  const shortSep = title.match(
    /(?<!\d)(2[0-9])\s*[年./\-]\s*(0?[1-9]|1[0-2])\s*[月./\-]\s*(0?[1-9]|[12]\d|3[01])(?:\s*[日号])?(?!\d)/,
  );
  if (shortSep) {
    const y = 2000 + Number(shortSep[1]);
    const m = Number(shortSep[2]);
    const d = Number(shortSep[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 4. 6 位紧凑日期：250301
  const shortCompact = title.match(
    /(?<!\d)(2[0-9])(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/,
  );
  if (shortCompact) {
    const y = 2000 + Number(shortCompact[1]);
    const m = Number(shortCompact[2]);
    const d = Number(shortCompact[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 5. 无年份月日：3月1日 / 03月01日（借助投稿年份补全，跨年自动回拨）
  const monthDay = title.match(
    /(?<!\d)(0?[1-9]|1[0-2])\s*月\s*(0?[1-9]|[12]\d|3[01])\s*[日号]?/,
  );
  if (monthDay && fallbackYear) {
    const m = Number(monthDay[1]);
    const d = Number(monthDay[2]);
    const y =
      fallbackMonth && m > fallbackMonth + 1 ? fallbackYear - 1 : fallbackYear;
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  return null;
}

function extractStartTimeFromTitle(title: string): string | null {
  // 1. HH:MM 或 HH：MM（避开 MM:SS 常见切片时长语境，限制小时 0-23 且前面非数字）
  const colonMatch = title.match(
    /(?:^|[^\d:])([01]?\d|2[0-3])\s*[:：]\s*([0-5]\d)(?:场|开播)?(?!\s*[:：]\d)/,
  );
  if (colonMatch) {
    const hour = Number(colonMatch[1]);
    const min = Number(colonMatch[2]);
    if (hour >= 0 && hour <= 23 && min >= 0 && min <= 59) {
      return `${pad2(hour)}:${pad2(min)}`;
    }
  }

  // 2. X点场 / X点半 / X点30分 / 晚上8点 / 下午3点
  const chineseMatch = title.match(
    /(下午|傍晚|晚上|晚间|夜里|凌晨)?\s*([01]?\d|2[0-3])\s*[点时](?:(半)|([0-5]?\d)\s*分?)?\s*(?:场|开播)?/,
  );
  if (chineseMatch) {
    const period = chineseMatch[1] ?? "";
    let hour = Number(chineseMatch[2]);
    const isHalf = Boolean(chineseMatch[3]);
    const min = isHalf ? 30 : chineseMatch[4] ? Number(chineseMatch[4]) : 0;

    if (
      (period === "下午" ||
        period === "傍晚" ||
        period === "晚上" ||
        period === "晚间" ||
        period === "夜里") &&
      hour >= 1 &&
      hour <= 11
    ) {
      hour += 12;
    }

    if (hour >= 0 && hour <= 23 && min >= 0 && min <= 59) {
      return `${pad2(hour)}:${pad2(min)}`;
    }
  }

  return null;
}

export interface InferredStreamMeta {
  streamDate: string | null;
  startTime: string | null;
  totalDurationSec: number;
  durationMin: number | null;
  dateSource: "title" | "pubDate" | null;
  timeSource: "title" | "pubDate" | null;
}

export function inferStreamFromBilibili(
  item: BilibiliVideoLookupResult,
): InferredStreamMeta {
  const totalDurationSec = item.pages.reduce(
    (sum, page) =>
      sum +
      (Number.isFinite(page.durationSec) && page.durationSec > 0
        ? Math.round(page.durationSec)
        : 0),
    0,
  );
  const durationMin =
    totalDurationSec > 0 ? Math.max(1, Math.round(totalDurationSec / 60)) : null;

  let pubFallbackDate: string | null = null;
  let pubFallbackTime: string | null = null;
  let pubYear: number | undefined;
  let pubMonth: number | undefined;

  if (item.pubDate) {
    const pubMs = Date.parse(item.pubDate);
    if (!Number.isNaN(pubMs)) {
      const pubParts = getBeijingParts(new Date(pubMs));
      pubYear = Number(pubParts.year);
      pubMonth = Number(pubParts.month);
      const estimatedStartMs =
        totalDurationSec > 0 ? pubMs - totalDurationSec * 1000 : pubMs;
      const startParts = getBeijingParts(new Date(estimatedStartMs));
      pubFallbackDate = `${startParts.year}-${startParts.month}-${startParts.day}`;
      pubFallbackTime = `${startParts.hour}:${startParts.minute}`;
    }
  }

  const titleDate = extractDateFromTitle(item.title, pubYear, pubMonth);
  const titleTime = extractStartTimeFromTitle(item.title);

  return {
    streamDate: titleDate ?? pubFallbackDate,
    startTime: titleTime ?? pubFallbackTime,
    totalDurationSec,
    durationMin,
    dateSource: titleDate ? "title" : pubFallbackDate ? "pubDate" : null,
    timeSource: titleTime ? "title" : pubFallbackTime ? "pubDate" : null,
  };
}

export function parseAliasesInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(/[\n,，、;；]+/)) {
    const cleaned = part.trim();
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}

export function parseTimecodeToSeconds(input: string): number | null {
  const value = input.trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) {
    const sec = Number(value);
    return Number.isSafeInteger(sec) && sec >= 0 ? sec : null;
  }
  const parts = value.split(/[:：]/);
  if (parts.length !== 2 && parts.length !== 3) return null;
  if (parts.some((p) => !/^\d+$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isSafeInteger(n))) return null;
  if (nums[nums.length - 1] >= 60) return null;
  if (nums.length === 3 && nums[1] >= 60) return null;
  return nums.length === 3
    ? nums[0] * 3600 + nums[1] * 60 + nums[2]
    : nums[0] * 60 + nums[1];
}

export function computeEpisodePercent(
  currentEpisode: number | null,
  totalEpisodes: number | null,
): number | null {
  if (
    currentEpisode === null ||
    totalEpisodes === null ||
    totalEpisodes <= 0
  ) {
    return null;
  }
  return Math.max(
    0,
    Math.min(100, Math.round((currentEpisode / totalEpisodes) * 100)),
  );
}

export function formatStreamWorkBadge(
  episodeEnd: number | null,
  progressNote: string | null,
): string | null {
  if (episodeEnd !== null && progressNote) {
    return `第 ${episodeEnd} 集 · ${progressNote}`;
  }
  if (episodeEnd !== null) {
    return `看到第 ${episodeEnd} 集`;
  }
  if (progressNote) {
    return progressNote;
  }
  return null;
}

export function formatWorkAnchorSummary(anchor?: WorkAnchor | null): string {
  if (!anchor) return "L4 · 原稿开头（未设定落点）";
  if (anchor.level === 1) return "L1 · 独立稿件直达";
  if (anchor.level === 2) {
    return anchor.page ? `L2 · P${anchor.page} 直达` : "L2 · 分 P 定位";
  }
  if (anchor.level === 3) {
    const p = anchor.page ? `P${anchor.page} ` : "";
    const t =
      anchor.startSec !== undefined ? formatSeconds(anchor.startSec) : "00:00";
    return `L3 · 空降 ${p}${t}`;
  }
  return "L4 · 原稿开头兜底";
}

export function buildWorkAnchorUrl(
  bvid: string,
  anchor?: WorkAnchor | null,
): string {
  try {
    if (!anchor || anchor.level === 1 || anchor.level === 4) {
      return buildBilibiliUrl(bvid);
    }
    if (anchor.level === 2) {
      return buildBilibiliUrl(bvid, { pageNum: anchor.page });
    }
    return buildBilibiliUrl(bvid, {
      pageNum: anchor.page,
      startSec: anchor.startSec,
    });
  } catch {
    return `https://www.bilibili.com/video/${encodeURIComponent(bvid)}`;
  }
}

export function extractErrorMessage(err: unknown): string {
  if (err instanceof AdminApiError) {
    if (err.details && typeof err.details === "string") {
      return `${err.message}：${err.details}`;
    }
    return err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return "发生未知错误，请稍后重试";
}
