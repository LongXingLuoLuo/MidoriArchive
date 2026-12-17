import { and, asc, count, eq, exists, gte, inArray, like, lt, min, ne, notExists, or } from "drizzle-orm";
import type {
  PublicRecapResponse, RecapContentMixItem, RecapDailyActivityItem, RecapEntryConfig, RecapFeaturedTagLegendItem, RecapMonthlySegment, RecapMonthlyWorkEntry,
  RecapClockRecord, RecapOverview, RecapRecordItem, RecapRecordsConfig, RecapShortestRestRecord, RecapStreamRef,
  RecapWorkItem, WorkCategory, WorkStatus,
} from "../../shared/types";
import type { DbClient } from "../db";
import { blocklist, clips, streams, streamWorks, trackedUps, works } from "../db/schema";
import { getRecapRecordsConfigResponse, getSiteProfileConfig } from "./systemSettings";

const DAY = 86400;
const EXCLUDED_DAILY_TAGS = new Set(["一起看"]);
const shanghaiDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});
const publicStatus = inArray(streams.status, ["published", "archived"]);
const categoryLabels: Record<WorkCategory, string> = {
  game: "游戏", series: "剧集", anime: "番剧", movie: "电影", video_series: "系列视频", other: "其他作品",
};

export function isRecapWindowActive(config: RecapEntryConfig, now = new Date()): boolean {
  if (config.visibilityMode !== "window") return config.visibilityMode === "always";
  const today = shanghaiDate.format(now).slice(-5);
  const { windowStart, windowEnd } = config;
  return windowStart <= windowEnd
    ? today >= windowStart && today <= windowEnd
    : today >= windowStart || today <= windowEnd;
}

export function resolveDefaultRecapYear(availableYears: number[], now = new Date()): number {
  const [year, month] = shanghaiDate.format(now).split("-").map(Number);
  const preferred = month === 12 ? year : year - 1;
  return availableYears.includes(preferred) ? preferred : availableYears[0] ?? year;
}

export function listRecapYears(db: DbClient): number[] {
  const rows = db.selectDistinct({ date: streams.streamDate }).from(streams).where(publicStatus).all();
  const years = rows.flatMap(({ date }) => /^\d{4}-/.test(date) ? [Number(date.slice(0, 4))] : []);
  return [...new Set(years)].sort((a, b) => b - a);
}

type Stream = typeof streams.$inferSelect;
type Interval = { start: number; end: number; stream: RecapStreamRef };
type Session = {
  sessionStartSec: number;
  sessionEndSec: number;
  firstStream: RecapStreamRef;
  lastStream: RecapStreamRef;
};
type MonthWork = { durationSec: number; streams: Set<string>; weight: number };

function yearStart(year: number) {
  return String(year).padStart(4, "0") + "-01-01";
}
function dateSecond(date: string) {
  return Date.parse(date + "T00:00:00Z") / 1000;
}
function dateLabel(second: number) {
  return new Date(second * 1000).toISOString().slice(0, 10);
}
function startSecond(time: string | null) {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)) return null;
  const [hour, minute, second = 0] = time.split(":").map(Number);
  return hour * 3600 + minute * 60 + second;
}
function clockLabel(second: number) {
  return new Date(second * 1000).toISOString().slice(11, 16);
}
function streamRef(row: Stream): RecapStreamRef {
  return { id: row.id, streamDate: row.streamDate, startTime: row.startTime ?? "", durationSec: row.durationSec ?? 0, title: row.title };
}
function tags(json: string): string[] {
  try {
    const value: unknown = JSON.parse(json);
    if (Array.isArray(value)) return [...new Set(value.flatMap(tag =>
      typeof tag === "string" && tag.trim() ? [tag.trim()] : []))];
  } catch { /* Older rows may contain malformed JSON. */ }
  return [];
}
function pct(value: number, total: number) {
  return total ? Math.round(value / total * 1000) / 10 : 0;
}
function longest(rows: Stream[]) {
  let winner: Stream | undefined;
  for (const row of rows) {
    if (row.durationSec !== null && (!winner || row.durationSec > winner.durationSec!)) winner = row;
  }
  return winner ? streamRef(winner) : null;
}

