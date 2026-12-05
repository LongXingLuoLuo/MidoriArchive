import { describe, expect, test } from "bun:test";
import { parseDurationLength, signWbiParams } from "../scripts/backfill/bili-up-spaces";
import { parseGameOpus, parseWatchOpus } from "../scripts/backfill/opus-parser";
import { mergeLiveSessions, reconcile } from "../scripts/backfill/reconcile";
import type { OpusArticleRaw, OpusNode } from "../scripts/backfill/types";

const word = (words: string): OpusNode => ({ word: { words } });
const video = (label: string, url: string): OpusNode => ({ link: { show_text: label, link: url } });
const article = (...paragraphs: OpusArticleRaw["opus"]["content"]["paragraphs"]): OpusArticleRaw => ({ title: "test", opus: { content: { paragraphs } } });
const heading = (s: string) => ({ para_type: 9, format: { heading_type: 1 }, text: { nodes: [word(s)] } });
const para = (...nodes: OpusNode[]) => ({ para_type: 1, text: { nodes } });

test("UP archive durations and WBI signing", () => {
  expect(parseDurationLength("20:01")).toBe(1201);
  expect(parseDurationLength("1:02:03")).toBe(3723);
  expect(parseDurationLength("1:99")).toBe(0);
  expect(signWbiParams({ foo: 114, bar: 514, baz: 1919810 }, "7cd084941338484aae1ad9425b84077c", "4932caff0ff746eab6f01bf08b70ac45", 1702204169).w_rid).toBe("6149fdadf571698ca7e6a567265cd0ee");
});
test("third-party UP archives fill only eligible empty streams", () => {
  const start = Date.parse("2023-06-01T12:00:00+08:00");
  const base = { title: "【明前奶绿录播】直播", pic: "", length: "40:00", durationSec: 2400, created: start / 1000 + 2400, mid: "94009831", author: "虚拟JK" };
  const manifest = reconcile([{ liveId: "live", startDate: start, stopDate: start + 2400000, title: "直播" }], [], [], [], {}, [], undefined, [
    { ...base, bvid: "BV1short0000", durationSec: 60 },
    { ...base, bvid: "BV1other0000", title: "【白小蛮不讲理】直播" },
    { ...base, bvid: "BV1valid0000" },
  ]);
  expect(manifest.streams[0]!.videos.map(v => v.bvid)).toEqual(["BV1valid0000"]);
  expect(manifest.streams[0]!.filledFromUpSpace).toBe(true);
});

test("backup sources attach to official replay with per-uploader part indices", () => {
  const start = Date.parse("2026-05-02T18:00:00+08:00");
  const lives = [{ liveId: "a", startDate: start, stopDate: start + 3600000, title: "欢乐游戏" }, { liveId: "b", startDate: start + 3 * 3600000, stopDate: start + 4 * 3600000, title: "欢乐游戏" }];
  const official = { bvid: "official", title: "2026年5月2日 18点场 欢乐游戏", pubdate: start / 1000 + 3600, duration: 3600 };
  const backup = { bvid: "backup", title: "【明前奶绿录播】2026-05-02 18点 欢乐游戏", pic: "", length: "60:00", durationSec: 3600, created: start / 1000 + 86400, mid: "1390326762", author: "猫雷小公主" };
  const manifest = reconcile(lives, [official], [], [], {}, [], undefined, [backup]);
  expect(manifest.streams[0]!.videos.map(v => v.bvid).sort()).toEqual(["backup", "official"]);
  expect(manifest.streams[0]!.videos.map(v => v.partIndex)).toEqual([null, null]);
  expect(manifest.streams[0]!.filledFromUpSpace).toBeUndefined();
  expect(manifest.streams[1]!.videos).toHaveLength(0);
});

