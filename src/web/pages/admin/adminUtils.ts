import { siteConfig } from "@/config/site.config";
import { buildBilibiliUrl, formatSeconds, normalizeBvid } from "@/shared/bilibili";
import {
  GAME_STATUS_VALUES,
  WATCH_STATUS_VALUES,
  WORK_CATEGORY_VALUES,
  WORK_STATUS_VALUES,
  isGameCategory,
} from "@/shared/types";
import type {
  BilibiliVideoLookupResult,
  DanmakusLiveDto,
  GameWorkStatus,
  StreamStatus,
  TrackedUpRole,
  VideoAvailability,
  WatchWorkStatus,
  WorkAnchor,
  WorkArtworkProvider,
  WorkCategory,
  WorkDomain,
  WorkLookupProvider,
  WorkStatus,
} from "@/shared/types";
import { AdminApiError } from "@/web/api/admin";
import type { BadgeProps } from "@/web/components/ui";

export { getWorkStatusLabel } from "@/config/site.config";

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

export function extractBvidsFromText(raw: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const token of raw.split(/[\s,，]+/)) {
    const bvid = normalizeBvid(token);
    if (bvid && !seen.has(bvid)) { seen.add(bvid); result.push(bvid); }
  }
  return result;
}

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

export const WORK_STATUSES: readonly WorkStatus[] = WORK_STATUS_VALUES;
export const WATCH_STATUSES: readonly WatchWorkStatus[] = WATCH_STATUS_VALUES;
export const GAME_STATUSES: readonly GameWorkStatus[] = GAME_STATUS_VALUES;

export const WORK_STATUS_VARIANT: Record<WorkStatus, BadgeVariant> = {
  in_progress: "accent",
  completed: "success",
  recurring: "accent",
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
  0: { short: "不含", label: "本段不含此作品", variant: "default" },
  1: { short: "L1", label: "独立稿件直达", variant: "success" },
  2: { short: "L2", label: "分 P 精准定位", variant: "accent" },
  3: { short: "L3", label: "精确时间戳空降", variant: "success" },
  4: { short: "L4", label: "原稿开头兜底", variant: "default" },
};

export const WORK_LOOKUP_PROVIDER_LABEL: Record<WorkLookupProvider, string> = {
  bangumi: "Bangumi",
  steam: "Steam",
  tmdb: "TMDB",
  igdb: "IGDB",
  vndb: "VNDB",
};

export const WORK_ARTWORK_PROVIDER_LABEL: Record<WorkArtworkProvider, string> =
  {
    tmdb: "TMDB",
    steam: "Steam",
    anilist: "AniList",
    bangumi: "Bangumi",
    igdb: "IGDB",
    vndb: "VNDB",
    steamgriddb: "SteamGridDB",
  };

export function getWorkCategoryLabel(cat: string): string {
  return (
    (siteConfig.workCategories as Record<string, { label: string }>)[cat]
      ?.label ?? cat
  );
}

export function filterLookupCandidatesByCategory<
  T extends { category: WorkCategory },
>(items: readonly T[], categoryFilter: WorkCategory | "all"): T[] {
  if (categoryFilter === "all") {
    return [...items];
  }
  if (categoryFilter === "commentary" || categoryFilter === "video_series") {
    return items.filter((item) => !isGameCategory(item.category));
  }
  return items.filter((item) => item.category === categoryFilter);
}