function streamIntervals(rows: Stream[]): Interval[] {
  // Stored dates and clocks are Shanghai local time. Treat them as wall-clock seconds.
  return rows.flatMap(row => {
    const time = startSecond(row.startTime);
    const start = dateSecond(row.streamDate) + (time ?? 0);
    return time !== null && Number.isFinite(start) && (row.durationSec ?? 0) > 0
      ? [{ start, end: start + row.durationSec!, stream: streamRef(row) }]
      : [];
  });
}

function sessionRecords(rows: Stream[], { dayCutoffHour, mergeGapMin }: RecapRecordsConfig) {
  const cutoffSec = dayCutoffHour * 3600;
  const mergeGapSec = mergeGapMin * 60;
  const sessions: Session[] = [];
  for (const { start, end, stream } of streamIntervals(rows).sort((a, b) => a.start - b.start)) {
    const previous = sessions.at(-1);
    if (!previous || start - previous.sessionEndSec > mergeGapSec) {
      sessions.push({ sessionStartSec: start, sessionEndSec: end, firstStream: stream, lastStream: stream });
    } else if (end > previous.sessionEndSec) {
      previous.sessionEndSec = end;
      previous.lastStream = stream;
    }
  }

  let latestEnd: RecapClockRecord | null = null;
  let latestStart: RecapClockRecord | null = null;
  let shortestRest: RecapShortestRestRecord | null = null;
  let previous: Session | undefined;
  for (const session of sessions) {
    const { sessionStartSec, sessionEndSec, firstStream, lastStream } = session;
    const startDay0 = Math.floor(sessionStartSec / DAY) * DAY;
    const startClockSec = sessionStartSec - startDay0;
    const logicalDay0 = startClockSec < cutoffSec ? startDay0 - DAY : startDay0;
    const effectiveEndSec = sessionEndSec - logicalDay0;
    const effectiveStartSec = sessionStartSec - logicalDay0;
    if (!latestEnd || effectiveEndSec > latestEnd.effectiveSec) {
      latestEnd = {
        clock: clockLabel(sessionEndSec), effectiveSec: effectiveEndSec, isNextDay: effectiveEndSec >= DAY, stream: lastStream,
      };
    }
    if (!latestStart || effectiveStartSec > latestStart.effectiveSec) {
      latestStart = {
        clock: clockLabel(sessionStartSec), effectiveSec: effectiveStartSec, isNextDay: effectiveStartSec >= DAY, stream: firstStream,
      };
    }
    if (previous) {
      const gapSec = sessionStartSec - previous.sessionEndSec;
      if (!shortestRest || gapSec < shortestRest.gapSec) {
        shortestRest = {
          gapSec, previousEndClock: clockLabel(previous.sessionEndSec), nextStartClock: clockLabel(sessionStartSec),
          previousStream: previous.lastStream, nextStream: firstStream,
        };
      }
    }
    previous = session;
  }
  return { latestEnd, latestStart, shortestRest };
}

function timeRecords(rows: Stream[], firstDay: number, nextYear: number) {
  const intervals = streamIntervals(rows);
  const dailyStarts = Array.from({ length: (nextYear - firstDay) / DAY }, (_, i) => firstDay + i * DAY);
  // The opening date owns the window. Include the year's first and last possible starts.
  const slidingStarts = new Set([firstDay, nextYear - 1]);
  const events = new Map<number, number>();
  for (const { start, end } of intervals) {
    events.set(start, (events.get(start) ?? 0) + 1);
    events.set(end, (events.get(end) ?? 0) - 1);
    for (const candidate of [start, end - DAY]) {
      if (candidate >= firstDay && candidate < nextYear) slidingStarts.add(candidate);
    }
  }
  // Integrate the union of active stream intervals at each candidate boundary.
  const starts = [...dailyStarts, ...slidingStarts];
  const boundaries = [...new Set([...events.keys(), ...starts, ...starts.map(start => start + DAY)])].sort((a, b) => a - b);
  const elapsed = new Map<number, number>();
  let active = 0;
  let sum = 0;
  let previous = boundaries[0];
  for (const boundary of boundaries) {
    if (active > 0) sum += boundary - previous;
    elapsed.set(boundary, sum);
    active += events.get(boundary) ?? 0;
    previous = boundary;
  }

  function bestWindow(candidates: Iterable<number>, label: (start: number) => string): RecapRecordItem | null {
    let durationSec = 0;
    let winner = 0;
    for (const start of candidates) {
      const duration = elapsed.get(start + DAY)! - elapsed.get(start)!;
      if (duration > durationSec || (duration === durationSec && start < winner)) {
        durationSec = duration;
        winner = start;
      }
    }
    return durationSec > 0 ? {
      durationSec, label: label(winner),
      streams: intervals.filter(({ start, end }) => start < winner + DAY && end > winner).map(({ stream }) => stream),
    } : null;
  }

  return {
    longestCalendarDay: bestWindow(dailyStarts, dateLabel),
    longestSliding24h: bestWindow(slidingStarts, start =>
      dateLabel(start) + " " + clockLabel(start) + " – " + dateLabel(start + DAY).slice(5) + " " + clockLabel(start + DAY)),
  };
}

