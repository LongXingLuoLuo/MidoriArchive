import { describe, expect, it } from "bun:test";
import { parseTimelineText } from "../src/shared/timelineParser";
import { buildBilibiliUrl, formatSeconds, normalizeBvid } from "../src/shared/bilibili";
import { buildStreamSearchText, buildWorkSearchText } from "../src/shared/searchText";

describe("timeline and search helpers", () => {
  it("parses timestamps, pages, categories and warnings", () => {
    const result = parseTimelineText("P2\n01：02-02：03 【高光】番剧\nP3 01:02:03 游戏\n12:99 invalid\ninvalid\n00:30-00:20 杂谈");
    expect(result.items).toMatchObject([
      { page: 2, startSec: 62, title: "【高光】番剧" },
      { page: 3, startSec: 30, title: "杂谈" },
      { page: 3, startSec: 3723, title: "游戏" },
    ]);
    expect(result.warnings).toHaveLength(3);
  });
  it("preserves titles and uses the default page", () => {
    const titles = ["开场", "杂谈", "游戏", "读sc", "休息", "连麦", "晚安", "【名场面】未知"];
    const result = parseTimelineText(titles.map((title) => `00:01 ${title}`).join("\n"));
    expect(result.items.map((item) => item.title)).toEqual(titles);
    expect(parseTimelineText("00:01 未知", { defaultPageNum: 4 }).items[0].page).toBe(4);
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
    expect(buildStreamSearchText({ title: "Show", workTitles: ["Work"], quickTags: [" Tag "], workAliases: ["Alias"] })).toBe("show work alias tag");
  });
});