test("ambiguous equal score date-only matches are rejected", () => {
  const start = Date.parse("2026-05-02T10:00:00+08:00");
  const lives = [{ liveId: "a", startDate: start, stopDate: start + 3600000, title: "游戏" }, { liveId: "b", startDate: start + 2 * 3600000, stopDate: start + 3 * 3600000, title: "游戏" }];
  const archive = { bvid: "backup", title: "【明前奶绿录播】2026.5.2 游戏", pic: "", length: "60:00", durationSec: 3600, created: start / 1000 + 7200, mid: "94009831", author: "虚拟JK" };
  const manifest = reconcile(lives, [], [], [], {}, [], undefined, [archive]);
  expect(manifest.streams.flatMap(s => s.videos)).toHaveLength(0);
});
test("undated archives require a nearby start and similar title", () => {
  const start = Date.parse("2026-05-02T10:00:00+08:00");
  const live = { liveId: "a", startDate: start, stopDate: start + 3600000, title: "欢乐游戏" };
  const base = { pic: "", length: "60:00", durationSec: 3600, mid: "94009831", author: "虚拟JK" };
  const archives = [
    { ...base, bvid: "late", title: "【明前奶绿录播】欢乐游戏", created: start / 1000 + 86400 },
    { ...base, bvid: "unrelated", title: "【明前奶绿录播】完全无关", created: start / 1000 + 3600 },
    { ...base, bvid: "valid", title: "【明前奶绿录播】欢乐游戏", created: start / 1000 + 3600 },
  ];
  const manifest = reconcile([live], [], [], [], {}, [], undefined, archives);
  expect(manifest.streams[0]!.videos.map(v => v.bvid)).toEqual(["valid"]);
});

test("multiple uploads by one uploader are numbered chronologically", () => {
  const start = Date.parse("2026-05-02T10:00:00+08:00");
  const live = { liveId: "a", startDate: start, stopDate: start + 7200000, title: "欢乐游戏" };
  const base = { title: "【明前奶绿录播】2026.5.2 欢乐游戏", pic: "", length: "30:00", durationSec: 1800, mid: "94009831", author: "虚拟JK" };
  const manifest = reconcile([live], [], [], [], {}, [], undefined, [
    { ...base, bvid: "later", created: start / 1000 + 5400 },
    { ...base, bvid: "earlier", created: start / 1000 + 1800 },
  ]);
  expect(manifest.streams[0]!.videos.map(v => [v.bvid, v.partIndex])).toEqual([["earlier", 1], ["later", 2]]);
});