function streak(dates: string[]): RecapOverview["records"]["longestStreak"] {
  let best = null;
  let startDate = "";
  let previous = -Infinity;
  let days = 0;
  for (const date of dates) {
    const day = dateSecond(date);
    if (day - previous !== DAY) {
      startDate = date;
      days = 0;
    }
    days++;
    if (!best || days > best.days) best = { days, startDate, endDate: date };
    previous = day;
  }
  return best;
}

const other = {
  workId: "__other__", title: "其他作品与日常", slug: null, category: null,
  coverUrl: null, posterUrl: null, colorSlot: -1,
};

function content(
  rows: Stream[],
  linked: Map<string, Array<typeof works.$inferSelect>>,
  year: number,
  firstDates: Map<string, string | null>,
  clipCounts: Map<string | null, number>,
) {
  const months = Array.from({ length: 12 }, () => ({
    rows: [] as Stream[], works: new Map<string, MonthWork>(), tags: new Map<string, number>(), duration: 0,
    dailyTags: new Map<string, MonthWork>(),
  }));
  const workStats = new Map<string, RecapWorkItem>();
  const dailyTagStats = new Map<string, Omit<RecapFeaturedTagLegendItem, "colorSlot">>();
  const mix = new Map<string, RecapContentMixItem>();

  function countMix(kind: RecapContentMixItem["kind"], value: string, label: string, monthIndex: number) {
    const key = kind + ":" + value;
    const item = mix.get(key) ?? { key, kind, label, streamCount: 0, sharePct: 0, monthlyCounts: Array<number>(12).fill(0) };
    item.streamCount++;
    if (monthIndex >= 0 && monthIndex < 12) item.monthlyCounts![monthIndex]++;
    mix.set(key, item);
  }

  for (const row of rows) {
    const monthIndex = Number(row.streamDate.slice(5, 7)) - 1;
    const month = months[monthIndex];
    const related = linked.get(row.id) ?? [];
    const duration = row.durationSec ?? 0;
    const share = duration / (related.length || 1);
    const weight = 1 / (related.length || 1);
    month.rows.push(row);
    month.duration += duration;
    for (const category of new Set(related.map(work => work.category as WorkCategory))) {
      countMix("category", category, categoryLabels[category] ?? category, monthIndex);
    }
    const quickTags = tags(row.quickTagsJson);
    for (const tag of quickTags) {
      countMix("tag", tag, tag, monthIndex);
      month.tags.set(tag, (month.tags.get(tag) ?? 0) + 1);
    }

    if (!related.length) {
      const dailyTags = quickTags.filter(tag => !EXCLUDED_DAILY_TAGS.has(tag));
      if (dailyTags.length) {
        const tagShare = duration / dailyTags.length;
        for (const label of dailyTags) {
          const tagId = "tag:" + label;
          const item = dailyTagStats.get(tagId) ?? { tagId, label, streamCount: 0, estimatedDurationSec: 0 };
          item.streamCount++;
          item.estimatedDurationSec += tagShare;
          dailyTagStats.set(tagId, item);
          const part = month.dailyTags.get(tagId) ?? { durationSec: 0, streams: new Set<string>(), weight: 0 };
          part.durationSec += tagShare;
          part.weight += 1 / dailyTags.length;
          part.streams.add(row.id);
          month.dailyTags.set(tagId, part);
        }
        continue;
      }
    }

    for (const id of related.length ? related.map(work => work.id) : [other.workId]) {
      const part = month.works.get(id) ?? { durationSec: 0, streams: new Set<string>(), weight: 0 };
      part.durationSec += share;
      part.weight += weight;
      part.streams.add(row.id);
      month.works.set(id, part);
    }
    for (const work of related) {
      const { id, slug, title, category, status, coverUrl, posterUrl, currentEpisode, totalEpisodes, progressSummary } = work;
      const allTimeFirstStreamDate = firstDates.get(id) ?? null;
      const item: RecapWorkItem = workStats.get(id) ?? {
        id, slug, title, category: category as WorkCategory, status: status as WorkStatus,
        coverUrl, posterUrl, currentEpisode: currentEpisode ?? 0, totalEpisodes, progressSummary,
        streamCount: 0, estimatedDurationSec: 0, monthlyCounts: Array<number>(12).fill(0), colorSlot: null,
        yearSharePct: 0, monthlyDurationSec: Array<number>(12).fill(0),
        firstStreamDate: row.streamDate, lastStreamDate: null, allTimeFirstStreamDate,
        isNewInYear: allTimeFirstStreamDate?.startsWith(`${year}-`) ?? false,
        clipCount: clipCounts.get(id) ?? 0, streams: [],
      };
      item.streamCount++;
      item.estimatedDurationSec += share;
      item.monthlyCounts[monthIndex]++;
      item.monthlyDurationSec[monthIndex] += share;
      item.lastStreamDate = row.streamDate;
      // Rows are already ordered by date, start time, and ID. The link primary key is (streamId, workId).
      item.streams.push(streamRef(row));
      workStats.set(id, item);
    }
  }

  const items = [...workStats.values()];
  for (const item of items) {
    item.yearSharePct = pct(item.streamCount, rows.length);
    item.monthlyDurationSec = item.monthlyDurationSec.map(Math.round);
  }
  const featuredWorksLegend = [...items].sort((a, b) =>
    b.streamCount - a.streamCount ||
    b.estimatedDurationSec - a.estimatedDurationSec ||
    a.id.localeCompare(b.id),
  ).slice(0, 10).map((item, colorSlot) => {
    item.colorSlot = colorSlot;
    const { id, slug, title, category, coverUrl, streamCount, estimatedDurationSec } = item;
    return { workId: id, slug, title, category, coverUrl, colorSlot, streamCount, estimatedDurationSec };
  });

  const featuredTagsLegend = [...dailyTagStats.values()].sort((a, b) =>
    b.streamCount - a.streamCount ||
    b.estimatedDurationSec - a.estimatedDurationSec ||
    a.label.localeCompare(b.label),
  ).slice(0, 4).map((item, colorSlot) => ({ ...item, colorSlot }));
  const featuredTags = new Map(featuredTagsLegend.map(item => [item.tagId, item]));

  const monthly = months.map((month, index) => {
    const candidates: { segment: RecapMonthlySegment; part: MonthWork }[] = [];
    const remainder: MonthWork = { durationSec: 0, streams: new Set(), weight: 0 };
    const shares = (durationSec: number, streamCount: number, weight: number) => ({
      durationSec, streamCount, yearSharePct: pct(weight, rows.length), monthSharePct: pct(weight, month.rows.length),
    });
    function addToRemainder(part: MonthWork) {
      remainder.durationSec += part.durationSec;
      remainder.weight += part.weight;
      for (const stream of part.streams) remainder.streams.add(stream);
    }
    for (const [id, part] of month.works) {
      const item = workStats.get(id);
      if (item && item.colorSlot !== null) {
        const { slug, title, category, coverUrl, posterUrl, colorSlot } = item;
        candidates.push({ part, segment: {
          kind: "work", workId: id, slug, title, category, coverUrl, posterUrl, colorSlot,
          ...shares(part.durationSec, part.streams.size, part.weight),
        } });
      } else {
        addToRemainder(part);
      }
    }
    for (const [tagId, part] of month.dailyTags) {
      const item = featuredTags.get(tagId);
      if (item) {
        candidates.push({ part, segment: {
          kind: "tag", workId: tagId, slug: null, title: item.label, category: null,
          coverUrl: null, posterUrl: null, colorSlot: item.colorSlot,
          ...shares(part.durationSec, part.streams.size, part.weight),
        } });
      } else {
        addToRemainder(part);
      }
    }
    candidates.sort(({ segment: a, part: left }, { segment: b, part: right }) =>
      right.weight - left.weight || b.streamCount - a.streamCount || b.durationSec - a.durationSec ||
      (a.kind === b.kind ? a.workId.localeCompare(b.workId) : a.kind === "work" ? -1 : 1));
    const selected = candidates.slice(0, 6);
    for (const { part } of candidates.slice(6)) addToRemainder(part);
    if (remainder.streams.size) {
      selected.unshift({ part: remainder, segment: {
        ...other, kind: "other", ...shares(remainder.durationSec, remainder.streams.size, remainder.weight),
      } });
    }
    // Equal splits can leave a floating-point residue after grouping and summing.
    const last = selected.at(-1);
    if (last) {
      const subtotal = selected.slice(0, -1).reduce((total, { part }) => total + part.weight, 0);
      if (subtotal + last.part.weight !== month.rows.length) {
        const { segment } = last;
        Object.assign(segment, shares(segment.durationSec, segment.streamCount, month.rows.length - subtotal));
      }
    }
    const segments = selected.map(({ segment }) => segment);
    const topTags = [...month.tags].sort(([a, left], [b, right]) => right - left || a.localeCompare(b))
      .slice(0, 3).map(([tag]) => tag);
    const monthlyWorks: RecapMonthlyWorkEntry[] = [];
    for (const [workId, part] of month.works) {
      const item = workStats.get(workId);
      if (!item) continue;
      const { slug, title, category, coverUrl, posterUrl, colorSlot, isNewInYear, firstStreamDate } = item;
      monthlyWorks.push({
        workId, slug, title, category, coverUrl, posterUrl, colorSlot, isNewInYear,
        durationSec: part.durationSec, streamCount: part.streams.size,
        monthSharePct: pct(part.weight, month.rows.length),
        isFirstMonthInYear: Number(firstStreamDate?.slice(5, 7)) === index + 1,
      });
    }
    monthlyWorks.sort((a, b) =>
      b.streamCount - a.streamCount ||
      month.works.get(b.workId)!.weight - month.works.get(a.workId)!.weight ||
      b.durationSec - a.durationSec || a.title.localeCompare(b.title));
    return {
      month: index + 1, streamCount: month.rows.length, totalDurationSec: month.duration,
      yearSharePct: pct(month.rows.length, rows.length), segments, works: monthlyWorks, topTags, highlightStream: longest(month.rows),
    };
  });

  items.sort((a, b) => b.estimatedDurationSec - a.estimatedDurationSec || b.streamCount - a.streamCount || a.id.localeCompare(b.id));
  const contentMix = [...mix.values()].map(item => ({ ...item, sharePct: pct(item.streamCount, rows.length) }))
    .sort((a, b) => b.streamCount - a.streamCount || a.key.localeCompare(b.key));
  return {
    contentMix, featuredWorksLegend, featuredTagsLegend, monthly,
    topGames: items.filter(item => item.category === "game")
      .sort((a, b) => b.streamCount - a.streamCount || b.estimatedDurationSec - a.estimatedDurationSec || a.id.localeCompare(b.id)),
    watchWorks: items.filter(item => item.category !== "game"),
  };
}