export function resolveLookupCandidateInitialCategory(input: {
  candidateCategory: WorkCategory;
  categoryFilter: WorkCategory | "all";
  lockedDomain?: WorkDomain;
}): WorkCategory {
  if (input.lockedDomain === "game") {
    return "game";
  }
  if (
    input.categoryFilter === "commentary" ||
    input.categoryFilter === "video_series"
  ) {
    return input.categoryFilter;
  }
  if (input.lockedDomain === "watch" && isGameCategory(input.candidateCategory)) {
    return "anime";
  }
  return input.candidateCategory;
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

export function formatDurationCompactFromMin(
  totalMinutes: number | null,
): string | null {
  if (
    totalMinutes === null ||
    !Number.isFinite(totalMinutes) ||
    totalMinutes <= 0
  ) {
    return null;
  }
  const rounded = Math.round(totalMinutes);
  const hours = Math.floor(rounded / 60);
  const minutes = rounded % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${Math.max(1, minutes)}m`;
}

export function formatDurationCompact(
  durationSec: number | null,
): string | null {
  if (
    durationSec === null ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0
  ) {
    return null;
  }
  return formatDurationCompactFromMin(Math.max(1, Math.round(durationSec / 60)));
}

export function formatDurationPadded(durationSec: number | null): string | null {
  if (
    durationSec === null ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0
  ) {
    return null;
  }
  const totalMinutes = Math.max(1, Math.round(durationSec / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  }
  return `${minutes}m`;
}

export function formatDurationVerbosePadded(
  durationSec: number | null,
): string | null {
  if (
    durationSec === null ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0
  ) {
    return null;
  }
  const totalMinutes = Math.max(1, Math.round(durationSec / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) {
    return `${hours} 小时 ${String(minutes).padStart(2, "0")} 分`;
  }
  if (hours > 0) {
    return `${hours} 小时`;
  }
  return `${minutes} 分钟`;
}

export function splitDurationSec(durationSec: number | null): {
  hours: string;
  minutes: string;
} {
  if (
    durationSec === null ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0
  ) {
    return { hours: "", minutes: "" };
  }
  const totalMinutes = Math.max(1, Math.round(durationSec / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return {
    hours: hours > 0 ? String(hours) : "",
    minutes: minutes > 0 || hours === 0 ? String(minutes) : "0",
  };
}

export function parseDurationFields(
  hoursInput: string,
  minutesInput: string,
): { ok: true; durationSec: number | null } | { ok: false; error: string } {
  const hTrim = hoursInput.trim();
  const mTrim = minutesInput.trim();
  if (!hTrim && !mTrim) {
    return { ok: true, durationSec: null };
  }
  if ((hTrim && !/^\d+$/.test(hTrim)) || (mTrim && !/^\d+$/.test(mTrim))) {
    return { ok: false, error: "时长仅支持填写整数" };
  }
  const hours = hTrim ? Number(hTrim) : 0;
  const minutes = mTrim ? Number(mTrim) : 0;
  if (!Number.isSafeInteger(hours) || hours < 0 || hours > 48) {
    return { ok: false, error: "小时需在 0–48 之间" };
  }
  if (!Number.isSafeInteger(minutes) || minutes < 0 || minutes > 59) {
    return { ok: false, error: "分钟需在 0–59 之间" };
  }
  const totalMinutes = hours * 60 + minutes;
  return {
    ok: true,
    durationSec: totalMinutes > 0 ? totalMinutes * 60 : 0,
  };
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

export function extractDateFromTitle(
  title: string,
  fallbackYear?: number,
  fallbackMonth?: number,
): string | null {
  // 1. 完整年月日：2026年11月29日 / 2026.11.29 / 2026-11-29 / 2026/3/1
  const fullSep = title.match(
    /(20\d{2})\s*[年./\-_]\s*(1[0-2]|0?[1-9])\s*[月./\-_]\s*(3[01]|[12]\d|0?[1-9])(?!\d)(?:\s*[日号])?/,
  );
  if (fullSep) {
    const y = Number(fullSep[1]);
    const m = Number(fullSep[2]);
    const d = Number(fullSep[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 2. 8 位紧凑日期：20261129
  const fullCompact = title.match(
    /(?<!\d)(20\d{2})(1[0-2]|0[1-9])(3[01]|[12]\d|0[1-9])(?!\d)/,
  );
  if (fullCompact) {
    const y = Number(fullCompact[1]);
    const m = Number(fullCompact[2]);
    const d = Number(fullCompact[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 3. 两位年份分隔：26年11月29日 / 26.11.29 / 26-3-1
  const shortSep = title.match(
    /(?<!\d)(2[0-9])\s*[年./\-]\s*(1[0-2]|0?[1-9])\s*[月./\-]\s*(3[01]|[12]\d|0?[1-9])(?!\d)(?:\s*[日号])?/,
  );
  if (shortSep) {
    const y = 2000 + Number(shortSep[1]);
    const m = Number(shortSep[2]);
    const d = Number(shortSep[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 4. 6 位紧凑日期：261129
  const shortCompact = title.match(
    /(?<!\d)(2[0-9])(1[0-2]|0[1-9])(3[01]|[12]\d|0[1-9])(?!\d)/,
  );
  if (shortCompact) {
    const y = 2000 + Number(shortCompact[1]);
    const m = Number(shortCompact[2]);
    const d = Number(shortCompact[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 5. 无年份月日：11月29日 / 3月1日（借助投稿年份补全，跨年自动回拨）
  const monthDay = title.match(
    /(?<!\d)(1[0-2]|0?[1-9])\s*月\s*(3[01]|[12]\d|0?[1-9])(?!\d)(?:\s*[日号])?/,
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

export function extractStartTimeFromTitle(title: string): string | null {
  // 1. HH:MM 或 HH：MM（避开 MM:SS 常见切片时长语境，限制小时 0-23 且前面非数字）
  const colonMatch = title.match(
    /(?:^|[^\d:])(2[0-3]|[01]?\d)\s*[:：]\s*([0-5]\d)(?:场|开播)?(?!\s*[:：]\d)/,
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
    /(下午|傍晚|晚上|晚间|夜里|凌晨)?\s*(?<!\d)(2[0-3]|1\d|0?\d)\s*[点时](?:(半)|([0-5]?\d)\s*分?)?\s*(?:场|开播)?/,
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

const REPLAY_PREFIX_RE =
  /^(?:[【\[「（(]\s*(?:直播回放|直播录播|完整录播|全场录播|直播录像|录播|回放|录像)\s*[】\]」）)]|(?:直播回放|直播录播|完整录播|全场录播|录播|回放)\s*[:：|\-–—·/])\s*/;

const DATE_SEGMENT_SRC =
  "(?:(?:20\\d{2}\\s*[年./\\-_]\\s*(?:1[0-2]|0?[1-9])\\s*[月./\\-_]\\s*(?:3[01]|[12]\\d|0?[1-9])(?!\\d)(?:\\s*[日号])?)|(?:20\\d{2}(?:1[0-2]|0[1-9])(?:3[01]|[12]\\d|0[1-9])(?!\\d))|(?:2[0-9]\\s*[年./\\-]\\s*(?:1[0-2]|0?[1-9])\\s*[月./\\-]\\s*(?:3[01]|[12]\\d|0?[1-9])(?!\\d)(?:\\s*[日号])?)|(?:2[0-9](?:1[0-2]|0[1-9])(?:3[01]|[12]\\d|0[1-9])(?!\\d))|(?:(?:1[0-2]|0?[1-9])\\s*月\\s*(?:3[01]|[12]\\d|0?[1-9])(?!\\d)(?:\\s*[日号])?))";

const TIME_SESSION_SRC =
  "(?:(?:下午|傍晚|晚上|晚间|夜里|凌晨)?\\s*(?:(?:2[0-3]|1\\d|0?\\d)\\s*[:：]\\s*[0-5]\\d|(?:2[0-3]|1\\d|0?\\d)\\s*[点时](?:半|[0-5]?\\d\\s*分?)?)\\s*(?:场|开播)?)";

const TRAILING_BRACKETED_DATE_RE = new RegExp(
  `[\\s\\-–—·|｜/]*[（(\\[【]\\s*${DATE_SEGMENT_SRC}(?:[\\s\\-–—·]*${TIME_SESSION_SRC})?\\s*[）)\\]】]?\\s*$`,
);

const TRAILING_BARE_DATE_RE = new RegExp(
  `(?:[\\s\\-–—·|｜/]+|(?<!\\d))${DATE_SEGMENT_SRC}(?:[\\s\\-–—·]*${TIME_SESSION_SRC})?\\s*$`,
);

const TRAILING_SESSION_ONLY_RE = new RegExp(
  `[\\s\\-–—·|｜/]*[（(\\[【]?\\s*${TIME_SESSION_SRC}\\s*[）)\\]】]?\\s*$`,
);

const LEADING_DATE_RE = new RegExp(
  `^${DATE_SEGMENT_SRC}(?:[\\s\\-–—·]*${TIME_SESSION_SRC})?[\\s\\-–—·|｜/:：]+`,
);

export function cleanReplayTitle(rawTitle: string): string {
  const original = rawTitle.trim();
  if (!original) return "";

  let cleaned = original.replace(/\s+/g, " ");

  // 1. 剥离【直播回放】【录播】等录播前缀（支持连续多层）
  while (REPLAY_PREFIX_RE.test(cleaned)) {
    const next = cleaned.replace(REPLAY_PREFIX_RE, "").trim();
    if (!next || next === cleaned) break;
    cleaned = next;
  }

  // 2. 剥离尾部（含成对括号或未闭合左括号）日期 + 几点场
  for (let i = 0; i < 3; i += 1) {
    const before = cleaned;
    cleaned = cleaned.replace(TRAILING_BRACKETED_DATE_RE, "").trim();
    cleaned = cleaned.replace(TRAILING_BARE_DATE_RE, "").trim();
    if (cleaned === before) break;
  }

  // 3. 剥离尾部残留的独立“19点场 / 19:00场”标记
  const afterTrailingSession = cleaned
    .replace(TRAILING_SESSION_ONLY_RE, "")
    .trim();
  if (afterTrailingSession && /(?:[点时]|[:：]\d{2})\s*(?:场|开播)?\s*[）)\]]?$/.test(cleaned)) {
    cleaned = afterTrailingSession;
  }

  // 4. 若开头是“2026.11.29 19点场 实际标题”，剥离前置日期
  const afterLeadingDate = cleaned.replace(LEADING_DATE_RE, "").trim();
  if (afterLeadingDate) {
    cleaned = afterLeadingDate;
  }

  // 5. 清理首尾悬空符号及未闭合尾括号
  cleaned = cleaned
    .replace(/^[\s\-–—·|｜/：:]+/, "")
    .replace(/[\s\-–—·|｜/：:（(\[【]+$/, "")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned || original;
}

function parseClockToMinutes(clock: string | null): number | null {
  if (!clock) return null;
  const match = clock.trim().match(/^(2[0-3]|[01]?\d):([0-5]\d)$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function toBeijingInstantMs(
  streamDate: string,
  startTime: string | null,
): number | null {
  const minutes = parseClockToMinutes(startTime);
  const hh = minutes !== null ? pad2(Math.floor(minutes / 60)) : "12";
  const mm = minutes !== null ? pad2(minutes % 60) : "00";
  const parsed = Date.parse(`${streamDate}T${hh}:${mm}:00+08:00`);
  return Number.isNaN(parsed) ? null : parsed;
}

export function matchBestDanmakusLive(
  lives: DanmakusLiveDto[],
  inferred: {
    streamDate: string | null;
    startTime: string | null;
    durationSec: number | null;
  },
): DanmakusLiveDto | null {
  if (lives.length === 0) return null;

  const inferredMinutes = parseClockToMinutes(inferred.startTime);
  const inferredDurationSec =
    inferred.durationSec !== null &&
    Number.isFinite(inferred.durationSec) &&
    inferred.durationSec > 0
      ? inferred.durationSec
      : null;

  const sameDayCandidates = inferred.streamDate
    ? lives.filter((live) => live.streamDate === inferred.streamDate)
    : [];

  const pool = sameDayCandidates.length > 0 ? sameDayCandidates : lives;
  const inferredInstantMs =
    inferred.streamDate && inferredMinutes !== null
      ? toBeijingInstantMs(inferred.streamDate, inferred.startTime)
      : null;

  // 若无同日候选，仅接受与推断开播时间在 12 小时窗口内的跨日候选，防止误绑
  const filteredPool =
    sameDayCandidates.length > 0
      ? pool
      : inferredInstantMs !== null
        ? pool.filter((live) => {
            const liveInstant = toBeijingInstantMs(
              live.streamDate,
              live.startTime,
            );
            return (
              liveInstant !== null &&
              Math.abs(liveInstant - inferredInstantMs) <= 12 * 3600 * 1000
            );
          })
        : [];

  if (filteredPool.length === 0) return null;

  let best: DanmakusLiveDto | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const live of filteredPool) {
    let score = 0;

    if (inferredInstantMs !== null) {
      const liveInstant = toBeijingInstantMs(live.streamDate, live.startTime);
      if (liveInstant !== null) {
        const diffMin = Math.abs(liveInstant - inferredInstantMs) / 60_000;
        score += diffMin * 4;
      }
    } else if (inferredMinutes !== null) {
      const liveMinutes = parseClockToMinutes(live.startTime);
      if (liveMinutes !== null) {
        score += Math.abs(liveMinutes - inferredMinutes) * 4;
      }
    }

    if (inferredDurationSec !== null && live.durationSec > 0) {
      const durationDiffMin =
        Math.abs(live.durationSec - inferredDurationSec) / 60;
      score += durationDiffMin;
    }

    if (
      score < bestScore ||
      (score === bestScore && best !== null && live.startMs > best.startMs)
    ) {
      best = live;
      bestScore = score;
    }
  }

  return best;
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

export function inferEpisodeEndFromRange(
  range: string | null | undefined,
): number | null {
  if (!range) return null;
  const match =
    /EP\s*(\d+)(?:\s*[-~～到至]\s*(\d+))?/i.exec(range) ??
    /第\s*(\d+)(?:\s*[-~～到至]\s*(\d+))?\s*集/.exec(range);
  if (!match) return null;
  const episode = Number(match[2] ?? match[1]);
  return Number.isSafeInteger(episode) && episode > 0 ? episode : null;
}

export function formatStreamWorkProgress(
  episodeEnd: number | null,
  progressNote: string | null,
): string | null {
  return progressNote?.trim() || (episodeEnd !== null ? `EP${episodeEnd}` : null);
}

export const formatStreamWorkBadge = formatStreamWorkProgress;

export function formatWorkAnchorSummary(anchor?: WorkAnchor | null): string {
  if (!anchor) return "L4 · 原稿开头（未设定落点）";
  if (anchor.level === 0) return "不含 · 本段未播此作品";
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
