import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { CoverBadge } from "../src/web/components/domain/CoverBadge";
import {
  BrokenRecordingsDisclosure,
  ClipCard,
  RecordingJumpButton,
  RecordingMissingNotice,
  RecordingSourceRow,
  WorkCard,
  WorkCompactRow,
  type ClipCardData,
  type RecordingSourceData,
  type WorkCardData,
} from "../src/web/components/domain";

const render = (element: ReactElement) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, element));

const work: WorkCardData = {
  id: "work-1",
  slug: "my-work",
  title: "测试作品",
  category: "anime",
  coverUrl: "https://example.com/cover.jpg",
  posterUrl: null,
  status: "in_progress",
  currentEpisode: 3,
  totalEpisodes: 12,
  streamCount: 4,
  activeVideoStreamCount: 1,
};

const video: RecordingSourceData = {
  id: "video-1",
  bvid: "BV1xx411c7mD",
  title: "录播标题",
  uploaderName: "测试UP",
  availability: "active",
  pages: [{}, {}, {}],
};

const clip: ClipCardData = {
  id: "clip-1",
  bvid: "BV1xx411c7mD",
  title: "切片标题",
  uploaderName: "测试UP",
  coverUrl: "https://example.com/clip.jpg",
  durationSec: 65,
  pubDate: "2025-02-03T12:34:56Z",
};

