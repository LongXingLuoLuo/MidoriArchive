import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createSqliteConnection, runMigrations } from "../../db";
import { streams, streamWorks, works } from "../../db/schema";
import { getPublicRecap, isRecapWindowActive, listRecapYears, resolveDefaultRecapYear } from "../recap";
import { getRecapEntryConfigResponse, resetRecapEntryConfig, saveRecapEntryConfig } from "../systemSettings";

const winter = { visibilityMode: "window", windowStart: "12-15", windowEnd: "01-15" } as const;

test("evaluates inclusive Shanghai display windows across and within years", () => {
  expect(isRecapWindowActive(winter, new Date("2025-12-14T15:59:59Z"))).toBe(false);
  expect(isRecapWindowActive(winter, new Date("2025-12-14T16:00:00Z"))).toBe(true);
  expect(isRecapWindowActive(winter, new Date("2026-01-15T15:59:59Z"))).toBe(true);
  expect(isRecapWindowActive(winter, new Date("2026-01-15T16:00:00Z"))).toBe(false);
  const summer = { ...winter, windowStart: "06-01", windowEnd: "06-30" };
  expect(isRecapWindowActive(summer, new Date("2026-06-01T00:00:00Z"))).toBe(true);
  expect(isRecapWindowActive(summer, new Date("2026-06-30T16:00:00Z"))).toBe(false);
  expect(isRecapWindowActive({ ...summer, visibilityMode: "always" }, new Date("2026-09-01"))).toBe(true);
  expect(isRecapWindowActive({ ...summer, visibilityMode: "hidden" }, new Date("2026-06-15"))).toBe(false);
});

test("prefers the Shanghai December year or the preceding year", () => {
  const years = [2027, 2026, 2025];
  expect(resolveDefaultRecapYear(years, new Date("2026-11-30T15:59:59Z"))).toBe(2025);
  expect(resolveDefaultRecapYear(years, new Date("2026-11-30T16:00:00Z"))).toBe(2026);
  expect(resolveDefaultRecapYear(years, new Date("2026-12-31T16:00:00Z"))).toBe(2026);
  expect(resolveDefaultRecapYear([2024, 2023], new Date("2027-01-15"))).toBe(2024);
  expect(resolveDefaultRecapYear([], new Date("2027-01-15"))).toBe(2027);
});