export function getPublicRecap(db: DbClient, year: number, availableYears: number[], now = new Date()): PublicRecapResponse {
  const start = yearStart(year);
  const end = yearStart(year + 1);
  const firstDay = dateSecond(start);
  const nextYear = dateSecond(end);
  const inYear = and(publicStatus, gte(streams.streamDate, start), lt(streams.streamDate, end));
  const extended = db.select().from(streams).where(and(
    publicStatus, gte(streams.streamDate, dateLabel(firstDay - DAY)), lt(streams.streamDate, dateLabel(nextYear + DAY)),
  )).orderBy(asc(streams.streamDate), asc(streams.startTime), asc(streams.id)).all();
  const rows = extended.filter(row => row.streamDate >= start && row.streamDate < end);
  const previous = db.select({ durationSec: streams.durationSec }).from(streams)
    .where(and(publicStatus, gte(streams.streamDate, yearStart(year - 1)), lt(streams.streamDate, start))).all();
  const activityByDate = new Map<string, RecapDailyActivityItem>();
  let totalDurationSec = 0;
  // Rows are already ordered by opening date, so the map preserves ascending dates.
  for (const row of rows) {
    const date = row.streamDate;
    const durationSec = row.durationSec ?? 0;
    let day = activityByDate.get(date);
    if (!day) {
      day = { date, streamCount: 0, durationSec: 0 };
      activityByDate.set(date, day);
    }
    day.streamCount++;
    day.durationSec += durationSec;
    totalDurationSec += durationSec;
  }
  const previousDuration = previous.reduce((total, row) => total + (row.durationSec ?? 0), 0);
  const linked = new Map<string, Array<typeof works.$inferSelect>>();
  for (const { streamId, work } of db.select({ streamId: streamWorks.streamId, work: works }).from(streamWorks)
    .innerJoin(streams, eq(streamWorks.streamId, streams.id)).innerJoin(works, eq(streamWorks.workId, works.id))
    .where(inYear).orderBy(asc(works.id)).all()) {
    const list = linked.get(streamId) ?? [];
    list.push(work);
    linked.set(streamId, list);
  }
  const dates = [...activityByDate.keys()];
  const longestStream = longest(rows);
  const yearWorkIds = db.select({ workId: streamWorks.workId }).from(streamWorks)
    .innerJoin(streams, eq(streamWorks.streamId, streams.id)).where(inYear);
  const firstDates = new Map(db.select({ workId: streamWorks.workId, date: min(streams.streamDate) })
    .from(streamWorks).innerJoin(streams, eq(streamWorks.streamId, streams.id))
    .where(and(publicStatus, inArray(streamWorks.workId, yearWorkIds)))
    .groupBy(streamWorks.workId).all().map(({ workId, date }) => [workId, date]));
  const linkedClipStream = db.select({ id: streams.id }).from(streamWorks)
    .innerJoin(streams, eq(streamWorks.streamId, streams.id))
    .where(and(inYear, eq(streamWorks.workId, clips.workId), eq(streamWorks.streamId, clips.streamId)));
  const blockedClip = db.select({ targetValue: blocklist.targetValue }).from(blocklist).where(or(
    and(eq(blocklist.targetType, "bvid"), eq(blocklist.targetValue, clips.bvid)),
    and(eq(blocklist.targetType, "uid"), ne(clips.uploaderUid, ""), eq(blocklist.targetValue, clips.uploaderUid)),
  ));
  const clipCounts = new Map(db.select({ workId: clips.workId, total: count() }).from(clips).where(and(
    inArray(clips.workId, yearWorkIds),
    eq(clips.availability, "active"),
    or(exists(linkedClipStream), like(clips.pubDate, `${year}-%`)),
    notExists(blockedClip),
  )).groupBy(clips.workId).all().map(({ workId, total }) => [workId, total]));
  const breakdown = content(rows, linked, year, firstDates, clipCounts);
  const { streamerUid } = getSiteProfileConfig(db).config;
  const streamer = db.select({ avatarUrl: trackedUps.avatarUrl }).from(trackedUps)
    .where(eq(trackedUps.uid, streamerUid)).get();
  return {
    year, availableYears, generatedAt: now.toISOString(),
    streamerAvatarUrl: streamer?.avatarUrl?.trim() || null,
    dailyActivity: [...activityByDate.values()],
    overview: {
      totalStreams: rows.length, totalDurationSec, avgDurationSec: rows.length ? Math.round(totalDurationSec / rows.length) : 0,
      activeDays: dates.length, uniqueGamesCount: breakdown.topGames.length, uniqueWatchCount: breakdown.watchWorks.length,
      prevYear: previous.length ? {
        year: year - 1, totalStreams: previous.length, totalDurationSec: previousDuration,
        streamsDeltaPct: pct(rows.length - previous.length, previous.length),
        durationDeltaPct: previousDuration ? pct(totalDurationSec - previousDuration, previousDuration) : null,
      } : null,
      records: {
        longestStream: longestStream ? { durationSec: longestStream.durationSec, label: longestStream.title, streams: [longestStream] } : null,
        ...timeRecords(extended, firstDay, nextYear),
        longestStreak: streak(dates),
        ...sessionRecords(rows, getRecapRecordsConfigResponse(db).config),
      },
    },
    ...breakdown,
  };
}
