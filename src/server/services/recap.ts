import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import type {
  PublicRecapResponse, RecapContentMixItem, RecapEntryConfig, RecapMonthlySegment,
  RecapOverview, RecapRecordItem, RecapScheduleStats, RecapStreamRef, RecapWorkItem, WorkCategory, WorkStatus,
} from "../../shared/types";
import type { DbClient } from "../db";
import { streams, streamWorks, works } from "../db/schema";

const DAY = 86400;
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
type MonthWork = { durationSec: number; streams: Set<string> };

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

function timeRecords(rows: Stream[], firstDay: number, nextYear: number) {
  // Stored dates and clocks are Shanghai local time. Treat them as wall-clock seconds.
  const intervals: Interval[] = rows.flatMap(row => {
    const time = startSecond(row.startTime);
    const start = dateSecond(row.streamDate) + (time ?? 0);
    return time !== null && Number.isFinite(start) && (row.durationSec ?? 0) > 0
      ? [{ start, end: start + row.durationSec!, stream: streamRef(row) }]
      : [];
  });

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

function schedule(rows: Stream[]): RecapScheduleStats {
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  const byWeekday = [..."一二三四五六日"].map((day, index) => ({
    weekday: index + 1, label: "周" + day, count: 0, totalDurationSec: 0,
  }));
  let latestEndStream: RecapScheduleStats["latestEndStream"] = null;
  let latestEnd = -1;
  for (const row of rows) {
    const weekday = (new Date(dateSecond(row.streamDate) * 1000).getUTCDay() + 6) % 7;
    if (byWeekday[weekday]) {
      byWeekday[weekday].count++;
      byWeekday[weekday].totalDurationSec += row.durationSec ?? 0;
    }
    const time = startSecond(row.startTime);
    if (time === null) continue;
    byHour[Math.floor(time / 3600)].count++;
    if (row.durationSec === null || time + row.durationSec <= latestEnd) continue;
    latestEnd = time + row.durationSec;
    const days = Math.floor(latestEnd / DAY);
    const prefix = days === 0 ? "" : days === 1 ? "次日 " : "+" + days + " 天 ";
    latestEndStream = { ...streamRef(row), endTimeLabel: prefix + clockLabel(latestEnd % DAY) };
  }
  const hour = byHour.reduce((best, item) => item.count > best.count ? item : best);
  const day = byWeekday.reduce((best, item) => item.count > best.count ? item : best);
  return { byHour, byWeekday, peakHour: hour.count ? hour.hour : null, peakWeekday: day.count ? day.weekday : null, latestEndStream };
}

const other = {
  workId: "__other__", title: "其他作品与日常", slug: null, category: null,
  coverUrl: null, posterUrl: null, colorSlot: -1,
};

function content(rows: Stream[], linked: Map<string, Array<typeof works.$inferSelect>>, totalDurationSec: number) {
  const months = Array.from({ length: 12 }, () => ({
    rows: [] as Stream[], works: new Map<string, MonthWork>(), tags: new Map<string, number>(), duration: 0,
  }));
  const workStats = new Map<string, RecapWorkItem>();
  const mix = new Map<string, RecapContentMixItem>();

  function countMix(kind: RecapContentMixItem["kind"], value: string, label: string) {
    const key = kind + ":" + value;
    const item = mix.get(key) ?? { key, kind, label, streamCount: 0, sharePct: 0 };
    item.streamCount++;
    mix.set(key, item);
  }

  for (const row of rows) {
    const monthIndex = Number(row.streamDate.slice(5, 7)) - 1;
    const month = months[monthIndex];
    const related = linked.get(row.id) ?? [];
    const duration = row.durationSec ?? 0;
    const share = duration / (related.length || 1);
    month.rows.push(row);
    month.duration += duration;
    for (const category of new Set(related.map(work => work.category as WorkCategory))) {
      countMix("category", category, categoryLabels[category] ?? category);
    }
    for (const tag of tags(row.quickTagsJson)) {
      countMix("tag", tag, tag);
      month.tags.set(tag, (month.tags.get(tag) ?? 0) + 1);
    }

    for (const id of related.length ? related.map(work => work.id) : [other.workId]) {
      const part = month.works.get(id) ?? { durationSec: 0, streams: new Set<string>() };
      part.durationSec += share;
      part.streams.add(row.id);
      month.works.set(id, part);
    }
    for (const work of related) {
      const { id, slug, title, category, status, coverUrl, posterUrl, currentEpisode, totalEpisodes, progressSummary } = work;
      const item = workStats.get(id) ?? {
        id, slug, title, category: category as WorkCategory, status: status as WorkStatus,
        coverUrl, posterUrl, currentEpisode: currentEpisode ?? 0, totalEpisodes, progressSummary,
        streamCount: 0, estimatedDurationSec: 0, monthlyCounts: Array<number>(12).fill(0), colorSlot: null,
      };
      item.streamCount++;
      item.estimatedDurationSec += share;
      item.monthlyCounts[monthIndex]++;
      workStats.set(id, item);
    }
  }

  const items = [...workStats.values()];
  const featuredWorksLegend = [...items].sort((a, b) =>
    b.estimatedDurationSec - a.estimatedDurationSec || a.id.localeCompare(b.id),
  ).slice(0, 8).map((item, colorSlot) => {
    item.colorSlot = colorSlot;
    const { id, slug, title, category, coverUrl, streamCount, estimatedDurationSec } = item;
    return { workId: id, slug, title, category, coverUrl, colorSlot, streamCount, estimatedDurationSec };
  });

  const monthly = months.map((month, index) => {
    const segments: RecapMonthlySegment[] = [];
    const remainder: MonthWork = { durationSec: 0, streams: new Set() };
    const shares = (durationSec: number, streamCount: number) => ({
      durationSec, streamCount, yearSharePct: pct(durationSec, totalDurationSec), monthSharePct: pct(durationSec, month.duration),
    });
    const ranked = [...month.works].sort(([a, left], [b, right]) =>
      right.durationSec - left.durationSec || a.localeCompare(b));
    for (const [id, part] of ranked) {
      const item = workStats.get(id);
      if (item && item.colorSlot !== null && segments.length < 5) {
        const { slug, title, category, coverUrl, posterUrl, colorSlot } = item;
        segments.push({ workId: id, slug, title, category, coverUrl, posterUrl, colorSlot,
          ...shares(part.durationSec, part.streams.size) });
      } else {
        remainder.durationSec += part.durationSec;
        for (const stream of part.streams) remainder.streams.add(stream);
      }
    }
    if (remainder.streams.size) segments.unshift({ ...other, ...shares(remainder.durationSec, remainder.streams.size) });
    const topTags = [...month.tags].sort(([a, left], [b, right]) => right - left || a.localeCompare(b))
      .slice(0, 3).map(([tag]) => tag);
    return {
      month: index + 1, streamCount: month.rows.length, totalDurationSec: month.duration,
      yearSharePct: pct(month.duration, totalDurationSec), segments, topTags, highlightStream: longest(month.rows),
    };
  });

  items.sort((a, b) => b.streamCount - a.streamCount || b.estimatedDurationSec - a.estimatedDurationSec || a.id.localeCompare(b.id));
  const contentMix = [...mix.values()].map(item => ({ ...item, sharePct: pct(item.streamCount, rows.length) }))
    .sort((a, b) => b.streamCount - a.streamCount || a.key.localeCompare(b.key));
  return {
    contentMix, featuredWorksLegend, monthly,
    topGames: items.filter(item => item.category === "game"),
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
  const totalDurationSec = rows.reduce((total, row) => total + (row.durationSec ?? 0), 0);
  const previousDuration = previous.reduce((total, row) => total + (row.durationSec ?? 0), 0);
  const linked = new Map<string, Array<typeof works.$inferSelect>>();
  for (const { streamId, work } of db.select({ streamId: streamWorks.streamId, work: works }).from(streamWorks)
    .innerJoin(streams, eq(streamWorks.streamId, streams.id)).innerJoin(works, eq(streamWorks.workId, works.id))
    .where(inYear).orderBy(asc(works.id)).all()) {
    const list = linked.get(streamId) ?? [];
    list.push(work);
    linked.set(streamId, list);
  }
  const dates = [...new Set(rows.map(row => row.streamDate))];
  const longestStream = longest(rows);
  const breakdown = content(rows, linked, totalDurationSec);
  return {
    year, availableYears, generatedAt: now.toISOString(),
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
      },
    },
    ...breakdown,
    schedule: schedule(rows),
  };
}