describe("SQLite recap", () => {
  let connection: ReturnType<typeof createSqliteConnection>;
  const timestamps = { createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };
  beforeEach(() => {
    connection = createSqliteConnection(":memory:");
    runMigrations(connection.db);
  });
  afterEach(() => connection.close());

  function seedStream(id: string, streamDate: string, startTime: string | null, durationSec: number | null,
    options: { status?: string; tags?: string[] } = {}) {
    connection.db.insert(streams).values({
      ...timestamps, id, title: id, streamDate, startTime, durationSec,
      status: options.status ?? "published", quickTagsJson: JSON.stringify(options.tags ?? []),
    }).run();
  }
  function seedWork(id: string, category: string, streamId: string) {
    connection.db.insert(works).values({ ...timestamps, id, title: id, slug: id, category }).run();
    connection.db.insert(streamWorks).values({ ...timestamps, streamId, workId: id }).run();
  }
  function report() {
    const years = listRecapYears(connection.db);
    return getPublicRecap(connection.db, 2026, years);
  }

  test("persists and resets configuration, rejecting impossible dates and invalid modes", () => {
    const db = connection.db;
    expect(getRecapEntryConfigResponse(db)).toEqual({ config: winter, customized: false, updatedAt: null });
    for (const windowStart of ["6-01", "00-03", "04-31", "02-30"]) {
      expect(() => saveRecapEntryConfig(db, { ...winter, windowStart })).toThrow();
    }
    expect(() => saveRecapEntryConfig(db, { ...winter, visibilityMode: "sometimes" })).toThrow();
    const saved = saveRecapEntryConfig(db, { ...winter, visibilityMode: "always", windowStart: "02-29" });
    expect(getRecapEntryConfigResponse(db)).toEqual(saved);
    expect(resetRecapEntryConfig(db)).toEqual({ config: winter, customized: false, updatedAt: null });
    expect(getRecapEntryConfigResponse(db).customized).toBe(false);
  });

  test("splits Shanghai days across midnight and the year boundary; streaks use distinct opening dates", () => {
    seedStream("old", "2025-12-31", "23:00", 5 * 3600, { status: "archived" });
    seedStream("morning", "2026-01-01", "04:00", 3 * 3600);
    seedStream("night", "2026-01-01", "23:00", 2 * 3600);
    seedStream("unknown-clock", "2026-01-02", null, 3600);
    seedStream("unknown-duration", "2026-01-03", "09:30", null);
    seedStream("private", "2026-01-04", "02:00", 86400, { status: "draft" });
    seedStream("private-year", "2024-05-01", "02:00", 3600, { status: "draft" });

    const result = report();
    expect(result.availableYears).toEqual([2026, 2025]);
    expect(result.overview).toMatchObject({
      totalStreams: 4, totalDurationSec: 21600, avgDurationSec: 5400, activeDays: 3,
      prevYear: { year: 2025, totalStreams: 1, totalDurationSec: 18000, streamsDeltaPct: 300, durationDeltaPct: 20 },
      records: { longestStreak: { days: 3, startDate: "2026-01-01", endDate: "2026-01-03" } },
    });
    const day = result.overview.records.longestCalendarDay!;
    expect(day.label).toBe("2026-01-01");
    expect(day.durationSec).toBe(8 * 3600);
    expect(day.streams.map(row => row.id)).toEqual(["old", "morning", "night"]);
    expect(result.schedule.latestEndStream).toMatchObject({ id: "night", endTimeLabel: "次日 01:00" });
    expect(result.schedule.byHour[9].count).toBe(1);
    expect(result.schedule.byWeekday[3]).toMatchObject({ count: 2, totalDurationSec: 18000 });
  });

  test("checks exact start and end aligned 24h windows and includes the next year's boundary", () => {
    seedStream("first", "2026-12-31", "09:15", 4 * 3600);
    seedStream("second", "2027-01-01", "08:30", 2 * 3600, { status: "archived" });
    const { overview } = report();
    expect(overview.totalStreams).toBe(1);
    const window = overview.records.longestSliding24h!;
    expect(window.durationSec).toBe(4 * 3600 + 45 * 60);
    expect(window.label).toBe("2026-12-31 09:15 – 01-01 09:15");
  });

  test("finds an end-aligned maximum when the final stream extends past the start-aligned window", () => {
    seedStream("first", "2026-08-01", "08:00", 2 * 3600);
    seedStream("second", "2026-08-02", "07:00", 4 * 3600);
    seedStream("overlap", "2026-08-02", "08:00", 3 * 3600);
    const { longestCalendarDay, longestSliding24h: window } = report().overview.records;
    expect(longestCalendarDay).toMatchObject({ label: "2026-08-02", durationSec: 4 * 3600 });
    expect(window!.durationSec).toBe(4 * 3600);
    expect(window!.label).toBe("2026-08-01 11:00 – 08-02 11:00");
    expect(window!.streams.map(row => row.id)).toEqual(["second", "overlap"]);
  });

  test("counts overlapping streams covering a full day as exactly 24 hours", () => {
    seedStream("first", "2026-08-01", "00:00", 18 * 3600);
    seedStream("second", "2026-08-01", "06:00", 18 * 3600);
    const { longestCalendarDay, longestSliding24h } = report().overview.records;
    expect(longestCalendarDay?.durationSec).toBe(86400);
    expect(longestSliding24h?.durationSec).toBe(86400);
  });

  test("splits multi-work duration, folds excess monthly works and counts categories and tags once per stream", () => {
    seedStream("mixed", "2026-02-01", "12:00", 900, { tags: ["一起看", "一起看", " "] });
    seedStream("daily", "2026-02-02", "12:00", 50, { tags: ["一起看", "聊天"] });
    for (let i = 0; i < 9; i++) seedWork("work-" + i, i === 0 ? "movie" : "game", "mixed");

    const result = report();
    expect(result.featuredWorksLegend).toHaveLength(8);
    expect(result.featuredWorksLegend.map(work => work.colorSlot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(result.contentMix.map(({ label, streamCount, sharePct }) => [label, streamCount, sharePct])).toEqual([
      ["一起看", 2, 100], ["游戏", 1, 50], ["电影", 1, 50], ["聊天", 1, 50],
    ]);
    expect(result.monthly).toHaveLength(12);
    expect(result.monthly[0]).toMatchObject({ month: 1, segments: [], topTags: [], highlightStream: null });
    const february = result.monthly[1];
    expect(february.segments).toHaveLength(6);
    expect(february.segments[0]).toMatchObject({ workId: "__other__", colorSlot: -1, durationSec: 450, streamCount: 2 });
    expect(february.segments.slice(1).map(segment => segment.durationSec)).toEqual(Array(5).fill(100));
    expect(february.topTags).toEqual(["一起看", "聊天"]);
    expect(february.highlightStream?.id).toBe("mixed");
    expect(result.watchWorks[0]).toMatchObject({ streamCount: 1, estimatedDurationSec: 100, monthlyCounts: [0, 1, ...Array(10).fill(0)] });
    expect(result.topGames).toHaveLength(8);
    expect(result.topGames.at(-1)?.colorSlot).toBeNull();
  });
});