describe("opus", () => {
  test("game parsing stops at the persona boundary", () => {
    const bv = "https://www.bilibili.com/video/BV1bJZ4BqEEw";
    const parsed = parseGameOpus(article(para(word("保留游戏"), video("day1", bv)), para(word("来自亚空间深处的回响，不可忘却之声。")), para(word("其他人游戏"), video("day1", bv))));
    expect(parsed.map(e => e.title)).toEqual(["保留游戏"]);
  });
  test("normalizes games, suppresses empty headers and respects paused status", () => {
    const bv = "https://www.bilibili.com/video/BV1bJZ4BqEEw";
    const watch = parseWatchOpus(article(heading("番剧"), para(word("双城之战")), para(word("S2"), video("1-5", bv))));
    expect(watch.map(e => e.title)).toEqual(["双城之战 S2"]);
    const games = parseGameOpus(article(heading("游戏"), para(video("葬花 暗黑桃花源 day1", bv), word(" "), video("葬花 暗黑桃花源 da2", bv)), para(word("弹丸论破（没有播完结局）"), video("day1", bv)), para(word("懒狗健身环"), video("day1", bv)), para(word("健身环"), video("day2", bv))));
    expect(games.find(e => e.title === "葬花 暗黑桃花源")!.links).toHaveLength(2);
    expect(games.find(e => e.title === "弹丸论破")!.status).toBe("paused");
    expect(games.find(e => e.title === "健身环大冒险")!.status).toBe("recurring");
  });
  test("episode lists stay on their work and 春晚 is other", () => {
    const bv = "https://www.bilibili.com/video/BV1bJZ4BqEEw";
    const parsed = parseWatchOpus(article(heading("影视剧"), para(word("铁甲小宝")), para(video("12，27，31，32", bv)), para(word("春晚")), para(video("2001，1983-1984", bv)), para(word("红楼梦")), para(video("11-SP1", bv)), para(word("八王之乱与西晋的灭亡")), para(video("后续篇", bv))));
    expect(parsed.map(x => x.title)).toEqual(["铁甲小宝", "春晚", "红楼梦", "八王之乱与西晋的灭亡"]);
    expect(parsed.map(x => x.links.length)).toEqual([1, 1, 1, 1]);
    expect(parsed[1]!.category).toBe("other");
  });
  test("season prefixes and sub-arcs retain the parent title", () => {
    const bv = "https://www.bilibili.com/video/BV1bJZ4BqEEw";
    const entries = parseWatchOpus(article(heading("番剧"), para(word("TVB西游记（CC琦先生 解说）")), para(word("S1"), video("1-5", bv)), para(word("S2"), video("1-5", bv)), para(word("双城之战")), para(word("S2"), video("1-5", bv)), para(word("电锯人")), para(video("1-7", bv), word("，"), video("总集篇 上篇", bv), word("，"), video("总集篇 下篇", bv), word("，"), video("蕾塞篇", bv))));
    expect(entries.map(e => e.title)).toContain("TVB西游记 S1");
    expect(entries.map(e => e.title)).toContain("TVB西游记 S2");
    expect(entries.map(e => e.title)).toContain("双城之战 S2");
    expect(entries.find(e => e.title === "电锯人")!.links).toHaveLength(4);
  });
  test("divider, standalone movie links, narrator and inline missing BV", () => {
    const bv = "https://www.bilibili.com/video/BV1bJZ4BqEEw";
    const parsed = parseWatchOpus(article(heading("电影"), para(word("旧片")), para(video("1-2", bv)), { para_type: 3 }, para(video("山村老尸，日版鬼来电1", bv)), para(video("血观音", bv), word("（木鱼水心 解说）")), heading("番剧"), para(word("JO5（木鱼水心 解说）")), para(video("1", bv), word("，"), video("2-11", bv), word("，"), video("12-22", bv), word("，23-完结【24.07.06】。"))));
    expect(parsed.map(x => x.title)).toEqual(["旧片", "山村老尸", "日版鬼来电1", "血观音", "JO5"]);
    expect(parsed.at(-1)!.links).toHaveLength(3);
    expect(parsed.at(-1)!.anomalies.some(a => a.type === "missing_bvid" && a.raw === "23-完结【24.07.06】")).toBe(true);
    expect(parsed.at(-1)!.aliases).toContain("JO5（木鱼水心 解说）");
  });
  test("game link-first entries and section headers", () => {
    const bv = "https://www.bilibili.com/video/BV1bJZ4BqEEw";
    const parsed = parseGameOpus(article(para(word("恐怖悬疑类游戏")), para(video("黑羊", bv), word(" "), video("黄泉 孤岛惊魂", bv)), para(video("幽灵诡计 day1", bv), word(" "), video("幽灵诡计 day2", bv))));
    expect(parsed.map(x => x.title)).toEqual(["黑羊", "黄泉 孤岛惊魂", "幽灵诡计"]);
    expect(parsed[2]!.links).toHaveLength(2);
  });
  test("anchors, other categories and broken BV", () => {
    const parsed = parseWatchOpus(article(heading("漫画解说"), para(word("漫画")), para(video("1", "https://www.bilibili.com/video/BV1bJZ4BqEEw?p=2")), para(video("2", "https://www.bilibili.com/video/BV1bJZ4BqEEw"), word("【P4 33:36】")), para(video("3", "https://www.bilibili.com/video/BV1bJZ4BqEEw")), para(video("4", "https://www.bilibili.com/video/BV1UX4y1w7B")), heading("春晚"), para(word("春晚")), para(video("1", "https://www.bilibili.com/video/BV1bJZ4BqEEw"))));
    expect(parsed[0]!.category).toBe("other");
    expect(parsed[1]!.category).toBe("other");
    expect(parsed[0]!.links.map(x => x.anchor)).toEqual([{ level: 2, page: 2 }, { level: 3, page: 4, startSec: 2016 }, { level: 4 }, { level: 4 }]);
    expect(parsed[0]!.anomalies[0]!.type).toBe("invalid_bvid");
  });
  test("missing BV and tried games", () => {
    const watch = parseWatchOpus(article(heading("番剧"), para(word("JOJO")), para(word("JO5 23-完结【24.07.06】"))));
    expect(watch[0]!.anomalies[0]!.type).toBe("missing_bvid");
    const game = parseGameOpus(article(heading("9.只玩了一次"), para(word("古剑奇潭三 "), video("day1", "https://www.bilibili.com/video/BV1bJZ4BqEEw"))));
    expect(game[0]!.status).toBe("paused");
    expect(game[0]!.title).toBe("古剑奇谭三");
    expect(game[0]!.aliases).toEqual(["古剑奇潭三"]);
  });
});
describe("reconciliation", () => {
  test("cutoff excludes older sessions, videos, works and uploaders", () => {
    const old = Date.parse("2022-05-31T15:00:00Z"), boundary = Date.parse("2022-05-31T16:00:00Z");
    const lives = [{ liveId: "old", startDate: old, stopDate: old + 600000, title: "旧场" }, { liveId: "new", startDate: boundary, stopDate: boundary + 3600000, title: "新场" }];
    const oldBv = "BV1bJZ4BqEEw", newBv = "BV1zUArzrErw";
    const entries = parseGameOpus(article(para(word("旧游戏"), video("day1", `https://www.bilibili.com/video/${oldBv}`)), para(word("新游戏"), video("day1", `https://www.bilibili.com/video/${newBv}`))));
    const views = {
      [oldBv]: { bvid: oldBv, title: "2022年05月31日23点场", pubdate: old / 1000 + 3600, duration: 3600, owner: { mid: 1, name: "千鸟录播" } },
      [newBv]: { bvid: newBv, title: "2022年06月01日0点场", pubdate: boundary / 1000 + 3600, duration: 3600, owner: { mid: 2, name: "保留录播" } },
    };
    const manifest = reconcile(lives, [], [], entries, views);
    expect(manifest.streams.map(s => s.id)).toEqual(["new"]);
    expect(manifest.streams[0]!.videos.map(v => v.bvid)).toEqual([newBv]);
    expect(manifest.works.map(w => w.title)).toEqual(["新游戏"]);
    expect(manifest.trackedUps).toEqual([{ uid: "2", name: "保留录播" }]);
    const oldReplay = { ...views[oldBv]!, bvid: oldBv };
    const oldOnly = reconcile([], [oldReplay], [], entries, views);
    expect(oldOnly.streams.some(s => s.videos.some(v => v.bvid === oldBv))).toBe(false);
    expect(oldOnly.works.some(w => w.title === "旧游戏")).toBe(false);
    expect(oldOnly.trackedUps.some(u => u.name === "千鸟录播")).toBe(false);
  });
  test("recording timestamps and dotted dates match sessions", () => {
    const start = Date.parse("2023-11-18T11:01:49Z");
    const lives = [{ liveId: "real", startDate: start, stopDate: start + 7200000, title: "运动时间" }];
    const bvid = "BV1bJZ4BqEEw";
    const entries = parseWatchOpus(article(heading("番剧"), para(word("作品")), para(video("1-5", `https://www.bilibili.com/video/${bvid}`))));
    const view = { bvid, title: "【明前奶绿录播】周末运动时间到！2023.11.18", pubdate: 1700400000, duration: 3600, owner: { mid: 94009831, name: "虚拟JK" }, pages: [{ page: 1, part: "录制-25034104-20231118-190149-820", duration: 3600 }] };
    const exact = reconcile(lives, [], [], entries, { [bvid]: view });
    expect(exact.streams.find(s => s.id === "real")!.videos[0]!.bvid).toBe(bvid);
    expect(exact.trackedUps).toContainEqual({ uid: "94009831", name: "虚拟JK" });
    const dotted = reconcile(lives, [], [], entries, { [bvid]: { ...view, pages: [] } });
    expect(dotted.streams.find(s => s.id === "real")!.videos[0]!.bvid).toBe(bvid);
  });
  test("unmatched dated opus video creates historical inferred stream", () => {
    const bvid = "BV1bJZ4BqEEw";
    const entries = parseWatchOpus(article(heading("番剧"), para(word("作品")), para(video("1-5", `https://www.bilibili.com/video/${bvid}`))));
    const view = { bvid, title: "直播 2022.8.14", pubdate: 1660500000, duration: 3600 };
    const manifest = reconcile([], [], [], entries, { [bvid]: view });
    expect(manifest.streams[0]!.id).toBe(`opus-backfill:2022-08-14-${bvid}`);
    expect(manifest.streams[0]!.videos[0]!.works[0]!.title).toBe("作品");
    expect(manifest.anomalies.some(a => a.type === "unmatched_opus")).toBe(false);
  });
  test("missing cached views preserve works and report broken BV", () => {
    const bvid = "BV1xN411g7JU";
    const entries = parseWatchOpus(article(heading("番剧"), para(word("作品")), para(video("1-5", `https://www.bilibili.com/video/${bvid}`))));
    const missing = { bvid, missing: true as const, code: -404 };
    const manifest = reconcile([], [], [], entries, { [bvid]: missing });
    expect(manifest.works.map(w => w.title)).toContain("作品");
    expect(manifest.anomalies).toContainEqual({ type: "broken_bvid", raw: bvid, detail: "作品: 1-5", workKey: "anime:作品" });
    expect(manifest.anomalies.some(a => a.type === "unmatched_opus")).toBe(false);
    const replay = { bvid, title: "2025年02月28日19点场 直播", pubdate: 0, duration: 3600 };
    const withReplay = reconcile([], [replay], [], entries, { [bvid]: missing });
    expect(withReplay.streams[0]!.videos[0]!.availability).toBe("broken");
    expect(withReplay.streams[0]!.videos[0]!.works).toHaveLength(1);
  });
  test("same-day title fallback and video metadata", () => {
    const t = Date.parse("2026-01-01T13:58:00Z");
    const lives = [{ liveId: "a", startDate: t, stopDate: t + 3600000, title: "什么画伯我说" }];
    const replay = { bvid: "BV1WivXBGEVm", title: "【直播回放】什么画伯我说 2026年01月01日20点场", pubdate: 0, duration: 3600, pic: "http://i0.hdslb.com/bfs/archive/example.jpg@300w.jpg" };
    const m = reconcile(lives, [replay], [], []);
    const resultVideo = m.streams.find(s => s.id === "a")!.videos[0]!;
    expect(resultVideo.bvid).toBe(replay.bvid);
    expect(resultVideo.uploaderUid).toBe("2132180406");
    expect(resultVideo.coverUrl).toBe("https://i0.hdslb.com/bfs/archive/example.jpg");
    expect(resultVideo.pages).toEqual([{ page: 1, part: replay.title, duration: 3600 }]);
    const entries = parseWatchOpus(article(heading("番剧"), para(word("作品")), para(video("1-5", `https://www.bilibili.com/video/${replay.bvid}`))));
    const view = { ...replay, pages: [{ page: 1, part: "上", duration: 20 }, { page: 2, part: "下", duration: 30 }] };
    const enriched = reconcile(lives, [replay], [], entries, { [replay.bvid]: view }).streams.find(s => s.id === "a")!.videos[0]!;
    expect(enriched.pages).toEqual(view.pages);
    expect(enriched.works[0]!.episodeEnd).toBe(5);
    expect(enriched.works[0]!.progressNote).toBe("1-5");
  });
  test("same title extends gap merge to twenty minutes", () => {
    expect(mergeLiveSessions([{ liveId: "a", startDate: 0, stopDate: 300000, title: "黑神话 悟空" }, { liveId: "b", startDate: 1400000, stopDate: 1800000, title: "黑神话悟空" }])).toHaveLength(1);
  });
  test("chooses matching title among adjacent candidates", () => {
    const t = Date.parse("2026-04-12T13:00:00Z");
    const lives = [{ liveId: "a", startDate: t - 2 * 3600000, stopDate: t - 10 * 60000, title: "看高达08MS" }, { liveId: "b", startDate: t + 60000, stopDate: t + 3 * 3600000, title: "气死了玩哀鸿" }];
    const replay = { bvid: "BV1bJZ4BqEEw", title: "2026年04月12日21点场 气死了玩哀鸿", pubdate: (t + 3 * 3600000) / 1000, duration: 3 * 3600 };
    const m = reconcile(lives, [replay], [], []);
    expect(m.streams.find(s => s.videos.length)?.id).toBe("b");
  });
  test("groups inferred same-title replay gaps", () => {
    const replays = [{ bvid: "BV1bJZ4BqEEw", title: "2025年02月28日19点场 大家都在看什么好东西？", pubdate: 0, duration: 3 * 3600 }, { bvid: "BV1zUArzrErw", title: "2025年02月28日23点场 大家都在看什么好东西？", pubdate: 0, duration: 3600 }];
    const m = reconcile([], replays, [], []);
    expect(m.streams).toHaveLength(1);
    expect(m.streams[0]!.videos.map(x => x.partIndex)).toEqual([1, 2]);
    expect((m.streams[0] as typeof m.streams[number] & { inferredFromReplay?: boolean }).inferredFromReplay).toBe(true);
  });
  test("merges ten-minute gaps", () => {
    expect(mergeLiveSessions([{ liveId: "1", startDate: 0, stopDate: 300000, title: "a" }, { liveId: "2", startDate: 900000, stopDate: 1200000, title: "b" }, { liveId: "3", startDate: 1800001, stopDate: 2100000, title: "c" }])).toHaveLength(2);
  });
  test("split replays and cross-domain entries share one stream", () => {
    const start = Date.parse("2024-01-01T11:00:00Z");
    const lives = [{ liveId: "1", startDate: start, stopDate: start + 4 * 3600000, title: "直播" }, { liveId: "2", startDate: start + 4 * 3600000 + 300000, stopDate: start + 7 * 3600000, title: "直播" }];
    const replays = [{ bvid: "BV1bJZ4BqEEw", title: "2024年01月01日19点场", pubdate: 0, duration: 0 }, { bvid: "BV1zUArzrErw", title: "2024年01月01日23点场", pubdate: 0, duration: 0 }];
    const watch = parseWatchOpus(article(heading("电影"), para(word("电影A")), para(video("完结", `https://www.bilibili.com/video/${replays[0]!.bvid}`))));
    const game = parseGameOpus(article(heading("游戏"), para(word("游戏A"), video("day1", `https://www.bilibili.com/video/${replays[0]!.bvid}`))));
    const manifest = reconcile(lives, replays, [], [...watch, ...game]);
    expect(manifest.streams).toHaveLength(1);
    expect(manifest.streams[0]!.videos.map(v => v.partIndex)).toEqual([1, 2]);
    expect(manifest.streams[0]!.videos[0]!.works).toHaveLength(2);
  });
});
