import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createSqliteConnection, runMigrations } from "../../db";
import { blocklist, clips, streams, streamWorks, trackedUps, works } from "../../db/schema";
import { getPublicRecap, isRecapWindowActive, listRecapYears, resolveDefaultRecapYear } from "../recap";
import {
  getRecapEntryConfigResponse, getSiteProfileConfig, resetRecapEntryConfig, saveRecapEntryConfig, saveRecapRecordsConfig, saveSiteProfileConfig,
} from "../systemSettings";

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
  function linkWork(workId: string, streamId: string) {
    connection.db.insert(streamWorks).values({ ...timestamps, streamId, workId }).run();
  }
  function seedWork(id: string, category: string, streamId: string) {
    connection.db.insert(works).values({ ...timestamps, id, title: id, slug: id, category }).run();
    linkWork(id, streamId);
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
  });

  test("aggregates daily activity by opening date using the overview's stream and duration counts", () => {
    seedStream("unknown-duration", "2026-01-05", "09:30", null);
    seedStream("night", "2026-01-02", "23:00", 7200);
    seedStream("unknown-clock", "2026-01-02", null, 3600, { status: "archived" });
    seedStream("draft", "2026-01-03", "08:00", 1800, { status: "draft" });
    seedStream("previous-year", "2025-12-31", "23:00", 7200);

    const { dailyActivity, overview } = report();
    expect(dailyActivity).toEqual([
      { date: "2026-01-02", streamCount: 2, durationSec: 10800 },
      { date: "2026-01-05", streamCount: 1, durationSec: 0 },
    ]);
    expect(dailyActivity).toHaveLength(overview.activeDays);
    expect(dailyActivity.reduce((total, day) => total + day.streamCount, 0)).toBe(overview.totalStreams);
    expect(dailyActivity.reduce((total, day) => total + day.durationSec, 0)).toBe(overview.totalDurationSec);
  });

  test("returns no daily activity for an empty year", () => {
    seedStream("previous-year", "2025-12-31", "23:00", 7200);
    expect(report().dailyActivity).toEqual([]);
  });

  test("returns the trimmed avatar of the configured streamer for both empty and active years", () => {
    const db = connection.db;
    const streamerUid = "123456";
    const avatarUrl = "https://i0.hdslb.com/bfs/face/streamer.jpg";
    saveSiteProfileConfig(db, { ...getSiteProfileConfig().config, streamerUid });
    db.insert(trackedUps).values({
      ...timestamps, uid: streamerUid, name: "Streamer", rolesJson: "[]", avatarUrl: `  ${avatarUrl}  `,
    }).run();

    expect(report().streamerAvatarUrl).toBe(avatarUrl);
    seedStream("current", "2026-01-02", "08:00", 3600);
    expect(report().streamerAvatarUrl).toBe(avatarUrl);
  });

  test("returns null when the configured streamer has no tracked record or has a blank avatar", () => {
    const db = connection.db;
    const { streamerUid } = getSiteProfileConfig(db).config;
    db.insert(trackedUps).values({
      ...timestamps, uid: streamerUid + "1", name: "Other uploader", rolesJson: "[]", avatarUrl: "https://i0.hdslb.com/bfs/face/other.jpg",
    }).run();
    expect(report().streamerAvatarUrl).toBeNull();

    db.insert(trackedUps).values({
      ...timestamps, uid: streamerUid, name: "Streamer", rolesJson: "[]", avatarUrl: "   ",
    }).run();
    expect(report().streamerAvatarUrl).toBeNull();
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

  test("ranks the latest end by the opening day's 08:00 cutoff without truncating overnight sessions", () => {
    seedStream("morning", "2026-01-01", "08:30", 150 * 60);
    seedStream("night", "2026-01-02", "22:00", 440 * 60);
    seedStream("invalid-clock", "2026-01-03", "24:30", 86400);
    seedStream("zero-duration", "2026-01-03", "07:59", 0);
    seedStream("outside-year", "2025-12-31", "07:59", 86400);
    expect(report().overview.records.latestEnd).toMatchObject({
      clock: "05:20", effectiveSec: 86400 + 320 * 60, isNextDay: true, stream: { id: "night" },
    });
    expect(report().overview.records.latestStart?.stream.id).toBe("night");

    seedStream("overnight", "2026-01-04", "22:00", 670 * 60);
    expect(report().overview.records.latestEnd).toMatchObject({
      clock: "09:10", effectiveSec: 86400 + 550 * 60, isNextDay: true, stream: { id: "overnight" },
    });
  });

  test("merges restarts and overlapping streams into one session before ranking the real rest interval", () => {
    seedStream("restart", "2026-02-02", "01:30", 90 * 60);
    seedStream("first", "2026-02-01", "22:00", 180 * 60);
    seedStream("contained", "2026-02-02", "01:40", 10 * 60);
    expect(report().overview.records).toMatchObject({
      latestEnd: { clock: "03:00", stream: { id: "restart" } },
      latestStart: { clock: "22:00", isNextDay: false, stream: { id: "first" } },
      shortestRest: null,
    });
    seedStream("next", "2026-02-02", "05:15", 30 * 60);
    const { latestStart, shortestRest } = report().overview.records;
    expect(latestStart).toMatchObject({
      clock: "05:15", effectiveSec: 86400 + 315 * 60, isNextDay: true, stream: { id: "next" },
    });
    expect(shortestRest).toMatchObject({
      gapSec: 135 * 60, previousEndClock: "03:00", nextStartClock: "05:15",
      previousStream: { id: "restart" }, nextStream: { id: "next" },
    });
  });

  test("applies the stored cutoff and inclusive restart threshold", () => {
    seedStream("first", "2026-03-01", "22:00", 180 * 60);
    seedStream("restart", "2026-03-02", "02:00", 60 * 60);
    seedStream("early", "2026-03-03", "05:15", 60 * 60);
    expect(report().overview.records).toMatchObject({
      latestEnd: { clock: "06:15", stream: { id: "early" } },
      latestStart: { clock: "05:15", stream: { id: "early" } },
      shortestRest: { gapSec: 1575 * 60 },
    });

    saveRecapRecordsConfig(connection.db, { dayCutoffHour: 4, mergeGapMin: 59 });
    expect(report().overview.records).toMatchObject({
      latestEnd: { clock: "03:00", isNextDay: true, stream: { id: "restart" } },
      latestStart: { clock: "02:00", isNextDay: true, stream: { id: "restart" } },
      shortestRest: { gapSec: 3600, previousStream: { id: "first" }, nextStream: { id: "restart" } },
    });
  });

  test("splits multi-work duration, folds excess monthly works and counts categories and tags once per stream", () => {
    seedStream("mixed", "2026-02-01", "12:00", 1200, { tags: ["一起看", "一起看", " "] });
    seedStream("daily", "2026-02-02", "12:00", 50, { tags: ["一起看", "聊天"] });
    const workIds = Array.from({ length: 12 }, (_, i) => "work-" + String(i).padStart(2, "0"));
    workIds.forEach((id, i) => seedWork(id, i === 0 ? "movie" : "game", "mixed"));

    const result = report();
    expect(result.featuredWorksLegend.map(({ workId, colorSlot }) => [workId, colorSlot]))
      .toEqual(workIds.slice(0, 10).map((workId, colorSlot) => [workId, colorSlot]));
    expect(result.contentMix.map(({ label, streamCount, sharePct }) => [label, streamCount, sharePct])).toEqual([
      ["一起看", 2, 100], ["游戏", 1, 50], ["电影", 1, 50], ["聊天", 1, 50],
    ]);
    expect(result.monthly).toHaveLength(12);
    expect(result.monthly[0]).toMatchObject({ month: 1, segments: [], works: [], topTags: [], highlightStream: null });
    const february = result.monthly[1];
    expect(february.segments).toHaveLength(7);
    expect(february.segments[0]).toMatchObject({
      kind: "other", workId: "__other__", colorSlot: -1, durationSec: 700, streamCount: 1,
      monthSharePct: 29.2, yearSharePct: 29.2,
    });
    expect(february.segments.slice(1).map(({ kind, workId, durationSec }) => [kind, workId, durationSec]))
      .toEqual([
        ["tag", "tag:聊天", 50],
        ...workIds.slice(0, 5).map(workId => ["work", workId, 100]),
      ]);
    expect(february.works.map(({ workId, colorSlot }) => [workId, colorSlot]))
      .toEqual(workIds.map((workId, index) => [workId, index < 10 ? index : null]));
    expect(february.works[11]).toEqual({
      workId: "work-11", slug: "work-11", title: "work-11", category: "game",
      coverUrl: null, posterUrl: null, colorSlot: null, durationSec: 100, streamCount: 1,
      monthSharePct: 4.2, isFirstMonthInYear: true, isNewInYear: true,
    });
    expect(february.topTags).toEqual(["一起看", "聊天"]);
    expect(february.highlightStream?.id).toBe("mixed");
    expect(result.watchWorks[0]).toMatchObject({ streamCount: 1, estimatedDurationSec: 100, monthlyCounts: [0, 1, ...Array(10).fill(0)] });
    expect(result.topGames).toHaveLength(11);
    expect(result.topGames.at(-1)?.colorSlot).toBeNull();
  });

  test("keeps the six highest-weight monthly segments and folds the rest into other", () => {
    seedStream("works", "2026-04-01", "12:00", 601);
    for (const id of ["d", "c", "b", "a", "f", "e"]) seedWork(id, "game", "works");
    seedStream("main-tag", "2026-04-02", "12:00", 200, { tags: ["chat"] });
    seedStream("minor-tags", "2026-04-03", "12:00", 40, { tags: ["music", "radio"] });

    const { featuredTagsLegend, monthly } = report();
    const april = monthly[3];
    expect(featuredTagsLegend.map(({ tagId }) => tagId)).toEqual(["tag:chat", "tag:music", "tag:radio"]);
    expect(april.segments).toMatchObject([
      { kind: "other", workId: "__other__", streamCount: 1, monthSharePct: 16.7 },
      { kind: "tag", workId: "tag:chat", durationSec: 200 },
      { kind: "tag", workId: "tag:music", durationSec: 20 },
      { kind: "tag", workId: "tag:radio", durationSec: 20 },
      { kind: "work", workId: "a" },
      { kind: "work", workId: "b" },
      { kind: "work", workId: "c" },
    ]);
    expect(april.segments[0].durationSec).toBeCloseTo(3 * 601 / 6);
    expect(april.segments[6].durationSec).toBe(601 / 6);
    expect(april.segments.reduce((total, segment) => total + segment.durationSec, 0)).toBeCloseTo(april.totalDurationSec);
  });

  test("splits one stream equally between works and counts streams with unknown duration", () => {
    seedStream("multi-work", "2026-01-01", "12:00", 600);
    seedWork("game", "game", "multi-work");
    seedWork("movie", "movie", "multi-work");
    seedStream("untagged", "2026-02-01", null, null);

    const { monthly } = report();
    expect(monthly[0].segments).toMatchObject([
      { workId: "game", streamCount: 1, durationSec: 300, monthSharePct: 50, yearSharePct: 25 },
      { workId: "movie", streamCount: 1, durationSec: 300, monthSharePct: 50, yearSharePct: 25 },
    ]);
    expect(monthly[1].segments).toMatchObject([
      { kind: "other", streamCount: 1, durationSec: 0, monthSharePct: 100, yearSharePct: 50 },
    ]);
    expect(monthly.slice(0, 2).map(month => month.yearSharePct)).toEqual([50, 50]);
    for (const month of monthly.slice(0, 2)) {
      expect(month.segments.reduce((total, segment) => total + segment.monthSharePct, 0)).toBe(100);
    }
    expect(monthly.reduce((total, month) => total + month.yearSharePct, 0)).toBe(100);
  });

  test("selects featured daily tags by stream count before duration", () => {
    seedStream("long", "2026-01-01", "12:00", 800, { tags: ["a", "b", "c", "d"] });
    seedStream("short-1", "2026-01-02", "12:00", 10, { tags: ["frequent"] });
    seedStream("short-2", "2026-01-03", "12:00", 10, { tags: ["frequent"] });

    expect(report().featuredTagsLegend.map(({ label }) => label)).toEqual(["frequent", "a", "b", "c"]);
  });

  test("tracks public work history and ordered annual streams in both categories", () => {
    seedStream("summer", "2026-06-01", "08:00", 40);
    seedStream("may-z", "2026-05-01", "11:00", 20);
    seedStream("may-a", "2026-05-01", "11:00", 10, { status: "archived" });
    seedStream("mixed", "2026-05-01", "09:00", 101);
    seedStream("unknown", "2026-05-02", null, null);
    seedStream("old", "2025-03-01", "08:00", 100, { status: "archived" });
    seedStream("draft-old", "2024-01-01", "08:00", 100, { status: "draft" });
    seedStream("draft-this-year", "2026-02-01", "08:00", 100, { status: "draft" });
    seedWork("game", "game", "summer");
    seedWork("movie", "movie", "mixed");
    for (const id of ["may-z", "may-a", "mixed", "unknown", "old", "draft-old", "draft-this-year"]) linkWork("game", id);
    linkWork("movie", "draft-old");

    const { topGames: [game], watchWorks: [movie], monthly } = report();
    expect(game).toMatchObject({
      firstStreamDate: "2026-05-01", lastStreamDate: "2026-06-01", allTimeFirstStreamDate: "2025-03-01",
      isNewInYear: false, streamCount: 5, estimatedDurationSec: 120.5, yearSharePct: 100, clipCount: 0,
      monthlyDurationSec: [0, 0, 0, 0, 81, 40, 0, 0, 0, 0, 0, 0],
    });
    expect(game.streams.map(({ id }) => id)).toEqual(["mixed", "may-a", "may-z", "unknown", "summer"]);
    expect(game.streams[0]).toEqual({
      id: "mixed", streamDate: "2026-05-01", startTime: "09:00", durationSec: 101, title: "mixed",
    });
    expect(movie).toMatchObject({
      firstStreamDate: "2026-05-01", lastStreamDate: "2026-05-01", allTimeFirstStreamDate: "2026-05-01",
      isNewInYear: true, streamCount: 1, estimatedDurationSec: 50.5, yearSharePct: 20,
      monthlyDurationSec: [0, 0, 0, 0, 51, 0, 0, 0, 0, 0, 0, 0],
      streams: [game.streams[0]],
    });
    expect(monthly[4].works).toMatchObject([
      { workId: "game", durationSec: 80.5, streamCount: 4, monthSharePct: 87.5, isFirstMonthInYear: true, isNewInYear: false },
      { workId: "movie", durationSec: 50.5, streamCount: 1, monthSharePct: 12.5, isFirstMonthInYear: true, isNewInYear: true },
    ]);
    expect(monthly[5].works).toMatchObject([{ workId: "game", isFirstMonthInYear: false, isNewInYear: false }]);
  });

  test("uses stream count and weight ahead of duration for monthly works", () => {
    seedStream("full", "2026-03-01", "08:00", 20);
    seedStream("first-half", "2026-03-02", "08:00", 5);
    seedStream("second-half", "2026-03-03", "08:00", 5);
    seedWork("a", "game", "full");
    seedWork("b", "movie", "full");
    seedStream("solo", "2026-03-04", "08:00", 1);
    seedWork("solo-work", "game", "solo");
    seedWork("z", "game", "first-half");
    linkWork("z", "second-half");
    expect(report().monthly[2].works.map(({ workId, durationSec, streamCount }) => [workId, durationSec, streamCount]))
      .toEqual([["z", 10, 2], ["solo-work", 1, 1], ["a", 10, 1], ["b", 10, 1]]);
  });

  test("counts active clips by matching work and stream or publication year, with blocklist filtering", () => {
    seedStream("current", "2026-03-01", "08:00", 100, { status: "archived" });
    seedStream("other", "2026-04-01", "08:00", 100);
    seedStream("old", "2025-03-01", "08:00", 100);
    seedWork("game", "game", "current");
    seedWork("movie", "movie", "other");
    seedWork("old-game", "game", "old");
    function seedClip(id: string, fields: Partial<typeof clips.$inferInsert>) {
      connection.db.insert(clips).values({
        ...timestamps, id, bvid: id, title: id, workId: "game", uploaderName: "Uploader", ...fields,
      }).run();
    }
    seedClip("by-stream", { streamId: "current", pubDate: "2025-12-30" });
    seedClip("by-date", { pubDate: "2026-04-01T00:00:00Z" });
    seedClip("both", { streamId: "current", pubDate: "2026-03-02" });
    seedClip("wrong-stream", { streamId: "other", pubDate: "2025-12-30" });
    seedClip("outside", { streamId: "old", pubDate: "2027-01-01" });
    seedClip("broken", { streamId: "current", availability: "broken" });
    seedClip("blocked-bvid", { pubDate: "2026-04-01" });
    seedClip("blocked-uid", { streamId: "current", uploaderUid: "123" });
    seedClip("movie-clip", { workId: "movie", streamId: "other" });
    seedClip("old-game-clip", { workId: "old-game", pubDate: "2026-04-01" });
    connection.db.insert(blocklist).values([
      { targetType: "bvid", targetValue: "blocked-bvid", createdAt: timestamps.createdAt },
      { targetType: "uid", targetValue: "123", createdAt: timestamps.createdAt },
    ]).run();

    const { topGames, watchWorks } = report();
    expect(topGames.map(({ id, clipCount }) => [id, clipCount])).toEqual([["game", 3]]);
    expect(watchWorks.map(({ id, clipCount }) => [id, clipCount])).toEqual([["movie", 1]]);
  });

  test("ranks top games and selects the top 10 featured works by stream count before estimated duration", () => {
    seedStream("short-first", "2026-03-01", "12:00", 60);
    seedStream("short-second", "2026-03-02", "12:00", 60);
    seedWork("frequent", "game", "short-first");
    linkWork("frequent", "short-second");

    const otherWorkIds = Array.from({ length: 10 }, (_, i) => `game-${i}`);
    otherWorkIds.forEach((id, i) => {
      seedStream(id, "2026-03-03", "12:00", 600 + i * 60);
      seedWork(id, "game", id);
    });

    const { featuredWorksLegend, topGames } = report();
    expect(topGames.map(({ id }) => id)).toEqual(["frequent", ...otherWorkIds.slice().reverse()]);
    expect(featuredWorksLegend.map(({ workId }) => workId))
      .toEqual(["frequent", ...otherWorkIds.slice(1).reverse()]);
    expect(featuredWorksLegend[0]).toMatchObject({ streamCount: 2, estimatedDurationSec: 120 });
  });

  test("keeps the full duration of tagged streams with linked works", () => {
    seedStream("linked", "2026-03-01", "12:00", 300, { tags: ["杂谈", "歌回"] });
    seedWork("game", "game", "linked");

    const { featuredTagsLegend, featuredWorksLegend, monthly } = report();
    expect(featuredTagsLegend).toEqual([]);
    expect(featuredWorksLegend[0]).toMatchObject({ estimatedDurationSec: 300 });
    expect(monthly[2].segments).toHaveLength(1);
    expect(monthly[2].segments[0]).toMatchObject({ kind: "work", workId: "game", durationSec: 300 });
  });

  test("splits unlinked streams across distinct daily tags and excludes the container tag", () => {
    seedStream("single", "2026-04-01", "12:00", 100, { tags: ["歌回"] });
    seedStream("multi", "2026-04-02", "12:00", 120, { tags: ["杂谈", "歌回", "歌回", "一起看"] });
    seedStream("container", "2026-04-03", "12:00", 20, { tags: ["一起看"] });
    seedStream("untagged", "2026-04-04", "12:00", 10);

    const { featuredTagsLegend, monthly } = report();
    expect(featuredTagsLegend).toEqual([
      { tagId: "tag:歌回", label: "歌回", colorSlot: 0, streamCount: 2, estimatedDurationSec: 160 },
      { tagId: "tag:杂谈", label: "杂谈", colorSlot: 1, streamCount: 1, estimatedDurationSec: 60 },
    ]);
    const { segments, totalDurationSec } = monthly[3];
    expect(segments).toMatchObject([
      { kind: "other", workId: "__other__", durationSec: 30, streamCount: 2, yearSharePct: 50, monthSharePct: 50 },
      {
        kind: "tag", workId: "tag:歌回", title: "歌回", slug: null, category: null, coverUrl: null,
        posterUrl: null, colorSlot: 0, durationSec: 160, streamCount: 2, yearSharePct: 37.5, monthSharePct: 37.5,
      },
      { kind: "tag", workId: "tag:杂谈", durationSec: 60, streamCount: 1, colorSlot: 1, yearSharePct: 12.5, monthSharePct: 12.5 },
    ]);
    expect(segments.reduce((sum, segment) => sum + segment.durationSec, 0)).toBe(totalDurationSec);
  });

  test("ranks the top four tags for the year and combines tail tags by distinct stream", () => {
    seedStream("six-tags", "2026-05-01", "12:00", 1, { tags: ["E", "D", "C", "B", "A", "F"] });
    seedStream("later", "2026-06-01", "12:00", 10, { tags: ["F"] });

    const { featuredTagsLegend, monthly } = report();
    expect(featuredTagsLegend.map(({ label, colorSlot }) => [label, colorSlot]))
      .toEqual([["F", 0], ["A", 1], ["B", 2], ["C", 3]]);
    const { segments, totalDurationSec } = monthly[4];
    expect(segments.map(({ kind, workId }) => [kind, workId])).toEqual([
      ["other", "__other__"], ["tag", "tag:A"], ["tag", "tag:B"], ["tag", "tag:C"], ["tag", "tag:F"],
    ]);
    expect(segments[0].streamCount).toBe(1);
    expect(segments[0].durationSec).toBe(2 / 6);
    expect(segments.at(-1)?.durationSec).toBe(1 / 6);
    expect(segments.reduce((sum, segment) => sum + segment.durationSec, 0)).toBeCloseTo(totalDurationSec);
  });
});
