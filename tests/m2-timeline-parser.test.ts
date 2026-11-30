import { describe, expect, it } from "vitest";
import { parseTimelineText } from "../src/shared/timelineParser";
import { buildBilibiliUrl, formatSeconds, normalizeBvid } from "../src/shared/bilibili";
import { buildStreamSearchText, buildWorkSearchText } from "../src/shared/searchText";

describe("timeline and search helpers", () => {
  it("parses timestamps, pages, categories and warnings", () => {
    const result = parseTimelineText("P2\n01：02-02：03 【高光】番剧\nP3 01:02:03 游戏\n12:99 invalid\ninvalid\n00:30-00:20 杂谈");
    expect(result.segments).toMatchObject([
      { pageNum: 2, startSec: 62, endSec: 123, title: "【高光】番剧", segmentType: "main" },
      { pageNum: 3, startSec: 30, endSec: null, segmentType: "chat" },
      { pageNum: 3, startSec: 3723, segmentType: "main" },
    ]);
    expect(result.warnings).toHaveLength(3);
  });
  it("infers all categories independently of highlight markers and respects fallback", () => {
    const titles = ["开场", "杂谈", "游戏", "读sc", "休息", "连麦", "晚安", "【名场面】未知"];
    const result = parseTimelineText(titles.map((title) => `00:01 ${title}`).join("\n"));
    expect(result.segments.map((segment) => segment.segmentType)).toEqual([
      "opening", "chat", "main", "interaction", "break", "collab", "ending", null,
    ]);
    expect(result.segments.at(-1)?.title).toBe("【名场面】未知");
    expect(parseTimelineText("00:01 未知", { defaultSegmentType: "main" }).segments[0].segmentType).toBe("main");
  });
  it("normalizes BV IDs and formats jump links and seconds", () => {
    expect(normalizeBvid("https://www.bilibili.com/video/BV1234567890?p=2")).toBe("BV1234567890");
    expect(normalizeBvid("https://evil.example/video/BV1234567890")).toBeNull();
    expect(normalizeBvid("wrong")).toBeNull();
    expect(buildBilibiliUrl("BV1234567890", { pageNum: 2, startSec: 30 })).toContain("?p=2&t=30");
    expect(() => buildBilibiliUrl("bad")).toThrow();
    expect(formatSeconds(3661)).toBe("01:01:01");
    expect(formatSeconds(-1)).toBe("00:00");
    expect(formatSeconds(Number.NaN)).toBe("00:00");
  });
  it("normalizes and deduplicates search text", () => {
    expect(buildWorkSearchText({ title: " Title ", aliases: ["title", "Alias"] })).toBe("title alias");
    expect(buildStreamSearchText({ title: "Show", tagNames: [" Tag "], segmentTitles: ["Part"], workAliases: ["Alias"] })).toBe("show alias tag part");
  });
});
