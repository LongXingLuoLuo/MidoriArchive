import { describe, expect, test } from "bun:test";
import type { PublicRecapResponse } from "@/shared/types";
import {
  buildRecapPosterFilename,
  buildRecapShareText,
  buildRecapShareUrl,
  copyTextToClipboard,
} from "../recapShareUtils";

const overview: PublicRecapResponse["overview"] = {
  totalStreams: 82,
  activeDays: 70,
  totalDurationSec: 513_000,
  avgDurationSec: 513_000 / 82,
  uniqueGamesCount: 7,
  uniqueWatchCount: 4,
  prevYear: null,
  records: {
    longestStream: null,
    longestCalendarDay: null,
    longestSliding24h: null,
    longestStreak: null,
    latestEnd: null,
    latestStart: null,
    shortestRest: null,
  },
};

const data: PublicRecapResponse = {
  year: 2026,
  availableYears: [2026],
  generatedAt: "2026-12-17T00:00:00Z",
  streamerAvatarUrl: null,
  overview,
  dailyActivity: [],
  contentMix: [],
  featuredWorksLegend: [],
  featuredTagsLegend: [],
  monthly: [],
  topGames: [],
  watchWorks: [],
};

function shareText(overrides: Partial<typeof overview> = {}) {
  return buildRecapShareText({
    data: { ...data, overview: { ...overview, ...overrides } },
    siteName: "MidoriArchive",
    streamerName: "明前奶绿",
    shareUrl: "https://archive.example/recap/2026",
  });
}

describe("buildRecapShareUrl", () => {
  test("builds an absolute link with the explicit year", () => {
    expect(buildRecapShareUrl(2026, "https://archive.example")).toBe("https://archive.example/recap/2026");
  });

  test("uses only the origin even when the base contains extra slashes, a path, a query and a fragment", () => {
    expect(buildRecapShareUrl(2024, "https://archive.example:8080///recap?tab=old#summary"))
      .toBe("https://archive.example:8080/recap/2024");
  });

  test("returns a root-relative link without a browser or an explicit origin", () => {
    expect(buildRecapShareUrl(2026)).toBe("/recap/2026");
  });
});

describe("buildRecapShareText", () => {
  test("includes the year, core metrics, site, scope and link", () => {
    const text = shareText();
    expect(text).toContain("明前奶绿 · 2026 年度回顾");
    expect(text).toContain("82 场直播");
    expect(text).toContain("70 天");
    expect(text).toContain("142 小时 30 分");
    expect(text).toContain("7 部游戏、4 部观影作品");
    expect(text).toContain("MidoriArchive");
    expect(text).toContain("基于本站公开收录的已发布直播场次统计");
    expect(text.endsWith("\nhttps://archive.example/recap/2026")).toBe(true);
  });

  test("omits the game count in a watch-only year", () => {
    const text = shareText({ uniqueGamesCount: 0 });
    expect(text).toContain("4 部观影作品");
    expect(text).not.toContain("游戏");
  });

  test("omits the watch count in a game-only year", () => {
    const text = shareText({ uniqueWatchCount: 0 });
    expect(text).toContain("7 部游戏");
    expect(text).not.toContain("观影作品");
  });

  test("keeps core metrics for an empty year", () => {
    const text = shareText({ totalStreams: 0, activeDays: 0, totalDurationSec: 0, uniqueGamesCount: 0, uniqueWatchCount: 0 });
    expect(text).toContain("0 场直播");
    expect(text).toContain("0 天");
    expect(text).toContain("0 分钟");
    expect(text).not.toContain("涉及");
  });
});

test("buildRecapPosterFilename includes the selected year and theme", () => {
  expect(buildRecapPosterFilename(2026, "light")).toBe("midori-archive-2026-recap-light.png");
  expect(buildRecapPosterFilename(2024, "dark")).toBe("midori-archive-2024-recap-dark.png");
});

test("copyTextToClipboard reports failure outside the browser", async () => {
  expect(await copyTextToClipboard("年度回顾")).toBe(false);
});