describe("domain components", () => {
  it.each([
    [{}, "default", false, false, false],
    [{ tone: "live" as const }, "live", true, false, false],
    [{ tone: "muted" as const }, "muted", false, true, false],
    [{ mono: true }, "default", false, false, true],
  ] as const)("renders cover badge variants %#", (props, tone, dot, muted, mono) => {
    const markup = render(createElement(CoverBadge, props, "角标"));
    expect(markup).toContain('data-slot="cover-badge"');
    expect(markup).toContain(`data-tone="${tone}"`);
    expect(markup).toContain("ui-cover-badge");
    expect(markup).toContain("tabular-nums");
    expect(markup.includes("ui-cover-badge-dot")).toBe(dot);
    expect(markup.includes("ui-cover-badge-muted")).toBe(muted);
    expect(markup.includes("font-mono")).toBe(mono);
    expect(markup).toContain("角标");
  });

  it("renders a warning cover badge", () => {
    const markup = render(createElement(CoverBadge, { tone: "warn" }, "警示"));
    expect(markup).toContain('data-tone="warn"');
    expect(markup).toContain("ui-cover-badge-warn");
    expect(markup).not.toContain("ui-cover-badge-dot");
  });

  it("uses the live dot only when no icon is provided", () => {
    const dot = render(createElement(CoverBadge, { tone: "live" }, "直播"));
    const icon = render(createElement(CoverBadge, {
      tone: "live",
      icon: createElement("svg", { "aria-hidden": true }),
    }, "直播"));
    expect(dot).toContain("ui-cover-badge-live");
    expect(dot).toContain("ui-cover-badge-dot");
    expect(icon).toContain("ui-cover-badge-live");
    expect(icon).toContain("<svg");
    expect(icon).not.toContain("ui-cover-badge-dot");
  });

  const seriesWork: WorkCardData = {
    ...work,
    category: "series",
    currentEpisode: 18,
    totalEpisodes: 76,
    streamCount: 6,
  };

  it("renders the in-progress badge and progress without duplicating metadata", () => {
    const markup = render(createElement(WorkCard, { work: seriesWork }));
    expect(markup).toContain('href="/works/my-work"');
    expect(markup).toContain("测试作品");
    expect(markup).toContain("剧集 · 6 场");
    expect(markup).not.toContain("已看 18/76 集");
    expect(markup).toContain("tabular-nums");
    expect(markup).toMatch(/<img[^>]*referrerPolicy="no-referrer"/i);
    expect(markup).not.toContain("暂缺录播");
    expect(markup).toMatch(/absolute right-2 z-20 bottom-2\.5"><span[^>]*class="[^"]*ui-cover-badge-live[^"]*"[^>]*><svg[^>]*>.*<\/svg>正在看 · 18\/76<\/span>/);
    expect(markup).not.toContain("ui-cover-badge-dot");
    expect(markup).toMatch(/class="ui-cover-progress-fill h-full" style="width:24%"/);
    expect(markup).toContain("absolute inset-x-0 bottom-0 z-20 h-0.5");
  });

  it("renders completed on the cover with a full progress bar only", () => {
    const markup = render(createElement(WorkCard, {
      work: { ...seriesWork, status: "completed" },
    }));
    expect(markup).toMatch(/absolute right-2 z-20 bottom-2\.5"><span[^>]*class="[^"]*ui-cover-badge[^"]*"[^>]*><svg[^>]*>.*<\/svg>已看完<\/span>/);
    expect(markup).toMatch(/class="ui-cover-progress-fill h-full" style="width:100%"/);
    expect(markup).toContain("剧集 · 6 场");
    expect(markup.match(/已看完/g)).toHaveLength(1);
  });

  it("renders a muted paused badge on the cover", () => {
    const markup = render(createElement(WorkCard, {
      work: { ...seriesWork, status: "paused", currentEpisode: null, totalEpisodes: null },
    }));
    expect(markup).toMatch(/absolute right-2 z-20 bottom-2"><span[^>]*class="[^"]*ui-cover-badge-muted[^"]*"[^>]*><svg[^>]*>.*<\/svg>断章中<\/span>/);
  });

  it.each([
    [{}, "正在看 · 18/76", "muted"],
    [{ currentEpisode: 18, totalEpisodes: null }, "正在看 · 第 18 集", "muted"],
    [{ currentEpisode: null, totalEpisodes: null }, "正在看", "muted"],
    [{ status: "completed" as const }, "已看完", "default"],
    [{ status: "paused" as const }, "断章中 · 18/76", "muted"],
    [{ status: "paused" as const, totalEpisodes: null }, "断章中 · 第 18 集", "muted"],
    [{ status: "paused" as const, currentEpisode: null, totalEpisodes: null }, "断章中", "muted"],
  ])("shows a warning and the work status when recordings are missing %#", (changes, label, tone) => {
    const markup = render(createElement(WorkCard, {
      work: { ...seriesWork, ...changes, activeVideoStreamCount: 0 },
    }));
    expect(markup).toMatch(/absolute top-2 right-2 z-20"><span[^>]*class="[^"]*ui-cover-badge-warn[^"]*"[^>]*>.*暂缺录播<\/span>/);
    expect(markup).toContain(`absolute right-2 z-20 bottom-2"><span data-slot="cover-badge" data-tone="${tone}"`);
    expect(markup).toContain(`>${label}</span>`);
    expect(markup).not.toContain("ui-cover-badge-dot");
    expect(markup).not.toContain("ui-cover-progress-fill");
    expect(markup).toContain(">剧集 · 6 场</p>");
    expect(markup).not.toContain("已看 18/76 集");
    expect(markup.match(/暂缺录播/g)).toHaveLength(1);
    expect(markup.split(label)).toHaveLength(2);
  });

  it("renders interactive and non-interactive compact rows", () => {
    const linked = render(createElement(WorkCompactRow, { work, to: "/works/my-work" }));
    expect(linked).toMatch(/^<a [^>]*href="\/works\/my-work"/);
    const plain = render(createElement(WorkCompactRow, {
      work,
      trailing: createElement("span", null, "尾部内容"),
    }));
    expect(plain).toMatch(/^<div/);
    expect(plain).not.toContain("<a ");
    expect(plain).toContain("尾部内容");
  });

  it.each([1, 2, 3, 4] as const)("uses the expected external link and variant for jump level %i", (level) => {
    const markup = render(createElement(RecordingJumpButton, {
      action: { href: "https://www.bilibili.com/video/BV1xx411c7mD", label: "跳转", level },
    }));
    expect(markup).toContain('href="https://www.bilibili.com/video/BV1xx411c7mD"');
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).toContain(level === 4 ? "border-line bg-surface text-ink" : "border-accent bg-accent text-accent-ink");
    expect(markup).not.toContain(level === 4 ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface text-ink");
  });

  it.each([
    ["pill", "broken", "本场录播已失效", "span"],
    ["pill", "missing", "本场暂缺 B 站录播", "span"],
    ["banner", "broken", "本场录播均已失效。", "div"],
    ["banner", "missing", "本场暂无可用 B 站录播。", "div"],
  ] as const)("renders %s notice for %s with default and custom labels", (variant, reason, label, tag) => {
    const markup = render(createElement(RecordingMissingNotice, { variant, reason }));
    expect(markup).toMatch(new RegExp(`^<${tag}[ >]`));
    expect(markup).toContain(label);
    const custom = render(createElement(RecordingMissingNotice, { variant, reason, label: "自定义提示" }));
    expect(custom).toContain("自定义提示");
    expect(custom).not.toContain(label);
  });

  it("renders active recording details and only shows a multi-page count", () => {
    const markup = render(createElement(RecordingSourceRow, { video }));
    expect(markup).toContain("录播标题");
    expect(markup).toContain("测试UP");
    expect(markup).toContain("共 3P");
    expect(markup).toMatch(/<a [^>]*rel="noopener noreferrer"/);
    const single = render(createElement(RecordingSourceRow, { video: { ...video, pages: [{}] } }));
    expect(single).not.toContain("共 1P");
    expect(single).not.toMatch(/共 \d+P/);
  });

  it("renders broken recording details and the original link", () => {
    const markup = render(createElement(RecordingSourceRow, { video: { ...video, availability: "broken" } }));
    expect(markup).toContain("line-through");
    expect(markup).toContain("已失效");
    expect(markup).toContain("查看原稿链接");
    expect(markup).toMatch(/<a [^>]*rel="noopener noreferrer"/);
  });

  it("renders empty, expanded and collapsed broken recordings disclosures", () => {
    expect(render(createElement(BrokenRecordingsDisclosure, { videos: [] }))).toBe("");
    const videos: RecordingSourceData[] = [{ ...video, availability: "broken" }];
    const open = render(createElement(BrokenRecordingsDisclosure, { videos, defaultOpen: true }));
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain("<ul");
    expect(open).toContain("录播标题");
    expect(open).toContain("已失效");
    const closed = render(createElement(BrokenRecordingsDisclosure, { videos, defaultOpen: false }));
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).toContain("展开已失效录播（1）");
    expect(closed).not.toContain("<ul");
    expect(closed).not.toContain("录播标题");
  });

  it.each([[65, "01:05"], [3661, "01:01:01"]] as const)("renders duration %i as %s", (durationSec, label) => {
    const markup = render(createElement(ClipCard, { clip: { ...clip, durationSec } }));
    expect(markup).toContain(`>${label}</span>`);
    expect(markup).toContain("absolute right-2 z-20 bottom-2");
    expect(markup).toMatch(/class="[^"]*ui-cover-badge[^"]*font-mono[^"]*"/);
  });

  it.each([0, null])("does not render a duration badge for %s", (durationSec) => {
    const markup = render(createElement(ClipCard, { clip: { ...clip, durationSec } }));
    expect(markup).not.toContain("ui-cover-badge");
  });

  it("renders clip date, secure whole-card link and cover image", () => {
    const markup = render(createElement(ClipCard, { clip, showPubDate: true }));
    expect(markup).toMatch(/^<a [^>]*href="https:\/\/www\.bilibili\.com\/video\/BV1xx411c7mD"/);
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).toMatch(/<img[^>]*referrerPolicy="no-referrer"/i);
    expect(markup).toContain("2025-02-03");
    expect(markup).not.toContain("12:34:56");
    expect(render(createElement(ClipCard, { clip, showPubDate: false }))).not.toContain("2025-02-03");
  });
});
