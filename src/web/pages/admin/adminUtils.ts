import { siteConfig } from "@/config/site.config";
import { buildBilibiliUrl, formatSeconds } from "@/shared/bilibili";
import { WORK_CATEGORY_VALUES } from "@/shared/types";
import type {
  StreamStatus,
  TrackedUpRole,
  VideoAvailability,
  WorkAnchor,
  WorkArtworkProvider,
  WorkLookupProvider,
  WorkStatus,
} from "@/shared/types";
import { AdminApiError } from "@/web/api/admin";

export const STREAM_STATUS_META: Record<
  StreamStatus,
  { label: string; badgeClass: string }
> = {
  draft: { label: "待审草稿", badgeClass: "ui-badge ui-badge-warn" },
  published: { label: "已发布", badgeClass: "ui-badge ui-badge-ok" },
  archived: { label: "已归档", badgeClass: "ui-badge" },
};

export const VIDEO_AVAILABILITY_META: Record<
  VideoAvailability,
  { label: string; badgeClass: string; order: number }
> = {
  active: { label: "可用", badgeClass: "ui-badge ui-badge-ok", order: 0 },
  broken: { label: "已失效", badgeClass: "ui-badge ui-badge-danger", order: 1 },
};

export const WORK_CATEGORIES = WORK_CATEGORY_VALUES;

export const WORK_STATUSES: readonly WorkStatus[] = [
  "in_progress",
  "completed",
  "paused",
];

export const WORK_STATUS_BADGE: Record<WorkStatus, string> = {
  in_progress: "ui-badge ui-badge-accent",
  completed: "ui-badge ui-badge-ok",
  paused: "ui-badge ui-badge-warn",
};

export const TRACKED_UP_ROLES: readonly TrackedUpRole[] = [
  "archiver",
  "clipper",
];

export const TRACKED_UP_ROLE_META: Record<
  TrackedUpRole,
  { label: string; description: string; badgeClass: string }
> = {
  archiver: {
    label: siteConfig.trackedUpRoles.archiver.label,
    description: "完整录播员 · 追踪全场直播回放",
    badgeClass: "ui-badge ui-badge-accent",
  },
  clipper: {
    label: siteConfig.trackedUpRoles.clipper.label,
    description: "固定切片员 · 追踪看剧与高光切片",
    badgeClass: "ui-badge",
  },
};

export const WORK_ANCHOR_LEVEL_META: Record<
  WorkAnchor["level"],
  { short: string; label: string; badgeClass: string }
> = {
  1: {
    short: "L1",
    label: "独立稿件直达",
    badgeClass: "ui-badge ui-badge-ok",
  },
  2: {
    short: "L2",
    label: "分 P 精准定位",
    badgeClass: "ui-badge ui-badge-accent",
  },
  3: {
    short: "L3",
    label: "精确时间戳空降",
    badgeClass: "ui-badge ui-badge-ok",
  },
  4: {
    short: "L4",
    label: "原稿开头兜底",
    badgeClass: "ui-badge",
  },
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

export function getTodayBeijingDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: siteConfig.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function getBeijingDateFromIso(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: siteConfig.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(parsed);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  return year && month && day ? `${year}-${month}-${day}` : null;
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
  if (durationSec === null || !Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }
  const totalMinutes = Math.round(durationSec / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours} 小时 ${minutes} 分钟`;
  if (hours > 0) return `${hours} 小时`;
  return `${Math.max(1, minutes)} 分钟`;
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
