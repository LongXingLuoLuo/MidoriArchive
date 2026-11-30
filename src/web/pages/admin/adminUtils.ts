import { siteConfig } from "@/config/site.config";
import {
  SEGMENT_TYPE_VALUES,
  STREAM_CATEGORY_VALUES,
  WORK_CATEGORY_VALUES,
} from "@/shared/types";
import type {
  SegmentDto,
  SourceAvailability,
  SourceType,
  StreamStatus,
  UploaderDto,
  UploaderStatus,
  VideoSourceDto,
  WorkLookupProvider,
  WorkProgressStatus,
} from "@/shared/types";
import { AdminApiError } from "@/web/api/admin";

export const STREAM_STATUS_META: Record<
  StreamStatus,
  { label: string; badgeClass: string }
> = {
  draft: { label: "草稿", badgeClass: "ui-badge ui-badge-warn" },
  published: { label: "已发布", badgeClass: "ui-badge ui-badge-ok" },
  archived: { label: "已归档", badgeClass: "ui-badge" },
};

export const AVAILABILITY_META: Record<
  SourceAvailability,
  { label: string; badgeClass: string; order: number }
> = {
  active: { label: "可用", badgeClass: "ui-badge ui-badge-ok", order: 0 },
  reported: { label: "已报障", badgeClass: "ui-badge ui-badge-warn", order: 1 },
  broken: { label: "已失效", badgeClass: "ui-badge ui-badge-danger", order: 2 },
};

export const SOURCE_TYPE_ORDER: Record<SourceType, number> = {
  official: 0,
  archive_group: 1,
  wild_backup: 2,
  clip: 3,
};

export const STREAM_CATEGORIES = STREAM_CATEGORY_VALUES;
export const SEGMENT_TYPES = SEGMENT_TYPE_VALUES;
export const WORK_CATEGORIES = WORK_CATEGORY_VALUES;

export const SOURCE_TYPES: readonly SourceType[] = [
  "official",
  "archive_group",
  "wild_backup",
  "clip",
];

export const SOURCE_AVAILABILITIES: readonly SourceAvailability[] = [
  "active",
  "reported",
  "broken",
];

export const UPLOADER_STATUSES: readonly UploaderStatus[] = [
  "active",
  "retired",
];

export const UPLOADER_STATUS_META: Record<
  UploaderStatus,
  { label: string; badgeClass: string; order: number }
> = {
  active: { label: "活跃", badgeClass: "ui-badge ui-badge-ok", order: 0 },
  retired: { label: "停更", badgeClass: "ui-badge", order: 1 },
};

export const WORK_PROGRESS_STATUSES: readonly WorkProgressStatus[] = [
  "planned",
  "in_progress",
  "completed",
  "paused",
  "dropped",
];

export const WORK_PROGRESS_BADGE: Record<WorkProgressStatus, string> = {
  planned: "ui-badge",
  in_progress: "ui-badge ui-badge-accent",
  completed: "ui-badge ui-badge-ok",
  paused: "ui-badge ui-badge-warn",
  dropped: "ui-badge ui-badge-danger",
};

export const WORK_LOOKUP_PROVIDER_LABEL: Record<WorkLookupProvider, string> = {
  bangumi: "Bangumi",
  steam: "Steam",
  tmdb: "TMDB",
};

export function getStreamCategoryLabel(cat: string): string {
  return (
    (siteConfig.streamCategories as Record<string, { label: string }>)[cat]
      ?.label ?? cat
  );
}

export function getSegmentTypeLabel(type: string | null | undefined): string {
  if (!type) return "";
  return (
    (siteConfig.segmentTypes as Record<string, { label: string }>)[type]
      ?.label ?? type
  );
}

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

export function sortUploadersList(uploaders: UploaderDto[]): UploaderDto[] {
  return [...uploaders].sort((a, b) => {
    const statusDiff =
      UPLOADER_STATUS_META[a.status].order -
      UPLOADER_STATUS_META[b.status].order;
    if (statusDiff !== 0) return statusDiff;
    const typeDiff =
      SOURCE_TYPE_ORDER[a.defaultSourceType] -
      SOURCE_TYPE_ORDER[b.defaultSourceType];
    if (typeDiff !== 0) return typeDiff;
    const createdDiff = a.createdAt.localeCompare(b.createdAt);
    if (createdDiff !== 0) return createdDiff;
    return a.name.localeCompare(b.name, "zh-Hans-CN");
  });
}

export function sortVideoSources(sources: VideoSourceDto[]): VideoSourceDto[] {
  return [...sources].sort((a, b) => {
    const availDiff =
      AVAILABILITY_META[a.availability].order -
      AVAILABILITY_META[b.availability].order;
    if (availDiff !== 0) return availDiff;
    const typeDiff =
      SOURCE_TYPE_ORDER[a.sourceType] - SOURCE_TYPE_ORDER[b.sourceType];
    if (typeDiff !== 0) return typeDiff;
    const createdDiff = a.createdAt.localeCompare(b.createdAt);
    if (createdDiff !== 0) return createdDiff;
    return a.id.localeCompare(b.id);
  });
}

export function sortSegmentsList(segments: SegmentDto[]): SegmentDto[] {
  return [...segments].sort((a, b) => {
    if (a.pageNum !== b.pageNum) return a.pageNum - b.pageNum;
    if (a.startSec !== b.startSec) return a.startSec - b.startSec;
    const createdDiff = a.createdAt.localeCompare(b.createdAt);
    if (createdDiff !== 0) return createdDiff;
    return a.id.localeCompare(b.id);
  });
}

export function computeEpisodePercent(
  latestEpisode: number | null,
  totalEpisodes: number | null,
): number | null {
  if (
    latestEpisode === null ||
    totalEpisodes === null ||
    totalEpisodes <= 0
  ) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round((latestEpisode / totalEpisodes) * 100)));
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
