import { createElement, Fragment, type ComponentProps, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, mock } from "bun:test";
import { CLIPS_ENABLED } from "../src/shared/features";
import type { PublicStreamDetailDto, PublicWorkDetailDto, PublicWorkStreamEntryDto, StreamDetailDto, StreamVideoDto, WorkAnchor, WorkDto } from "../src/shared/types";
import type { ClipCardData, RecordingSourceData, WorkCardData } from "../src/web/components/domain";
const dialogSsr = { inlinePortal: false };
const actualDialog = await import("@radix-ui/react-dialog");
const ActualPortal = actualDialog.Portal;
mock.module("@radix-ui/react-dialog", () => ({
  ...actualDialog,
  Portal: (props: ComponentProps<typeof actualDialog.Portal>) => dialogSsr.inlinePortal
    ? createElement(Fragment, null, props.children)
    : createElement(ActualPortal, props),
}));
const { resolveWorkAnchorAction } = await import("../src/web/api/public");
const { CoverMedia } = await import("../src/web/components/CoverMedia");
const { extractTitleMonogram, resolveTitlePatternVariant } = await import("../src/web/components/TitleCoverArtwork");
const { CoverBadge } = await import("../src/web/components/domain/CoverBadge");
const { ClipRow, ClipRowSkeleton } = await import("../src/web/components/domain/ClipCard");
const { BiliUserCard, BiliUserChip, BiliUserRow, resolveUserProfileUrl } = await import("../src/web/components/domain/BiliUser");
const { AdminPageHeader } = await import("../src/web/components/admin/AdminPageHeader");
const { AdminStateView } = await import("../src/web/components/admin/AdminStateView");
const { AdminConfirmDialog } = await import("../src/web/components/admin/AdminConfirmDialog");
const { AdminWorkCard } = await import("../src/web/components/admin/AdminWorkCard");
const { InboxStreamRow } = await import("../src/web/components/admin/InboxStreamRow");
const { InboxClipRow } = await import("../src/web/components/admin/InboxClipRow");
const { InboxVideoRow } = await import("../src/web/components/admin/InboxVideoRow");
const { StateView } = await import("../src/web/components/domain/StateView");
const { StreamRowSkeleton, WatchlistRowSkeleton } = await import("../src/web/components/domain/Skeletons");
const { StreamDetailDialog } = await import("../src/web/components/domain/StreamDetailDialog");
const { WorkDetailHeaderSummary, WorkDetailStreamsAndClips } = await import("../src/web/components/domain/WorkDetailSections");
const { filterLookupCandidatesByCategory, inferEpisodeEndFromRange, resolveLookupCandidateInitialCategory } = await import("../src/web/pages/admin/adminUtils");
const { WorksPage } = await import("../src/web/pages/WorksPage");
const { WorkPosterThumb } = await import("../src/web/pages/admin/WorkPosterThumb");
const { WorkDetailPage } = await import("../src/web/pages/WorkDetailPage");
const { BrokenRecordingsDisclosure, ClipCard, ClipCollectionPanel, FeedbackDialog, RecordingCard, RecordingCardSkeleton, RecordingJumpButton, RecordingMissingNotice, RecordingSourceRow, WatchlistRow, WorkCard, WorkDetailDialog, WorkCompactRow, groupWorksByFirstYear, WorkYearGrid } = await import("../src/web/components/domain");
const { UploaderAvatar } = await import("../src/web/components/UploaderAvatar");

const render = (element: ReactElement) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, element));

const coverSkeletons = (markup: string) =>
  markup.match(/<div\b[^>]*data-slot="skeleton"[^>]*\baspect-video\b[^>]*>/g) ?? [];

const work: WorkCardData = {
  id: "work-1",
  slug: "my-work",
  title: "测试作品",
  category: "anime",
  isCommentary: false,
  coverUrl: "https://example.com/cover.jpg",
  posterUrl: null,
  status: "in_progress",
  currentEpisode: 3,
  totalEpisodes: 12,
  streamCount: 4,
  activeVideoStreamCount: 1,
};

describe("CoverMedia pointer and orientation behavior", () => {
  it("does not intercept pointer events in the default landscape layout", () => {
    const markup = render(createElement(CoverMedia, { coverUrl: work.coverUrl }));
    expect(markup).toMatch(/data-slot="cover-media"[^>]*class="[^"]*pointer-events-none[^"]*aspect-video/);
    expect(markup).toMatch(/<img[^>]*class="[^"]*pointer-events-none/);
  });

  it("center-crops the landscape cover when a portrait is missing", () => {
    const markup = render(createElement(CoverMedia, { orientation: "portrait", coverUrl: work.coverUrl }));
    expect(markup).toContain(work.coverUrl!);
    expect(markup).toContain("aspect-[2/3]");
    expect(markup).toContain("object-cover object-center");
    expect(markup).not.toContain("blur-md");
  });

  it("keeps the stretched link and admin actions with a poster-only cover", () => {
    const markup = render(createElement(WorkCard, {
      work: { ...work, coverUrl: null, posterUrl: "https://example.com/poster.jpg" },
      adminActions: createElement("button", null, "编辑"),
    }));
    expect(markup).toMatch(/data-slot="cover-media"[^>]*class="[^"]*pointer-events-none/);
    expect(markup).toContain("after:absolute after:inset-0 after:z-0");
    expect(markup).toMatch(/class="relative z-10[^"]*"><button>编辑<\/button>/);
    expect(markup).toContain('href="/works/my-work"');
  });
});

describe("Title cover fallbacks", () => {
  it("renders the landscape title artwork by default when both images are missing", () => {
    const markup = render(createElement(CoverMedia, {
      coverUrl: null, posterUrl: null, title: "无图测试作品", fallbackLabel: "动画",
    }));

    expect(markup).toMatch(/data-slot="title-cover-artwork"[^>]*data-orientation="landscape"/);
    expect(markup).toContain("ui-title-cover-landscape ");
    expect(markup).not.toContain("ui-title-cover-portrait ");
    expect(markup).toContain(">无图测试作品</span>");
    expect(markup).toContain(">动画</span>");
  });

  it("renders a distinct 2:3 portrait title layout when images are missing", () => {
    const markup = render(createElement(CoverMedia, {
      orientation: "portrait", title: "竖版测试作品",
    }));

    expect(markup).toMatch(/data-slot="cover-media"[^>]*class="[^"]*aspect-\[2\/3\]/);
    expect(markup).toMatch(/data-slot="title-cover-artwork"[^>]*data-orientation="portrait"/);
    expect(markup).toContain("ui-title-cover-portrait ");
    expect(markup).not.toContain("ui-title-cover-landscape ");
    expect(markup).toContain(">竖版测试作品</span>");
  });

  it("renders the portrait title artwork through WorkPosterThumb when images are missing", () => {
    const markup = render(createElement(WorkPosterThumb, {
      orientation: "portrait", title: "后台海报测试作品", categoryLabel: "游戏",
    }));

    expect(markup).toMatch(/data-slot="cover-media"[^>]*class="[^"]*aspect-\[2\/3\]/);
    expect(markup).toMatch(/data-slot="title-cover-artwork"[^>]*data-orientation="portrait"/);
    expect(markup).toContain(">后台海报测试作品</span>");
    expect(markup).toContain(">游戏</span>");
  });

  it.each([
    { name: "omitted", props: {} },
    { name: "empty", props: { title: "" } },
    { name: "whitespace-only", props: { title: "   " } },
  ])("renders the film placeholder when images are missing and the title is $name", ({ props }) => {
    const markup = render(createElement(CoverMedia, { ...props, fallbackLabel: "无封面" }));

    expect(markup).not.toContain('data-slot="title-cover-artwork"');
    expect(markup).toMatch(/<svg\b[^>]*class="[^"]*\blucide-film\b/);
    expect(markup).toContain(">无封面</span>");
  });

  it("skips leading punctuation and uppercases a lowercase ASCII monogram", () => {
    expect(extractTitleMonogram("  《「【([alpha")).toBe("A");
    expect(extractTitleMonogram("【明前奶绿】")).toBe("明");
    expect(extractTitleMonogram("(2026)")).toBe("2");
  });

  it("assigns a stable pattern index from 0 to 3 to each title", () => {
    const variants = ["a", "b", "c", "d", "无图测试作品"].map((title) => {
      const variant = resolveTitlePatternVariant(title);
      expect([0, 1, 2, 3]).toContain(variant);
      expect(resolveTitlePatternVariant(title)).toBe(variant);
      return variant;
    });

    expect(new Set(variants).size).toBeGreaterThan(1);
  });
});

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

const primaryVideo: StreamVideoDto = {
  id: "primary", streamId: "stream-1", bvid: "BV1xx411c7mD",
  title: "主录播", uploaderName: "主录播员", uploaderUid: null, coverUrl: null,
  partIndex: null, partLabel: null,
  availability: "active", pages: [], workAnchors: {}, chapterNotes: null,
  lastCheckedAt: null, createdAt: "", updatedAt: "",
};
const backupVideo: StreamVideoDto = { ...primaryVideo, id: "backup", title: "备用录播", uploaderName: "备用录播员" };
const brokenVideo: StreamVideoDto = { ...primaryVideo, id: "broken", title: "失效录播", availability: "broken" };
const watchlistEntry: PublicWorkStreamEntryDto = {
  streamId: "stream-1", streamDate: "2026-04-12", startTime: "20:00",
  durationSec: 7200, title: "一起看", quickTags: [], episodeEnd: 18,
  progressNote: "EP17-18 滴血验亲", videos: [primaryVideo, backupVideo, brokenVideo],
  primaryVideo, primaryAnchor: { level: 3, page: 1, startSec: 860 },
  hasActiveVideo: true,
};

const workDetail: PublicWorkDetailDto = {
  work: {
    ...work, aliases: [], progressSummary: null, externalRef: null,
    createdAt: "", updatedAt: "", firstStreamDate: null, latestStreamDate: null, clipCount: 1,
  },
  streams: [watchlistEntry],
  clips: [{
    ...clip, workId: work.id, streamId: null, uploaderUid: null,
    availability: "active", createdAt: "", updatedAt: "",
  }],
};

describe("WorkYearGrid & groupWorksByFirstYear", () => {
  const makeWork = (id: string, firstStreamDate: string | null) => ({
    ...workDetail.work, id, firstStreamDate,
  });
  const items = [
    makeWork("first", "2026-01-02"),
    makeWork("unlinked", null),
    makeWork("older", "2025-03-04"),
    makeWork("second", "2026-05-06"),
    makeWork("invalid", "2026-1-01"),
  ];

  it("groups by first stream year in input order, with unlinked works last", () => {
    const groups = groupWorksByFirstYear(items);
    expect(groups.map(({ key, label, items: works }) => ({
      key, label, ids: works.map(({ id }) => id),
    }))).toEqual([
      { key: "2026", label: "2026 年", ids: ["first", "second"] },
      { key: "2025", label: "2025 年", ids: ["older"] },
      { key: "unlinked", label: "未关联场次", ids: ["unlinked", "invalid"] },
    ]);
  });

  it("renders headings without counts and assigns global card indexes", () => {
    const calls: Array<[string, number]> = [];
    const markup = render(createElement(WorkYearGrid, {
      items,
      ariaLabel: "作品",
      renderCard: (item, index) => {
        calls.push([item.id, index]);
        return createElement("div", { key: item.id }, item.id);
      },
    }));

    expect(markup).toContain(">2026 年</h2>");
    expect(markup).toContain(">未关联场次</h2>");
    expect(markup).not.toMatch(/<header\b[^>]*>.*?<(?:span|sup)\b/);
    expect(markup).toContain("lg:grid-cols-4");
    expect(calls).toEqual([
      ["first", 0], ["second", 1], ["older", 2], ["unlinked", 3], ["invalid", 4],
    ]);
  });
});

function renderWorkDialog(props: Partial<ComponentProps<typeof WorkDetailDialog>> = {}) {
  dialogSsr.inlinePortal = true;
  try {
    return render(createElement(WorkDetailDialog, {
      open: true, onOpenChange: () => {}, detail: workDetail, ...props,
    }));
  } finally {
    dialogSsr.inlinePortal = false;
  }
}

describe("WorkDetailDialog", () => {
  it("renders a complete watch work with progress, recordings and a standalone link", () => {
    const markup = renderWorkDialog();
    expect(markup).toContain(work.title);
    expect(markup).toContain("番剧");
    expect(markup).toContain("正在看");
    expect(markup).toContain("已看 3/12 集");
    expect(markup).toMatch(/role="progressbar"[^>]*aria-valuenow="25"/);
    if (CLIPS_ENABLED) {
      expect(markup).toContain('role="tablist"');
      expect(markup).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*><span>录播清单<\/span><\/button>/);
      expect(markup).toMatch(/role="tab"[^>]*aria-selected="false"[^>]*>.*?相关切片.*?>1<\/span>/);
    } else {
      expect(markup).not.toContain('role="tablist"');
      expect(markup).not.toContain("相关切片");
      expect(markup).toMatch(/<h3\b[^>]*>录播清单<\/h3>/);
      expect(markup).toContain(">1 场</span>");
    }
    expect(markup).toMatch(/<div class="grid grid-cols-1 md:grid-cols-2 [^"]+"><article\b[^>]*data-slot="recording-card"[^>]*data-layout="horizontal"/);
    expect(markup).toContain(watchlistEntry.progressNote);
    expect(markup).not.toContain(clip.title);
    expect(markup).toContain('href="/works/my-work"');
  });

  it("handles defaultTab=clips according to CLIPS_ENABLED", () => {
    const markup = renderWorkDialog({ defaultTab: "clips" });
    if (CLIPS_ENABLED) {
      expect(markup).toContain("相关切片（自动收录）");
      expect(markup).toContain(clip.title);
      expect(markup).toContain(`href="https://www.bilibili.com/video/${clip.bvid}"`);
    } else {
      expect(markup).not.toContain('role="tablist"');
      expect(markup).not.toContain("相关切片");
      expect(markup).not.toContain(clip.title);
      expect(markup).toContain(watchlistEntry.progressNote);
    }
  });

  it("handles empty clips without leaving a dangling single tab", () => {
    const markup = renderWorkDialog({ detail: { ...workDetail, clips: [] } });
    expect(markup).toContain("录播清单");
    expect(markup).not.toContain(">0</span>");
    const clipsMarkup = renderWorkDialog({ detail: { ...workDetail, clips: [] }, defaultTab: "clips" });
    if (CLIPS_ENABLED) {
      expect(markup).toContain('role="tablist"');
      expect(clipsMarkup).toContain("暂无相关切片记录。");
    } else {
      expect(markup).not.toContain('role="tablist"');
      expect(clipsMarkup).not.toContain("暂无相关切片记录。");
      expect(clipsMarkup).toContain(watchlistEntry.progressNote);
    }
  });

  it("initially renders 16 recordings and links to the standalone page", () => {
    const streams = Array.from({ length: 18 }, (_, index) => ({
      ...watchlistEntry, streamId: `stream-${index}`, title: `录播条目-${index}-结束`,
    }));
    const markup = renderWorkDialog({ detail: { ...workDetail, streams } });
    for (let index = 0; index < 18; index++) {
      expect(markup.includes(`录播条目-${index}-结束`)).toBe(index < 16);
    }
    expect(markup).toContain("展开更多（剩余 2 场）");
    expect(markup).toMatch(/<a[^>]*href="\/works\/my-work"[^>]*>.*?在独立页查看全部/);
  });

  it("renders game play records and summary without episode progress", () => {
    const markup = renderWorkDialog({
      detail: { ...workDetail, work: { ...workDetail.work, category: "game", progressSummary: "探索新地图" } },
    });
    if (CLIPS_ENABLED) {
      expect(markup).toMatch(/<span>游玩记录<\/span><\/button>/);
    } else {
      expect(markup).toMatch(/<h3\b[^>]*>游玩记录<\/h3>/);
      expect(markup).not.toContain('role="tablist"');
    }
    expect(markup).toContain("探索新地图");
    expect(markup).not.toContain('role="progressbar"');
  });

  it("keeps the preview title and renders four horizontal skeletons in a two-column grid while loading", () => {
    const markup = renderWorkDialog({ detail: null, previewWork: work, loading: true });
    expect(markup).toContain(work.title);
    expect(markup).toContain("正在加载作品详情");
    expect(markup).toMatch(/<div class="grid grid-cols-1 md:grid-cols-2 [^"]+"><div aria-hidden="true"/);
    expect(coverSkeletons(markup).filter((tag) => tag.includes(" w-28 sm:w-32 "))).toHaveLength(4);
    expect(markup).not.toContain('data-slot="recording-card"');
  });

  it("renders an error and retry button", () => {
    const markup = renderWorkDialog({ detail: null, error: "网络请求失败", onRetry: () => {} });
    expect(markup).toContain("网络请求失败");
    expect(markup).toMatch(/<button[^>]*>.*重试.*<\/button>/);
  });

  it("does not render a stale preview when the work is missing", () => {
    const markup = renderWorkDialog({ detail: null, previewWork: work, notFound: true });
    expect(markup).toContain("未找到该作品档案。");
    expect(markup).not.toContain(work.title);
  });
});

describe("WorkDetailStreamsAndClips", () => {
  it("only displays a warning for partially missing recordings in the header", () => {
    const partial = render(createElement(WorkDetailHeaderSummary, { work: workDetail.work, clipCount: 1 }));
    expect(partial).toContain("其中 3 场暂缺可用录播");
    expect(partial).not.toContain("场记录");
    expect(partial).not.toContain("场有可用录播");
    expect(partial).not.toContain("条相关切片");
    for (const activeVideoStreamCount of [0, workDetail.work.streamCount]) {
      const markup = render(createElement(WorkDetailHeaderSummary, {
        work: { ...workDetail.work, activeVideoStreamCount },
      }));
      expect(markup).not.toContain("场暂缺可用录播");
    }
  });
  it("renders vertical recording cards in the responsive four-column page grid", () => {
    const markup = render(createElement(WorkDetailStreamsAndClips, { detail: workDetail, variant: "page" }));
    expect(markup).toMatch(/<div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 [^"]+"><article\b[^>]*data-slot="recording-card"[^>]*data-layout="vertical"/);
    expect(markup).toContain(`aria-label="前往 B 站观看：${watchlistEntry.title}（14:20）"`);
  });

  it("initially renders 32 recordings in the page variant", () => {
    const streams = Array.from({ length: 34 }, (_, index) => ({
      ...watchlistEntry, streamId: `stream-${index}`, title: `录播条目-${index}-结束`,
    }));
    const markup = render(createElement(WorkDetailStreamsAndClips, {
      detail: { ...workDetail, streams }, variant: "page",
    }));
    expect(markup.match(/data-slot="recording-card"/g)).toHaveLength(32);
    expect(markup).toContain("录播条目-31-结束");
    expect(markup).not.toContain("录播条目-32-结束");
    expect(markup).toContain("展开更多（剩余 2 场）");
  });
});

describe("WorkDetailPage", () => {
  it("renders eight vertical recording skeletons in the four-column grid on the initial route render", () => {
    const markup = renderToStaticMarkup(createElement(
      MemoryRouter,
      { initialEntries: ["/works/my-work"] },
      createElement(Routes, null, createElement(Route, {
        path: "/works/:slug",
        element: createElement(WorkDetailPage),
      })),
    ));
    expect(markup).toContain('aria-label="正在加载作品详情"');
    expect(markup).toMatch(/<div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 [^"]+"><div aria-hidden="true"/);
    const recordingCovers = coverSkeletons(markup).filter((tag) => tag.includes(" w-full aspect-video ") && tag.includes(" border-b "));
    expect(recordingCovers).toHaveLength(8);
    expect(markup).not.toContain('data-slot="recording-card"');
  });
});

describe("ClipCollectionPanel", () => {
  const makeClips = (count: number) => Array.from({ length: count }, (_, index) => ({
    ...workDetail.clips[0], id: `clip-${index}`, title: `切片条目-${index}-结束`,
    uploaderName: index % 2 ? "UP甲" : "UP乙",
  }));

  it("renders all small collections without search or sorting", () => {
    const markup = render(createElement(ClipCollectionPanel, { clips: makeClips(10), scopeKey: "small" }));
    expect(markup).not.toContain('aria-label="搜索切片"');
    expect(markup).not.toContain("最新优先");
    for (let index = 0; index < 10; index++) {
      expect(markup).toContain(`切片条目-${index}-结束`);
    }
  });

  it("shows filtering, sorting and the first twelve clips for larger collections", () => {
    const markup = render(createElement(ClipCollectionPanel, { clips: makeClips(15), scopeKey: "large" }));
    expect(markup).toContain('aria-label="搜索切片"');
    expect(markup).toContain('aria-label="按切片 UP 主筛选"');
    expect(markup).toContain("最新优先");
    for (let index = 0; index < 15; index++) {
      expect(markup.includes(`切片条目-${index}-结束`)).toBe(index < 12);
    }
    expect(markup).toContain("加载更多（剩余 3 条）");
  });
});

const { StreamTimelineCard } = await import("../src/web/components/domain/StreamTimelineCard");

describe("StreamTimelineCard cover priority", () => {
  const liveCoverUrl = "https://example.com/live-cover.jpg";
  const firstVideoCoverUrl = "https://example.com/recording-cover.jpg";
  type Stream = ComponentProps<typeof StreamTimelineCard>["stream"];
  const stream: Stream = {
    id: "stream-1",
    streamDate: "2026-04-12",
    startTime: null,
    durationSec: null,
    title: "测试直播",
    quickTags: [],
    externalLiveId: null,
    status: "published",
    createdAt: "",
    updatedAt: "",
    works: [],
    activeVideoCount: 1,
    totalVideoCount: 1,
    clipCount: 0,
    firstVideoCoverUrl,
    allActiveVideosIncomplete: false,
  };
  const renderCard = (overrides: Partial<Stream>) =>
    render(createElement(StreamTimelineCard, { stream: { ...stream, ...overrides }, onOpenDetail: () => {} }));

  it("prefers the live cover over the recording cover without linked works", () => {
    const markup = renderCard({ liveCoverUrl: ` ${liveCoverUrl} ` });
    expect(markup).toContain(`src="${liveCoverUrl}"`);
    expect(markup).not.toContain(firstVideoCoverUrl);
  });

  it("falls back to the recording cover when the live cover is blank or omitted", () => {
    expect(renderCard({ liveCoverUrl: " " })).toContain(`src="${firstVideoCoverUrl}"`);
    expect(renderCard({})).toContain(`src="${firstVideoCoverUrl}"`);
  });

  it("prefers the linked work landscape cover over live and recording covers", () => {
    const markup = renderCard({
      liveCoverUrl,
      works: [{ ...work, episodeEnd: null, progressNote: null }],
    });
    expect(markup).toContain(`src="${work.coverUrl}"`);
    expect(markup).not.toContain(liveCoverUrl);
    expect(markup).not.toContain(firstVideoCoverUrl);
  });
});

describe("StreamDetailDialog tabs and chapter preview", () => {
  const streamDetail: PublicStreamDetailDto = {
    id: watchlistEntry.streamId, title: watchlistEntry.title,
    streamDate: watchlistEntry.streamDate, startTime: watchlistEntry.startTime,
    durationSec: watchlistEntry.durationSec, quickTags: [], externalLiveId: null,
    status: "published", createdAt: "", updatedAt: "",
    works: [], videos: [primaryVideo], clips: [],
  };
  function renderStreamDialog(props: Partial<ComponentProps<typeof StreamDetailDialog>> = {}) {
    dialogSsr.inlinePortal = true;
    try {
      return render(createElement(StreamDetailDialog, {
        open: true, onOpenChange: () => {}, detail: streamDetail, ...props,
      }));
    } finally {
      dialogSsr.inlinePortal = false;
    }
  }

  it("handles empty clips and omits the tablist when CLIPS_ENABLED is false", () => {
    const markup = renderStreamDialog();
    expect(markup).not.toContain("条可用");
    expect(markup).not.toContain("条已失效");
    const clipsMarkup = renderStreamDialog({ defaultTab: "clips" });
    if (CLIPS_ENABLED) {
      expect(markup).toContain('role="tablist"');
      const tabs = markup.match(/<button\b[^>]*\brole="tab"[^>]*>[\s\S]*?<\/button>/g) ?? [];
      expect(tabs).toHaveLength(2);
      expect(tabs[0]).toContain("<span>完整录播</span>");
      expect(tabs[1]).toContain("<span>相关切片</span>");
      expect(tabs[1]).not.toContain(">0</span>");
      expect(clipsMarkup).toContain("暂无相关切片记录。");
    } else {
      expect(markup).not.toContain('role="tablist"');
      expect(markup).not.toContain("相关切片");
      expect(markup).toMatch(/<section\b[^>]*\baria-label="完整录播"/);
      expect(clipsMarkup).not.toContain("暂无相关切片记录。");
      expect(clipsMarkup).toMatch(/<section\b[^>]*\baria-label="完整录播"/);
    }
  });

  it("shows recordings directly and falls back from defaultTab=clips when CLIPS_ENABLED is false", () => {
    const detail = { ...streamDetail, clips: workDetail.clips };
    const markup = renderStreamDialog({ detail });
    expect(markup).toMatch(/<section\b[^>]*\baria-label="完整录播"/);
    expect(markup).not.toContain(clip.title);
    const clipsMarkup = renderStreamDialog({ detail, defaultTab: "clips" });
    if (CLIPS_ENABLED) {
      expect(markup).toContain('role="tablist"');
      expect(markup).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*><span>完整录播<\/span><\/button>/);
      expect(markup).toMatch(/role="tab"[^>]*aria-selected="false"[^>]*>.*?相关切片.*?>1<\/span>/);
      expect(clipsMarkup).toContain(clip.title);
      expect(clipsMarkup).toContain(`href="https://www.bilibili.com/video/${clip.bvid}"`);
      expect(clipsMarkup).not.toMatch(/<section\b[^>]*\baria-label="完整录播"/);
    } else {
      expect(markup).not.toContain('role="tablist"');
      expect(markup).not.toContain("相关切片");
      expect(clipsMarkup).not.toContain(clip.title);
      expect(clipsMarkup).toMatch(/<section\b[^>]*\baria-label="完整录播"/);
    }
  });

  it("renders one external link around the recording thumbnail, title and uploader without a duplicate heading", () => {
    const coverUrl = "https://example.com/recording.jpg";
    const detail = {
      ...streamDetail,
      videos: [{ ...primaryVideo, coverUrl, pages: [{ page: 1, part: "正片", durationSec: 7200 }] }],
    };
    const markup = renderStreamDialog({ detail });
    const links = markup.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? [];
    expect(links).toHaveLength(1);
    const [link] = links;
    expect(link).toContain(`href="https://www.bilibili.com/video/${primaryVideo.bvid}"`);
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
    expect(link).toMatch(/<img\b[^>]*\bsrc="https:\/\/example\.com\/recording\.jpg"/);
    expect(link).toContain(primaryVideo.title);
    expect(link).toContain(primaryVideo.uploaderName);
    expect(link).not.toContain("1P");
    expect(markup).not.toContain("完整录播池");
  });

  it.each([
    ["EP10-10", "EP10"],
    ["EP1-2", "EP1-2"],
  ])("renders work progress %s as %s", (progressNote, expected) => {
    const detail = {
      ...streamDetail,
      works: [{
        streamId: streamDetail.id, workId: work.id, episodeEnd: null, progressNote,
        sortOrder: 0, createdAt: "", updatedAt: "", work: workDetail.work,
      }],
    };
    expect(renderStreamDialog({ detail })).toContain(`>${expected}</p>`);
  });

  it("shows the weekday alongside the stream date", () => {
    expect(renderStreamDialog()).toContain("2026-04-12 周日");
  });

  it("limits a long chapter directory to eight entries", () => {
    const chapters = Array.from({ length: 10 }, (_, index) => ({
      page: 1, startSec: index * 60, title: `目录条目-${index}-结束`,
    }));
    const detail = {
      ...streamDetail,
      videos: [{ ...primaryVideo, chapterNotes: { authorName: "课代表", items: chapters } }],
    };
    const markup = renderStreamDialog({ detail });
    if (CLIPS_ENABLED) {
      expect(markup).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*><span>录播与目录<\/span><\/button>/);
    } else {
      expect(markup).not.toContain('role="tablist"');
    }
    expect(markup).toContain("课代表目录");
    for (let index = 0; index < 10; index++) {
      expect(markup.includes(`目录条目-${index}-结束`)).toBe(index < 8);
    }
    expect(markup).toContain("展开完整目录（共 10 条）");
  });
});

const recordingPart = (
  partIndex: number,
  anchor: WorkAnchor = { level: 4 },
  availability: StreamVideoDto["availability"] = "active",
): StreamVideoDto => ({
  ...primaryVideo, id: `part-${partIndex}`, bvid: `BV000000000${partIndex}`,
  title: `分段稿 ${partIndex}`, uploaderName: "分段录播员",
  partIndex, availability, workAnchors: { [work.id]: anchor },
});

describe("CoverMedia", () => {
  it("renders the top-left slot separately from the warning and duration slots", () => {
    const markup = render(createElement(CoverMedia, {
      topLeftBadge: createElement(CoverBadge, null, "EP18"),
      topRightBadge: createElement(CoverBadge, { tone: "warn" }, "暂缺"),
      badge: createElement(CoverBadge, null, "2 小时"),
    }));
    expect(markup).toMatch(/<div\b[^>]*class="[^"]* top-2 left-2 [^"]*"[^>]*><span\b[^>]*data-slot="cover-badge"[^>]*>EP18<\/span><\/div>/);
    expect(markup).toMatch(/<div\b[^>]*class="[^"]* top-2 right-2 [^"]*"[^>]*><span\b[^>]*data-tone="warn"[^>]*>暂缺<\/span><\/div>/);
    expect(markup).toMatch(/<div\b[^>]*class="[^"]* bottom-2"[^>]*><span\b[^>]*data-slot="cover-badge"[^>]*>2 小时<\/span><\/div>/);
  });
});

describe.each([
  { layout: "vertical", layoutProp: undefined, brokenBadge: "录播已失效", missingBadge: "暂缺录播" },
  { layout: "horizontal", layoutProp: "horizontal", brokenBadge: "已失效", missingBadge: "暂缺" },
] as const)("RecordingCard ($layout)", ({ layout, layoutProp, brokenBadge, missingBadge }) => {
  const renderCard = (props: Partial<ComponentProps<typeof RecordingCard>> = {}) =>
    render(createElement(RecordingCard, { entry: watchlistEntry, workId: work.id, layout: layoutProp, ...props }));

  it("renders the range above the title and combines the uploader with the source switcher", () => {
    const source = { ...primaryVideo, uploaderUid: "12345" };
    const markup = renderCard({
      entry: { ...watchlistEntry, primaryVideo: source, videos: [source, backupVideo, brokenVideo] },
    });

    expect(markup).toContain(`<article data-slot="recording-card" data-layout="${layout}"`);
    expect(markup).toMatch(/<span title="EP17-18 滴血验亲"[^>]*><span class="truncate">EP17-18 滴血验亲<\/span><\/span><\/div><h3\b/);
    expect(markup.split(`>${watchlistEntry.progressNote}<`)).toHaveLength(2);
    expect(markup).not.toContain(" top-2 left-2 ");
    expect(markup).toMatch(/<h3\b[^>]*>一起看<\/h3>/);
    expect(markup).toContain(">2026-04-12</span>");
    expect(markup).toContain(">20:00</span>");
    expect(markup).toMatch(/<span\b[^>]*data-slot="cover-badge"[^>]*>2 小时<\/span>/);
    const buttons = markup.match(/<button\b[^>]*>.*?<\/button>/g) ?? [];
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toContain('aria-haspopup="dialog"');
    expect(buttons[0]).toContain('aria-label="切换录播源，当前 主录播员，共 2 个可用源"');
    expect(buttons[0]).toMatch(/>主录播员<\/span><span\b[^>]*>·<\/span><span\b[^>]*>2 源<\/span>/);
    expect(markup).not.toContain('href="https://space.bilibili.com/12345"');
    expect(markup).not.toContain("切换源 (2)");
    if (layout === "horizontal") {
      expect(markup).toMatch(/<div class="[^"]* w-28 sm:w-32 [^"]*"><div data-slot="cover-media"[^>]*>.*?<h3\b[^>]*>一起看<\/h3>/);
    }
  });

  it("keeps the uploader profile link and history trigger with one playable source", () => {
    const source = { ...primaryVideo, uploaderUid: "12345" };
    const markup = renderCard({
      entry: { ...watchlistEntry, primaryVideo: source, videos: [source, brokenVideo] },
    });
    expect(markup).toMatch(/<a\b[^>]*href="https:\/\/space\.bilibili\.com\/12345"[^>]*title="主录播员"[^>]*>.*?>主录播员<\/span><\/a>/);
    expect(markup).toMatch(/<button\b[^>]*aria-haspopup="dialog"[^>]*><span>历史源 \(1\)<\/span>/);
    expect(markup).toContain('aria-label="前往 B 站观看：一起看（14:20）"');
    expect(markup).not.toContain("切换录播源");
    expect(markup).not.toContain('data-tone="warn"');
  });

  const anchors: { anchor: WorkAnchor; suffix: string; label: string }[] = [
    { anchor: { level: 1 }, suffix: "", label: "观看" },
    { anchor: { level: 2, page: 3 }, suffix: "?p=3", label: "P3" },
    { anchor: { level: 3, page: 2, startSec: 860 }, suffix: "?p=2&amp;t=860", label: "P2 14:20" },
    { anchor: { level: 4 }, suffix: "", label: "观看" },
  ];

  it.each(anchors)("renders the whole-card L$anchor.level link without a jump button", ({ anchor, suffix, label }) => {
    const markup = renderCard({
      entry: { ...watchlistEntry, videos: [primaryVideo], primaryAnchor: anchor },
    });
    const links = markup.match(/<a\b[^>]*>/g) ?? [];
    expect(links).toHaveLength(1);
    expect(links[0]).toContain(`href="https://www.bilibili.com/video/${primaryVideo.bvid}${suffix}"`);
    expect(links[0]).toContain(`aria-label="前往 B 站观看：${watchlistEntry.title}（${label}）"`);
    expect(links[0]).toContain("absolute inset-0");
    expect(markup).not.toMatch(/<button\b/);
    expect(markup).not.toContain(`>${label}<`);
    if (layout === "vertical") {
      expect(markup).not.toMatch(/<div\b[^>]*class="[^"]*\bborder-t border-line\/70\b/);
    }
  });

  const recordingCover = "https://example.com/recording.jpg";
  const fallbackCover = "https://example.com/work-cover.jpg";
  const fallbackPoster = "https://example.com/work-poster.jpg";

  it.each([
    { sourceCover: recordingCover, workCover: fallbackCover, expected: recordingCover },
    { sourceCover: null, workCover: fallbackCover, expected: fallbackCover },
    { sourceCover: null, workCover: null, expected: fallbackPoster },
  ])("uses $expected as the cover image", ({ sourceCover, workCover, expected }) => {
    const source = { ...primaryVideo, coverUrl: sourceCover };
    const otherSource = sourceCover
      ? { ...backupVideo, coverUrl: "https://example.com/unselected.jpg" }
      : backupVideo;
    const markup = renderCard({
      entry: { ...watchlistEntry, primaryVideo: source, videos: [otherSource, source] },
      fallbackCoverUrl: workCover,
      fallbackPosterUrl: fallbackPoster,
    });
    const cover = markup.match(/<img\b[^>]*alt="一起看封面"[^>]*>/)?.[0];
    expect(cover).toContain(`src="${expected}"`);
  });

  it.each([
    { state: "broken", videos: [brokenVideo], badge: brokenBadge },
    { state: "missing", videos: [], badge: missingBadge },
  ])("renders the $state source state without a playback link", ({ state, videos, badge }) => {
    const markup = renderCard({
      entry: { ...watchlistEntry, primaryVideo: null, primaryAnchor: null, hasActiveVideo: false, videos },
    });

    const badgePositionClass =
      layout === "horizontal" ? "right-2 z-20 bottom-2" : "top-2 right-2 z-20";
    expect(markup).toMatch(new RegExp(`<div\\b[^>]*class="[^"]* ${badgePositionClass}"[^>]*><span\\b[^>]*data-slot="cover-badge"[^>]*data-tone="warn"[^>]*>.*?${badge}</span>`));
    expect(markup).not.toMatch(/本场录播已失效|本场暂缺 B 站录播/);
    expect(markup).not.toContain('aria-label="前往 B 站观看：');
    expect(markup).not.toContain("切换录播源");
    if (state === "broken") {
      expect(markup).toMatch(/<button\b[^>]*aria-haspopup="dialog"[^>]*><span>查看历史源 \(1\)<\/span>/);
      expect(markup).not.toContain("暂无可用 B 站录播");
    } else {
      expect(markup).toMatch(/<span\b[^>]*class="[^"]*\btext-ink-muted\b[^"]*"[^>]*>暂无可用 B 站录播<\/span>/);
      expect(markup).not.toMatch(/<button\b/);
      expect(markup).not.toContain("历史源");
    }
  });

  it("renders clean multipart pills with precise destinations in accessible labels and titles", () => {
    const first = recordingPart(1, { level: 2, page: 2 });
    const third = recordingPart(3);
    const fourth = { ...recordingPart(4, { level: 1 }), partLabel: "附录" };
    const fifth = recordingPart(5, { level: 3, page: 3, startSec: 125 });
    const markup = renderCard({
      entry: { ...watchlistEntry, videos: [first, third, fourth, fifth], primaryVideo: first, primaryAnchor: null },
    });

    expect(markup).not.toMatch(/分段直达|(?:共 4 段|4 段可用)/);
    const pills = markup.match(/<div\b[^>]*aria-label="分段录播直跳"[^>]*>.*?<\/div>/)?.[0] ?? "";
    expect(pills).not.toMatch(/\bborder-t\b/);
    expect(pills).toMatch(/<svg\b[^>]*class="[^"]*\blucide-layers\b/);
    expect(pills).toMatch(/<span\b[^>]*aria-label="缺 #2"[^>]*>缺 #2<\/span>/);
    expect(markup.split(">缺 #2<")).toHaveLength(2);

    const partLinks = pills.match(/<a\b[^>]*aria-label="前往 B 站观看 第 [^"]*"[^>]*>.*?<\/a>/g) ?? [];
    expect(partLinks).toHaveLength(4);
    expect(partLinks[0]).toContain(`href="https://www.bilibili.com/video/${first.bvid}?p=2"`);
    expect(partLinks[0]).toContain('aria-label="前往 B 站观看 第 1 段（P2）"');
    expect(partLinks[0]).toContain(`title="第 1 段（P2） — ${first.title}"`);
    expect(partLinks[1]).toContain(`href="https://www.bilibili.com/video/${third.bvid}"`);
    expect(partLinks[1]).toContain('aria-label="前往 B 站观看 第 3 段"');
    expect(partLinks[2]).toContain(`href="https://www.bilibili.com/video/${fourth.bvid}"`);
    expect(partLinks[2]).toContain('aria-label="前往 B 站观看 第 4 段"');
    expect(partLinks[3]).toContain(`href="https://www.bilibili.com/video/${fifth.bvid}?p=3&amp;t=125"`);
    expect(partLinks[3]).toContain('aria-label="前往 B 站观看 第 5 段（P3 02:05）"');
    expect(partLinks[3]).toContain(`title="第 5 段（P3 02:05） — ${fifth.title}"`);
    expect(pills).not.toMatch(/开头|附录/);
    expect(partLinks.map((link) => link.match(/<span\b[^>]*>([^<]*)<\/span>/g)?.map(
      (span) => span.replace(/<[^>]*>/g, ""),
    ))).toEqual([["#1"], ["#3"], ["#4"], ["#5"]]);
  });

  it("omits the episode fallback tag for games without a progress note", () => {
    const entry = { ...watchlistEntry, progressNote: null };
    expect(renderCard({ entry })).toMatch(/<span title="EP18"[^>]*><span class="truncate">EP18<\/span><\/span><\/div><h3\b/);
    expect(renderCard({ entry, isGame: true })).not.toContain("EP18");
  });
});

describe("RecordingCardSkeleton", () => {
  it("places the horizontal thumbnail placeholder before the text placeholders", () => {
    const markup = render(createElement(RecordingCardSkeleton, { layout: "horizontal" }));
    const placeholders = markup.match(/<div\b[^>]*data-slot="skeleton"[^>]*>/g) ?? [];
    expect(placeholders[0]).toContain("aspect-video");
    expect(placeholders.slice(1).some((tag) => tag.includes(" h-4 "))).toBe(true);
  });

  it.each([
    { layout: "vertical", count: 2, width: "w-full", otherWidth: "sm:w-32" },
    { layout: "horizontal", count: 3, width: "w-28 sm:w-32", otherWidth: "w-full" },
  ] as const)("renders $count $layout cover placeholders", ({ layout, count, width, otherWidth }) => {
    const markup = render(createElement(RecordingCardSkeleton, { layout, count }));
    const covers = coverSkeletons(markup);
    expect(covers).toHaveLength(count);
    for (const cover of covers) {
      expect(cover).toContain('aria-hidden="true"');
      expect(cover).toContain(` ${width} `);
      expect(cover).not.toContain(` ${otherWidth} `);
    }
  });
});

describe("domain components", () => {
  it("renders responsive Bilibili covers and preserves ordinary images", () => {
    const url = "https://i0.hdslb.com/bfs/archive/a.jpg";
    for (const markup of [
      render(createElement(ClipRow, { clip: { ...clip, coverUrl: url } })),
      render(createElement(WorkCard, { work: { ...work, coverUrl: url } })),
    ]) {
      expect(markup).toContain("<picture");
      expect(markup).toContain('type="image/avif"');
      expect(markup).toContain('type="image/webp"');
      expect(markup).toContain("sizes=");
      expect(markup).toContain('referrerPolicy="no-referrer"');
    }
    const ordinary = render(createElement(ClipRow, { clip }));
    expect(ordinary).not.toContain("<picture");
    expect(ordinary).toContain('src="https://example.com/clip.jpg"');
  });
  it("renders square Bilibili avatar sources", () => {
    const markup = render(createElement(UploaderAvatar, { name: "UP", url: "https://i1.hdslb.com/bfs/face/a.jpg" }));
    expect(markup).toContain("<picture");
    expect(markup).toContain('type="image/avif"');
    expect(markup).toContain('type="image/webp"');
    expect(markup).toContain("1c_1s");
  });
  it("renders the watchlist row and its collapsed source switcher", () => {
    const markup = render(createElement(WatchlistRow, { entry: watchlistEntry, workId: "work-1", orderNumber: 1, className: "test-row" }));
    for (const text of ["2026-04-12", "20:00", "2 小时", "EP17-18 滴血验亲", "14:20", "切换源 (2)", "test-row", "主录播员"]) {
      expect(markup).toContain(text);
    }
    expect(markup.split("<h3")[0]).toMatch(/<span[^>]*title="EP17-18 滴血验亲"[^>]*><span[^>]*>EP17-18 滴血验亲<\/span><\/span>/);
    expect(markup).not.toContain("#01");
    expect(markup).not.toContain("备用源 (2)");
    expect(markup).not.toContain("看到第");
    expect(markup).not.toContain('title="EP18"');
    expect(markup).not.toContain("当场详情");
    expect(markup).not.toContain("/streams?stream=");
    expect(markup).toMatch(/<a href="https:\/\/www\.bilibili\.com\/video\/BV1xx411c7mD[^"]*" target="_blank" rel="noopener noreferrer" aria-label="前往 B 站观看：一起看（14:20）" class="absolute inset-0 z-0 [^"]*"><\/a>/);
    expect(markup.match(/<a href="https:\/\/www\.bilibili\.com\/video\/BV1xx411c7mD/g)).toHaveLength(1);
    expect(markup).toMatch(/<span aria-hidden="true" class="[^"]*pointer-events-none[^"]*">.*?<span class="font-mono">14:20<\/span>/);
    expect(markup).toMatch(/<h3[^>]*>一起看<\/h3><span title="主录播员" class="[^"]*\brelative z-10\b[^"]*"[^>]*>.*?主录播员.*?<\/span>/);
    expect(markup).not.toMatch(/<a[^>]*title="主录播员"/);
    expect(markup).toMatch(/<svg[^>]*class="[^"]*lucide-clock[^"]*"[^>]*>.*?<\/svg><span>2 小时<\/span>/);
    expect(markup).not.toContain("space.bilibili.com/");
    expect(markup).not.toContain("备用录播员");
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('rel="noopener noreferrer"');
  });

  it("only falls back to an episode capsule for watch entries without a progress note", () => {
    const props = { entry: { ...watchlistEntry, progressNote: null }, workId: work.id };
    const watchMarkup = render(createElement(WatchlistRow, props));
    const gameMarkup = render(createElement(WatchlistRow, { ...props, isGame: true }));

    expect(watchMarkup).toContain('title="EP18"');
    expect(gameMarkup).toContain("一起看");
    expect(gameMarkup).not.toMatch(/EP\d+/);
  });

  it("links the primary uploader space in the collapsed row when a UID exists", () => {
    const primaryWithUid = { ...primaryVideo, uploaderUid: "12345" };
    const entry = { ...watchlistEntry, primaryVideo: primaryWithUid, videos: [primaryWithUid, backupVideo, brokenVideo] };
    const markup = render(createElement(WatchlistRow, { entry, workId: "work-1", orderNumber: 1 }));
    expect(markup).toMatch(/<h3[^>]*>一起看<\/h3><a href="https:\/\/space\.bilibili\.com\/12345" target="_blank" rel="noopener noreferrer"[^>]*class="[^"]*\brelative z-10\b[^"]*"[^>]*>.*?主录播员.*?<\/a>/);
    expect(markup).not.toContain("当场详情");
    expect(markup).not.toContain("/streams?stream=");
    expect(markup).toContain('aria-expanded="false"');
  });

  it("falls back to the episode end only when the progress note is absent", () => {
    for (const progressNote of [null, "   "]) {
      const entry = { ...watchlistEntry, progressNote, episodeEnd: 20 };
      const markup = render(createElement(WatchlistRow, { entry, workId: "work-1", orderNumber: 2 }));
      expect(markup.split("<h3")[0]).toMatch(/<span[^>]*title="EP20"[^>]*><span[^>]*>EP20<\/span><\/span>/);
      expect(markup).not.toContain("#02");
      expect(markup).not.toContain("看到第");
    }
    const entry = { ...watchlistEntry, progressNote: null, episodeEnd: null };
    const markup = render(createElement(WatchlistRow, { entry, workId: "work-1" }));
    const firstColumn = markup.split("<h3")[0];
    expect(firstColumn).not.toContain("—");
    expect(firstColumn).not.toContain("title=");
    expect(markup).not.toContain("EP18");
    expect(markup).not.toContain("看到第");
  });

  it("renders expanded selectable sources, direct links and historical disclosure", () => {
    const markup = render(createElement(WatchlistRow, { entry: watchlistEntry, workId: "work-1", orderNumber: 1, defaultExpanded: true }));
    expect(markup).toContain("主录播员");
    expect(markup).not.toContain("查看当场完整记录");
    expect(markup).not.toContain(">主录播来源");
    expect(markup).not.toContain("/streams?stream=");
    expect(markup).not.toContain("当场详情");
    expect(markup).toContain("备用录播员");
    expect(markup).toContain("选择本场录播源（共 2 个可用）");
    const sourceRows = markup.match(/<li\b[^>]*>.*?<\/li>/g) ?? [];
    expect(sourceRows).toHaveLength(2);
    expect(sourceRows[0]).toMatch(/<button[^>]*aria-pressed="true"[^>]*>.*lucide-check.*主录播.*<\/button>/);
    expect(sourceRows[0]).not.toContain(">当前</span>");
    expect(sourceRows[0]).not.toContain("UP 主：");
    expect(sourceRows[1]).toMatch(/<button[^>]*aria-pressed="false"[^>]*>.*备用录播.*<\/button>/);
    expect(sourceRows[0]).toMatch(/<span[^>]*class="[^"]*font-mono[^"]*"[^>]*>14:20<\/span>/);
    expect(sourceRows[1]).not.toMatch(/>当前<\/span>|font-mono/);
    for (const row of sourceRows) {
      expect(row).toMatch(/<\/button><a href="[^"]+" target="_blank" rel="noopener noreferrer" aria-label="直接打开此稿件"/);
    }
    expect(markup).toContain("展开已失效历史源（1）");
    expect(markup).not.toContain("失效录播");
    expect(markup).toContain('aria-expanded="true"');
  });

  it("renders a cross-part jump strip with anchored links, a missing slot and a broken slot in order", () => {
    const firstAnchor = { level: 3, page: 1, startSec: 30 } as const;
    const first = recordingPart(1, firstAnchor);
    const third = recordingPart(3, { level: 4 }, "broken");
    const fourth = recordingPart(4, { level: 2, page: 2 });
    const entry = { ...watchlistEntry, videos: [fourth, third, first], primaryVideo: first, primaryAnchor: firstAnchor };
    const markup = render(createElement(WatchlistRow, { entry, workId: work.id }));

    expect(markup).toContain("缺 #2");
    expect(markup).not.toContain("历史源");
    const strip = markup.split('aria-label="分段录播直跳"')[1];
    expect(strip).toBeDefined();
    expect(strip.match(/aria-label="(?:前往 B 站观看 第 \d 段[^"]*|第 \d 段[^"]*|缺 #\d[^"]*)"/g)).toEqual([
      'aria-label="前往 B 站观看 第 1 段（00:30）"',
      'aria-label="缺 #2"',
      'aria-label="第 3 段 已失效，查看原稿链接"',
      'aria-label="前往 B 站观看 第 4 段（P2）"',
    ]);
    expect(strip).toContain(`<a href="https://www.bilibili.com/video/${first.bvid}?p=1&amp;t=30"`);
    expect(strip).toContain(`<a href="https://www.bilibili.com/video/${third.bvid}"`);
    expect(strip).toContain(`<a href="https://www.bilibili.com/video/${fourth.bvid}?p=2"`);
    expect(strip).not.toMatch(/<a[^>]*aria-label="缺 #2"/);
    expect(strip).toMatch(/<span[^>]*class="[^"]*font-mono[^"]*"[^>]*>00:30<\/span>/);
    expect(strip).not.toContain("P1");
    expect(markup.split('aria-label="分段录播直跳"')[0]).toContain('<span class="font-mono">00:30</span>');

    const firstFromStart = recordingPart(1, { level: 1 });
    const fromStartMarkup = render(createElement(WatchlistRow, {
      entry: { ...entry, videos: [fourth, third, firstFromStart], primaryVideo: firstFromStart, primaryAnchor: { level: 1 } },
      workId: work.id,
    }));
    const [mainRow, fromStartStrip] = fromStartMarkup.split('aria-label="分段录播直跳"');
    expect(mainRow).toMatch(/<span aria-hidden="true" class="[^"]*pointer-events-none[^"]*">.*?<span[^>]*>#1<\/span>/);
    expect(fromStartStrip).toContain('aria-label="前往 B 站观看 第 1 段"');
  });

  it("shows a single relevant part without a redundant strip or excluded parts", () => {
    const anchor = { level: 2, page: 2 } as const;
    const second = { ...recordingPart(2, anchor), partLabel: "正片" };
    const videos = [recordingPart(1, { level: 0 }), second, recordingPart(3, { level: 0 })];
    const entry = { ...watchlistEntry, videos, primaryVideo: second, primaryAnchor: anchor };
    const markup = render(createElement(WatchlistRow, { entry, workId: work.id, defaultExpanded: true }));
    expect(markup).toContain("第 2 段 · 正片");
    expect(markup).toContain(`href="https://www.bilibili.com/video/${second.bvid}?p=2"`);
    for (const absent of ["分段录播直跳", "缺 #", "切换源", videos[0].bvid, videos[2].bvid]) {
      expect(markup).not.toContain(absent);
    }
  });

  it.each(["full", "multipart"] as const)("renders the expanded source picker with %s selected", (selected) => {
    const full = { ...primaryVideo, title: "完整版稿件" };
    const first = recordingPart(1);
    const third = recordingPart(3);
    const main = selected === "full" ? full : first;
    const entry = {
      ...watchlistEntry, videos: [third, full, first], primaryVideo: main, primaryAnchor: { level: 4 } as const,
    };
    const markup = render(createElement(WatchlistRow, { entry, workId: work.id, defaultExpanded: true }));
    expect(markup).toContain('aria-expanded="true"');
    expect(markup).toContain("选择本场录播源（共 2 个可用）");
    const [mainArea] = markup.split("选择本场录播源");
    expect(mainArea).toMatch(new RegExp(`<a href="https://www\\.bilibili\\.com/video/${main.bvid}"[^>]*aria-label="前往 B 站观看：`));
    const rows = markup.match(/<li\b[^>]*>.*?<\/li>/g) ?? [];
    expect(rows).toHaveLength(2);
    const fullRow = rows.find(row => row.includes(full.title));
    const partRow = rows.find(row => row.includes("缺 #2"));
    expect(fullRow).toContain(`aria-pressed="${selected === "full"}"`);
    expect(fullRow).toContain(`href="https://www.bilibili.com/video/${full.bvid}"`);
    expect(partRow).toContain(`aria-pressed="${selected === "multipart"}"`);
    expect(partRow).toContain(`href="https://www.bilibili.com/video/${first.bvid}"`);
    expect(markup.includes('aria-label="分段录播直跳"')).toBe(selected === "multipart");
  });

  it("distinguishes broken historical recordings from missing recordings", () => {
    const entry = { ...watchlistEntry, primaryVideo: null, primaryAnchor: null, hasActiveVideo: false, videos: [brokenVideo] };
    const broken = render(createElement(WatchlistRow, { entry, workId: "work-1", orderNumber: 3, defaultExpanded: true }));
    expect(broken).toContain("本场录播已失效");
    expect(broken).toContain("历史源 (1)");
    expect(broken).toContain("失效录播");
    expect(broken).not.toContain("前往 B 站观看：");
    const missing = render(createElement(WatchlistRow, { entry: { ...entry, videos: [] }, workId: "work-1", orderNumber: 4 }));
    expect(missing).toContain("本场暂缺 B 站录播");
    expect(missing).not.toContain("历史源 (1)");
    expect(missing).not.toContain("前往 B 站观看：");
  });

  it.each([
    [{}, "default", false, false, false],
    [{ tone: "live" as const }, "live", true, false, false],
    [{ tone: "recurring" as const }, "recurring", false, false, false],
    [{ tone: "muted" as const }, "muted", false, true, false],
    [{ mono: true }, "default", false, false, true],
  ] as const)("renders cover badge variants %#", (props, tone, dot, muted, mono) => {
    const markup = render(createElement(CoverBadge, props, "角标"));
    expect(markup).toContain('data-slot="cover-badge"');
    expect(markup).toContain(`data-tone="${tone}"`);
    expect(markup).toContain("ui-cover-badge");
    expect(markup).toContain("tabular-nums");
    expect(markup.includes("ui-cover-badge-dot")).toBe(dot);
    expect(markup.includes("ui-cover-badge-recurring")).toBe(tone === "recurring");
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

  function expectHoverProgress(markup: string) {
    const classes = markup.match(/data-slot="cover-progress" class="([^"]+)"/)?.[1].split(" ");
    expect(classes).toEqual(expect.arrayContaining([
      "opacity-100",
      "[@media(hover:hover)]:opacity-0",
      "[@media(hover:hover)]:group-hover:opacity-100",
      "[@media(hover:hover)]:group-focus-within:opacity-100",
    ]));
  }

  function expectBottomStatus(
    markup: string,
    status: string,
    tone: string | null,
    label: string,
    text: string,
  ) {
    expect(markup).toContain('data-slot="cover-bottom-bar"');
    if (tone === null) {
      expect(markup).not.toContain('data-slot="work-card-status"');
      return;
    }

    const match = markup.match(
      /<span data-slot="work-card-status" data-status="([^"]+)" title="([^"]+)" aria-label="([^"]+)"[^>]*><span data-slot="cover-badge" data-tone="([^"]+)"[^>]*><svg\b.*?<\/svg>([^<]+)<\/span><\/span>/,
    );
    expect(match?.slice(1)).toEqual([status, label, label, tone, text]);
  }

  function expectBottomDetail(
    markup: string,
    label: string,
    hoverOnly: boolean,
  ) {
    const match = markup.match(
      /<span data-slot="work-card-detail" class="([^"]+)">(.*?)<\/span>/,
    );
    expect(match).not.toBeNull();
    const classes = match?.[1].split(" ") ?? [];
    expect(classes).toContain("ui-cover-meta-detail");
    if (hoverOnly) {
      expect(classes).toEqual(expect.arrayContaining([
        "opacity-0",
        "[@media(hover:hover)]:group-hover:opacity-100",
        "[@media(hover:hover)]:group-focus-within:opacity-100",
      ]));
    } else {
      expect(classes).not.toContain("opacity-0");
    }
    expect(match?.[2].replace(/<svg\b.*?<\/svg>/g, "").replace(/<\/?span>/g, "")).toBe(label);
  }

  it("renders the in-progress badge, episode detail and hover progress without duplicating metadata", () => {
    const markup = render(createElement(WorkCard, { work: seriesWork }));
    expect(markup).toContain('href="/works/my-work"');
    expect(markup).toContain("测试作品");
    expect(markup).not.toContain(">剧集</p>");
    expect(markup).not.toContain("场");
    expect(markup).not.toContain("已看 18/76 集");
    expect(markup).toContain("tabular-nums");
    expect(markup).toMatch(/<img[^>]*referrerPolicy="no-referrer"/i);
    expect(markup).not.toContain("暂缺录播");
    expectBottomStatus(markup, "in_progress", "live", "正在看", "在看");
    expectBottomDetail(markup, "18/76", false);
    expect(markup).not.toContain("ui-cover-badge-dot");
    expect(markup).toMatch(/class="ui-cover-progress-fill h-full" style="width:24%"/);
    expect(markup).toContain("absolute inset-x-0 bottom-0 z-20 h-0.5");
    expectHoverProgress(markup);
  });

  it("renders completed hover details without a status badge or progress bar", () => {
    const markup = render(createElement(WorkCard, {
      work: { ...seriesWork, status: "completed" },
    }));
    expect(markup).not.toContain('data-slot="work-card-status"');
    expectBottomDetail(markup, "剧集 · 全 76 集", true);
    expect(markup).not.toContain('data-slot="cover-progress"');
    expect(markup).not.toContain("ui-cover-progress-fill");
    expect(markup).not.toContain(">剧集</p>");
    expect(markup).not.toContain("场");
  });

  it("keeps the actual livestream progress on a paused watch card", () => {
    const markup = render(createElement(WorkCard, {
      work: { ...seriesWork, status: "paused" },
    }));

    expectBottomStatus(markup, "paused", "muted", "已搁置", "搁置");
    expectBottomDetail(markup, "18/76", false);
    expect(markup).toMatch(/class="ui-cover-progress-fill-muted h-full" style="width:24%"/);
    expect(markup).not.toMatch(/class="ui-cover-progress-fill[^"]*" style="width:100%"/);
    expectHoverProgress(markup);
  });

  it.each([
    ["in_progress", "游玩中", "live", "在玩"],
    ["completed", "已通关", null, ""],
    ["recurring", "常驻", "recurring", "常驻"],
    ["paused", "已搁置", "muted", "搁置"],
  ] as const)("renders a game summary and the appropriate badge for %s", (status, label, tone, text) => {
    const summary = "一周目通关 · DLC 进行中";
    const markup = render(createElement(WorkCard, {
      // Legacy episode counts must not surface on a game card.
      work: { ...seriesWork, category: "game", status, progressSummary: summary },
    }));

    expectBottomStatus(markup, status, tone, label, text);
    expect(markup).toContain(`>${summary}</p>`);
    expectBottomDetail(markup, "查看详情", true);
    expect(markup).not.toContain("游戏 ·");
    expect(markup).not.toMatch(/>游戏<\/(?:span|p)>/);
    expect(markup).not.toMatch(/\d+ 场/);
    expect(markup).not.toMatch(/18\s*\/\s*76|(?:18|76)\s*集|EP\d+/);
    expect(markup).not.toContain("ui-cover-progress-fill");
  });

  it("renders a paused badge and hover category when episodes are absent", () => {
    const markup = render(createElement(WorkCard, {
      work: { ...seriesWork, status: "paused", currentEpisode: null, totalEpisodes: null },
    }));
    expectBottomStatus(markup, "paused", "muted", "已搁置", "搁置");
    expectBottomDetail(markup, "剧集", true);
  });

  it.each([
    [{}, "in_progress", "正在看", "muted", "在看", "18/76", false],
    [{ currentEpisode: 18, totalEpisodes: null }, "in_progress", "正在看", "muted", "在看", "第 18 集", false],
    [{ currentEpisode: null, totalEpisodes: null }, "in_progress", "正在看", "muted", "在看", "剧集", true],
    [{ status: "completed" as const }, "completed", "已看完", null, "", "剧集 · 全 76 集", true],
    [{ status: "paused" as const }, "paused", "已搁置", "muted", "搁置", "18/76", false],
    [{ status: "paused" as const, totalEpisodes: null }, "paused", "已搁置", "muted", "搁置", "第 18 集", false],
    [{ status: "paused" as const, currentEpisode: null, totalEpisodes: null }, "paused", "已搁置", "muted", "搁置", "剧集", true],
  ])("shows a warning and the appropriate status treatment when recordings are missing %#", (changes, status, label, tone, text, detail, hoverOnly) => {
    const markup = render(createElement(WorkCard, {
      work: { ...seriesWork, ...changes, activeVideoStreamCount: 0 },
    }));
    expect(markup).toMatch(/absolute top-2 left-2 z-20[^"<>]*"><span[^>]*class="[^"]*ui-cover-badge-warn[^"]*"[^>]*>.*暂缺录播<\/span>/);
    expectBottomStatus(markup, status, tone, label, text);
    expectBottomDetail(markup, detail, hoverOnly);
    expect(markup).not.toContain("ui-cover-badge-dot");
    expect(markup).not.toContain("ui-cover-progress-fill");
    expect(markup).not.toContain(">剧集</p>");
    expect(markup).not.toContain("场");
    expect(markup).not.toContain("已看 18/76 集");
    expect(markup.match(/暂缺录播/g)).toHaveLength(1);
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

  it.each([
    { anchor: { level: 1 }, totalPages: 1, suffix: "", label: "观看", isPrecise: false },
    { anchor: { level: 2, page: 2 }, totalPages: 1, suffix: "?p=2", label: "P2", isPrecise: true },
    { anchor: { level: 3, page: 1, startSec: 860 }, totalPages: 1, suffix: "?p=1&t=860", label: "14:20", isPrecise: true },
    { anchor: { level: 3, page: 1, startSec: 860 }, totalPages: 2, suffix: "?p=1&t=860", label: "P1 14:20", isPrecise: true },
    { anchor: { level: 4 }, totalPages: 2, suffix: "", label: "观看", isPrecise: false },
  ] as const)("resolves L$anchor.level with $totalPages pages and renders $label", ({ anchor, totalPages, suffix, label, isPrecise }) => {
    const action = resolveWorkAnchorAction(primaryVideo.bvid, anchor, { totalPages });
    const href = "https://www.bilibili.com/video/" + primaryVideo.bvid + suffix;
    expect(action).toMatchObject({ href, label, badgeLabel: isPrecise ? label : null, isPrecise });

    const markup = render(createElement(RecordingJumpButton, { action, variant: "auto" }));
    expect(markup).toContain('href="' + href.replace("&", "&amp;") + '"');
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).toContain(">" + label + "</span>");
    expect(markup).toContain(isPrecise ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface text-ink");
    expect(markup).not.toContain(isPrecise ? "border-line bg-surface text-ink" : "border-accent bg-accent text-accent-ink");
  });

  it("renders a decorative non-interactive recording jump button", () => {
    const markup = render(createElement(RecordingJumpButton, {
      action: { href: "https://www.bilibili.com/video/BV1xx411c7mD", label: "跳转", level: 1 },
      interactive: false,
    }));
    expect(markup).toMatch(/^<span aria-hidden="true"/);
    expect(markup).toContain("跳转");
    expect(markup).not.toContain("<a ");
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
    if (variant === "pill") {
      expect(markup).toMatch(/^<span class="[^"]*\btext-status-warn\b[^"]*"/);
      expect(markup).toMatch(/^<span class="[^"]*\bbg-status-warn-soft\b[^"]*"/);
      expect(markup).toMatch(/^<span class="[^"]*\bborder-status-warn-border\b[^"]*"/);
    }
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

describe("BiliUser components", () => {
  it("resolves a valid profile URL before the UID and rejects unsafe or invalid values", () => {
    expect(resolveUserProfileUrl({ uid: "123", linkUrl: " https://example.com/profile " })).toBe("https://example.com/profile");
    expect(resolveUserProfileUrl({ uid: "123", linkUrl: "javascript:alert(1)" })).toBe("https://space.bilibili.com/123");
    expect(resolveUserProfileUrl({ uid: "456" })).toBe("https://space.bilibili.com/456");
    for (const uid of ["12abc", "-1", "1".repeat(21), "", "  ", null, undefined]) {
      expect(resolveUserProfileUrl({ uid })).toBeNull();
    }
    expect(resolveUserProfileUrl({})).toBeNull();
  });

  it.each(["pill", "inline"] as const)("renders %s chips as secure links or static spans", (variant) => {
    const linked = render(createElement(BiliUserChip, { name: "用户", uid: "123", variant }));
    expect(linked).toMatch(/^<a href="https:\/\/space\.bilibili\.com\/123" target="_blank" rel="noopener noreferrer"/);
    expect(linked).toContain("用户");
    expect(linked.includes("rounded-control")).toBe(variant === "pill");
    const noUid = render(createElement(BiliUserChip, { name: "用户", variant }));
    expect(noUid).toMatch(/^<span /);
    expect(noUid).not.toContain("<a ");
    const disabled = render(createElement(BiliUserChip, { name: "用户", uid: "123", variant, interactive: false }));
    expect(disabled).toMatch(/^<span /);
    expect(disabled).not.toContain("<a ");
  });

  it("renders a row with a protected avatar, preferred profile link, UID and trailing content", () => {
    const markup = render(createElement(BiliUserRow, {
      user: { name: "用户", uid: "123", avatarUrl: "https://example.com/avatar.png", linkUrl: "https://example.com/profile" },
      trailing: createElement("button", null, "尾部操作"),
    }));
    expect(markup).toMatch(/<img[^>]*referrerpolicy="no-referrer"/i);
    expect(markup).toMatch(/<a href="https:\/\/example\.com\/profile" target="_blank" rel="noopener noreferrer"/);
    expect(markup).toMatch(/<span class="[^"]*tabular-nums[^"]*">UID 123<\/span>/);
    expect(markup).toContain("<button>尾部操作</button>");
    const fallback = render(createElement(BiliUserRow, { user: { name: "用户" } }));
    expect(fallback).toMatch(/aria-label="用户 头像"[^>]*>用<\/span>/);
  });

  it("renders a linked card with an external arrow or a static card without links", () => {
    const linked = render(createElement(BiliUserCard, { user: { name: "用户", uid: "123" } }));
    expect(linked).toMatch(/^<a href="https:\/\/space\.bilibili\.com\/123" target="_blank" rel="noopener noreferrer"/);
    expect(linked).toContain("lucide-arrow-up-right");
    expect(linked).toMatch(/<\/a>$/);
    const plain = render(createElement(BiliUserCard, { user: { name: "用户" } }));
    expect(plain).toMatch(/^<div /);
    expect(plain).not.toContain("<a ");
    expect(plain).not.toContain("lucide-arrow-up-right");
  });
});

describe("admin components", () => {
  it("renders the header title, count, description and slots", () => {
    const markup = render(createElement(AdminPageHeader, {
      title: "管理", count: 0, description: "管理说明",
      actions: createElement("button", null, "新增"),
      filters: createElement("span", null, "筛选"),
    }));
    expect(markup).toMatch(/<h1[^>]*>管理<\/h1>/);
    expect(markup).toMatch(/<span class="[^"]*tabular-nums[^"]*">0<\/span>/);
    expect(markup).toContain("管理说明");
    expect(markup).toContain("<button>新增</button>");
    expect(markup).toContain("<span>筛选</span>");
  });

  it("renders error retry and empty-state actions", () => {
    const error = render(createElement(AdminStateView, { variant: "error", message: "加载失败", onRetry: () => {} }));
    expect(error).toContain('role="alert"');
    expect(error).toContain("加载失败");
    expect(error).toMatch(/<button[^>]*>.*重试.*<\/button>/);
    const empty = render(createElement(AdminStateView, {
      variant: "empty", message: "暂无数据", action: createElement("button", null, "添加"),
    }));
    expect(empty).toContain("暂无数据");
    expect(empty).toContain("<button>添加</button>");
    expect(empty).not.toContain('role="alert"');
  });

  it("does not render dialog portal content during SSR, whether open or closed", () => {
    for (const open of [false, true]) {
      expect(render(createElement(AdminConfirmDialog, {
        open, onOpenChange: () => {}, title: "确认", description: "说明", onConfirm: () => {},
      }))).toBe("");
    }
  });
});

describe("extracted state and admin display components", () => {
  it("renders an alert with a reason and retry button", () => {
    const markup = render(createElement(StateView, { variant: "error", message: "网络请求失败", onRetry: () => {} }));
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("网络请求失败");
    expect(markup).toMatch(/<button[^>]*>.*重试.*<\/button>/);
  });

  it("renders an empty explanation and custom action without an alert", () => {
    const markup = render(createElement(StateView, {
      variant: "empty", message: "当前没有记录", action: createElement("button", null, "添加记录"),
    }));
    expect(markup).not.toContain('role="alert"');
    expect(markup).toContain("当前没有记录");
    expect(markup).toContain("<button>添加记录</button>");
  });

  it.each([WatchlistRowSkeleton, StreamRowSkeleton])("renders three skeleton rows", (Skeleton) => {
    const markup = render(createElement(Skeleton, { count: 3, className: "test-skeleton-row" }));
    expect(markup.match(/<div aria-hidden="true" class="[^"]*test-skeleton-row[^"]*">/g)).toHaveLength(3);
  });

  it.each([false, true])("safely renders the stream dialog in SSR with open=%s", (open) => {
    expect(() => render(createElement(StreamDetailDialog, {
      open, onOpenChange: () => {}, detail: null,
    }))).not.toThrow();
  });

  it("renders a full recording alongside an ordered multipart list with missing and broken slots", () => {
    const full = { ...primaryVideo, title: "完整版稿件" };
    const first = recordingPart(1);
    const third = recordingPart(3, { level: 4 }, "broken");
    const fourth = recordingPart(4);
    const detail: PublicStreamDetailDto = {
      id: watchlistEntry.streamId, title: watchlistEntry.title, streamDate: watchlistEntry.streamDate,
      startTime: watchlistEntry.startTime, durationSec: watchlistEntry.durationSec, quickTags: [],
      externalLiveId: null, status: "published", createdAt: "", updatedAt: "",
      works: [], videos: [fourth, third, first, full], clips: [],
    };
    dialogSsr.inlinePortal = true;
    let markup: string;
    try {
      markup = render(createElement(StreamDetailDialog, { open: true, onOpenChange: () => {}, detail }));
    } finally {
      dialogSsr.inlinePortal = false;
    }
    expect(markup).toMatch(/<section\b[^>]*\baria-label="完整录播"/);
    expect(markup).toContain(full.title);
    expect(markup).toContain(`href="https://www.bilibili.com/video/${full.bvid}"`);
    expect(markup).toContain("分段录播 · 2/4 段可用");
    expect(markup).toContain("缺 #2");
    expect(markup).toContain("1 段已失效");
    expect(markup).not.toContain("展开已失效录播");
    const multipart = markup.match(/<ol\b[^>]*>(.*?)<\/ol>/)?.[1] ?? "";
    const rows = multipart.match(/<li\b[^>]*>.*?<\/li>/g) ?? [];
    expect(rows).toHaveLength(4);
    expect(rows.map(row => row.match(/>#(\d)</)?.[1])).toEqual(["1", "2", "3", "4"]);
    expect(rows[0]).toContain(`href="https://www.bilibili.com/video/${first.bvid}"`);
    expect(rows[1]).toContain("暂缺录播");
    expect(rows[1]).not.toContain("<a ");
    expect(rows[2]).toContain(third.title);
    expect(rows[2]).toContain(`href="https://www.bilibili.com/video/${third.bvid}"`);
    expect(rows[2]).toContain("查看原稿链接");
    expect(rows[3]).toContain(`href="https://www.bilibili.com/video/${fourth.bvid}"`);
  });

  const adminWork: WorkDto = {
    ...work, aliases: [], progressSummary: null, externalRef: null, createdAt: "", updatedAt: "",
  };

  it("renders an editable admin work row with statistics and saved episode progress", () => {
    const markup = render(createElement(AdminWorkCard, {
      work: adminWork,
      episodeDraft: "5",
      onOpenEdit: () => {},
    }));
    expect(markup).toContain("测试作品");
    expect(markup).toContain("番剧");
    expect(markup).toMatch(/关联 4 场 · 可用 1\s*场/);
    expect(markup).toContain('aria-label="编辑《测试作品》"');
    expect(markup).toContain(">已看 3/12 集</span>");
    expect(markup).not.toContain("<input");
    expect(markup).not.toContain('role="progressbar"');
  });

  it.each([
    ["recurring", "常驻"],
    ["in_progress", "游玩中"],
  ] as const)("renders admin game status %s and the saved progress summary", (status, label) => {
    const markup = render(createElement(AdminWorkCard, {
      work: { ...adminWork, category: "game", status, progressSummary: "已保存的摘要" },
      episodeDraft: "5",
      progressSummaryDraft: "探索新地图",
    }));

    expect(markup).toContain(`>${label}</span>`);
    expect(markup).toContain(">已保存的摘要</span>");
    expect(markup).not.toContain("探索新地图");
    expect(markup).not.toContain("已看");
    expect(markup).not.toContain("<input");
    expect(markup).not.toContain("游玩状态");
    expect(markup).not.toContain('role="progressbar"');
    expect(markup).not.toContain("ui-cover-progress-fill");
  });

  it("shows the saved episode without a total when the total is unknown", () => {
    const markup = render(createElement(AdminWorkCard, { work: { ...adminWork, totalEpisodes: null } }));
    expect(markup).toContain(">已看第 3 集</span>");
    expect(markup).not.toContain('role="progressbar"');
  });

  it("renders stream progress note, first three recordings, remaining count and draft action", () => {
    const stream: StreamDetailDto = {
      id: "stream-1", streamDate: "2026-04-12", startTime: "20:00", durationSec: 7200,
      title: "测试场次", quickTags: [], externalLiveId: null, status: "draft",
      createdAt: "", updatedAt: "", aiDraftJson: null, clips: [],
      works: [{
        streamId: "stream-1", workId: adminWork.id, episodeEnd: 18,
        progressNote: "EP17-18 滴血验亲", sortOrder: 0, createdAt: "", updatedAt: "", work: adminWork,
      }],
      videos: [1, 2, 3, 4, 5].map((n) => ({
        ...primaryVideo, id: `v${n}`, uploaderName: `录播员${n}`,
      })),
    };
    const markup = render(createElement(InboxStreamRow, { stream }));
    expect(markup).toContain("测试场次");
    expect(markup).toContain("2026-04-12");
    expect(markup).toContain("EP17-18 滴血验亲");
    expect(markup).not.toContain('title="EP18"');
    for (const n of [1, 2, 3]) expect(markup).toContain(`录播员${n}`);
    for (const n of [4, 5]) expect(markup).not.toContain(`录播员${n}`);
    expect(markup).toContain("+2 条录播");
    expect(markup).toMatch(/<button[^>]*>.*?发布<\/button>/);
  });

  it("renders an empty draft as a calendar plaque with completion actions", () => {
    const stream: StreamDetailDto = {
      id: "empty", streamDate: "2026-11-20", startTime: null, durationSec: null,
      title: "空草稿", quickTags: [], externalLiveId: null, status: "draft",
      createdAt: "", updatedAt: "", aiDraftJson: null, clips: [], works: [], videos: [],
    };
    const markup = render(createElement(InboxStreamRow, { stream }));
    expect(markup).toContain("11/20");
    expect(markup).toContain("关联作品");
    expect(markup).toContain("贴录播 BV");
    expect(markup).toContain('aria-label="编辑场次：空草稿"');
    expect(markup).not.toMatch(/<button[^>]*>.*?(补全|编辑|发布)<\/button>/);
    expect(markup).not.toContain("<img");
  });

  it("renders a broken inbox clip with secure links and work control", () => {
    const linkedWorks = [{
      streamId: "stream-1", workId: adminWork.id, episodeEnd: null,
      progressNote: null, sortOrder: 0, createdAt: "", updatedAt: "", work: adminWork,
    }];
    const markup = render(createElement(InboxClipRow, {
      clip: { ...workDetail.clips[0], availability: "broken" },
      linkedWorks,
      onUpdateWork: () => {},
    }));
    expect(markup).toContain(clip.title);
    expect(markup).toContain(clip.uploaderName);
    const links = markup.match(/<a [^>]*>/g) ?? [];
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toContain(`href="https://www.bilibili.com/video/${clip.bvid}"`);
      expect(link).toContain('target="_blank"');
      expect(link).toContain('rel="noopener noreferrer"');
      expect(link).toContain("line-through");
    }
    expect(markup).toContain('aria-label="已失效"');
    expect(markup).toMatch(/<button[^>]*>.*?测试作品.*?<\/button>/);
    expect(markup.match(/>01:05<\/span>/g)).toHaveLength(1);
  });

  it("renders active video uploader, page count and secure BV links", () => {
    const active = {
      ...primaryVideo,
      pages: [{ page: 1, part: "上", durationSec: 10 }, { page: 2, part: "下", durationSec: 20 }],
    };
    const markup = render(createElement(InboxVideoRow, { video: active, linkedWorks: [] }));
    expect(markup).toContain("主录播员");
    expect(markup).toContain(">2P</span>");
    const links = markup.match(/<a [^>]*>/g) ?? [];
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toContain('href="https://www.bilibili.com/video/BV1xx411c7mD"');
      expect(link).toContain('target="_blank"');
      expect(link).toContain('rel="noopener noreferrer"');
    }
    expect(markup).toContain("BV1xx411c7mD");
  });

  it("strikes through the uploader and BV link for a broken video", () => {
    const markup = render(createElement(InboxVideoRow, { video: brokenVideo, linkedWorks: [] }));
    expect(markup).toContain('aria-label="已失效"');
    expect(markup).toMatch(/<span title="主录播员" class="[^"]*line-through[^"]*">主录播员<\/span>/);
    expect(markup).toMatch(/<a [^>]*class="[^"]*line-through[^"]*"[^>]*><span>BV1xx411c7mD<\/span>/);
  });
});

describe("inferEpisodeEndFromRange", () => {
  it.each([
    ["EP1-2", 2],
    ["ep 17~18 滴血验亲", 18],
    ["EP12", 12],
    ["第3-5集", 5],
    ["第 12 集", 12],
    ["赛博朋克 2077 一周目", null],
    ["1984 完整观看", null],
    ["", null],
    [null, null],
    [undefined, null],
    ["EP0", null],
    ["EP9007199254740992", null],
  ])("infers %s as %s", (range, expected) => {
    expect(inferEpisodeEndFromRange(range)).toBe(expected);
  });
});

describe("ClipRow and ClipRowSkeleton", () => {
  it("renders the stretched video link and protected thumbnail with duration badge", () => {
    const markup = render(createElement(ClipRow, { clip, showThumb: true }));
    expect(markup).toMatch(/<a href="https:\/\/www\.bilibili\.com\/video\/BV1xx411c7mD" target="_blank" rel="noopener noreferrer" aria-label="前往 B 站观看切片：切片标题" class="absolute inset-0 z-0 [^"]*"><\/a>/);
    expect(markup).toContain('data-slot="cover-media"');
    expect(markup).toMatch(/<img[^>]*referrerpolicy="no-referrer"/i);
    expect(markup).toMatch(/absolute right-2 z-20 bottom-2"><span[^>]*class="[^"]*ui-cover-badge[^"]*"[^>]*>01:05<\/span>/);
  });

  it("renders an independent uploader link only when a UID exists", () => {
    const linked = render(createElement(ClipRow, { clip: { ...clip, uploaderUid: "12345" } }));
    expect(linked).toMatch(/<a href="https:\/\/space\.bilibili\.com\/12345" target="_blank" rel="noopener noreferrer"[^>]*class="[^"]*\brelative z-10\b[^"]*"[^>]*>.*?测试UP.*?<\/a>/);
    expect(linked.match(/<a /g)).toHaveLength(2);
    const unlinked = render(createElement(ClipRow, { clip }));
    expect(unlinked).not.toContain("space.bilibili.com/");
    expect(unlinked.match(/<a /g)).toHaveLength(1);
  });

  it("shows only the date portion when publication dates are enabled", () => {
    const shown = render(createElement(ClipRow, { clip, showPubDate: true }));
    expect(shown).toContain(">2025-02-03</span>");
    expect(shown).not.toContain("12:34:56");
    expect(render(createElement(ClipRow, { clip, showPubDate: false }))).not.toContain("2025-02-03");
  });

  it("replaces the default external link icon with trailing content", () => {
    expect(render(createElement(ClipRow, { clip }))).toContain("lucide-external-link");
    const markup = render(createElement(ClipRow, {
      clip,
      trailing: createElement("button", null, "自定义操作"),
    }));
    expect(markup).toContain('<div class="relative z-10 shrink-0"><button>自定义操作</button></div>');
    expect(markup).not.toContain("lucide-external-link");
  });

  it("renders duration in the metadata without a thumbnail", () => {
    const markup = render(createElement(ClipRow, { clip: { ...clip, durationSec: 222 }, showThumb: false }));
    expect(markup).not.toContain('data-slot="cover-media"');
    expect(markup).toMatch(/lucide-clock[^>]*>.*?<\/svg><span>03:42<\/span>/);
  });

  it("renders two skeleton rows with optional thumbnails", () => {
    const shown = render(createElement(ClipRowSkeleton, { count: 2, className: "test-clip-skeleton" }));
    expect(shown.match(/<div aria-hidden="true" class="[^"]*test-clip-skeleton[^"]*">/g)).toHaveLength(2);
    expect(shown.match(/aspect-video/g)).toHaveLength(2);
    const hidden = render(createElement(ClipRowSkeleton, { count: 2, showThumb: false, className: "test-clip-skeleton" }));
    expect(hidden.match(/<div aria-hidden="true" class="[^"]*test-clip-skeleton[^"]*">/g)).toHaveLength(2);
    expect(hidden).not.toContain("aspect-video");
  });
});


describe("commentary badges and video_series category in UI and lookup helpers", () => {
  const hexColorRe = /#[\da-fA-F]{3}(?:[\da-fA-F]{3})?(?![\da-fA-F])/;
  const tailwindPaletteRe = /\b(?:bg|text|border|ring)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+\b/;

  it.each([
    ["movie", "电影", true],
    ["video_series", "视频系列", false],
  ] as const)("renders %s (%s) in WorkCard, WorkDetailHeaderSummary, and WorkDetailDialog without hard-coded colors", (category, label, isCommentary) => {
    const categoryWork = {
      ...work,
      id: `work-${category}`,
      slug: `slug-${category}`,
      title: `${label}示例作品`,
      category,
      isCommentary,
      activeVideoStreamCount: isCommentary ? 0 : work.activeVideoStreamCount,
      coverUrl: null,
      posterUrl: null,
      status: "completed" as const,
      currentEpisode: 10,
      totalEpisodes: 10,
    };

    const cardMarkup = render(createElement(WorkCard, { work: categoryWork }));
    expect(cardMarkup).toContain(`${label}${isCommentary ? " · 解说" : ""} · 全 10 集`);
    expect(cardMarkup.includes(">解说</span>")).toBe(isCommentary);
    expect(cardMarkup.includes("暂缺录播")).toBe(isCommentary);
    expect(cardMarkup).not.toContain('data-slot="work-card-status"');
    expect(cardMarkup.match(hexColorRe)).toBeNull();
    expect(cardMarkup.match(tailwindPaletteRe)).toBeNull();

    const detailDto: PublicWorkDetailDto = {
      ...workDetail,
      work: {
        ...workDetail.work,
        ...categoryWork,
        status: "in_progress",
        currentEpisode: 4,
        totalEpisodes: 10,
      },
    };
    const summaryMarkup = render(createElement(WorkDetailHeaderSummary, { work: detailDto.work, clipCount: 1 }));
    expect(summaryMarkup.includes(">解说</span>")).toBe(isCommentary);
    expect(summaryMarkup).toContain("正在看");
    expect(summaryMarkup).toContain("已看 4/10 集");
    expect(summaryMarkup).toMatch(/role="progressbar"[^>]*aria-valuenow="40"/);
    expect(summaryMarkup.match(hexColorRe)).toBeNull();
    expect(summaryMarkup.match(tailwindPaletteRe)).toBeNull();

    const dialogMarkup = renderWorkDialog({ detail: detailDto });
    expect(dialogMarkup.includes(">解说</span>")).toBe(isCommentary);
    expect(dialogMarkup).toContain("正在看");
    expect(dialogMarkup).toContain(CLIPS_ENABLED ? "<span>录播清单</span>" : ">录播清单</h3>");
    expect(dialogMarkup).not.toContain("游玩记录");
    expect(dialogMarkup.match(hexColorRe)).toBeNull();
    expect(dialogMarkup.match(tailwindPaletteRe)).toBeNull();
  });

  it.each([["", false], ["&showCommentary=0", true]] as const)("renders the video series tab and commentary filter toggle for %s", (query, excluded) => {
    const markup = renderToStaticMarkup(createElement(
      MemoryRouter,
      { initialEntries: [`/watch?category=video_series${query}`] },
      createElement(WorksPage),
    ));
    expect(markup).toMatch(new RegExp(`<button[^>]*id="works-show-commentary"[^>]*aria-pressed="${excluded}"`));
    if (excluded) {
      expect(markup).toContain("已屏蔽解说");
      expect(markup).toContain("line-through");
    } else {
      expect(markup).toContain("当前包含解说");
    }
    expect(markup).toMatch(/<button[^>]*aria-pressed="true"[^>]*>视频系列<\/button>/);
    expect(markup).not.toMatch(/<button[^>]*>解说<\/button>/);
    expect(markup.match(hexColorRe)).toBeNull();
    expect(markup.match(tailwindPaletteRe)).toBeNull();
  });

  it("filters lookup candidates by category and resolves initial categories for video_series", () => {
    const candidates = [
      { id: "a", category: "anime" as const },
      { id: "m", category: "movie" as const },
      { id: "s", category: "series" as const },
      { id: "v", category: "video_series" as const },
      { id: "o", category: "other" as const },
      { id: "g", category: "game" as const },
    ];

    expect(filterLookupCandidatesByCategory(candidates, "all").map((c) => c.id)).toEqual(["a", "m", "s", "v", "o", "g"]);
    expect(filterLookupCandidatesByCategory(candidates, "video_series").map((c) => c.id)).toEqual(["a", "m", "s", "v", "o"]);
    expect(filterLookupCandidatesByCategory(candidates, "anime").map((c) => c.id)).toEqual(["a"]);
    expect(filterLookupCandidatesByCategory(candidates, "movie").map((c) => c.id)).toEqual(["m"]);
    expect(filterLookupCandidatesByCategory(candidates, "series").map((c) => c.id)).toEqual(["s"]);
    expect(filterLookupCandidatesByCategory(candidates, "game").map((c) => c.id)).toEqual(["g"]);
    expect(filterLookupCandidatesByCategory(candidates, "other").map((c) => c.id)).toEqual(["o"]);

    expect(resolveLookupCandidateInitialCategory({ candidateCategory: "other", categoryFilter: "video_series", lockedDomain: "watch" })).toBe("video_series");
    expect(resolveLookupCandidateInitialCategory({ candidateCategory: "anime", categoryFilter: "video_series", lockedDomain: "game" })).toBe("game");
    expect(resolveLookupCandidateInitialCategory({ candidateCategory: "game", categoryFilter: "all", lockedDomain: "watch" })).toBe("anime");
    expect(resolveLookupCandidateInitialCategory({ candidateCategory: "movie", categoryFilter: "all" })).toBe("movie");
    expect(resolveLookupCandidateInitialCategory({ candidateCategory: "series", categoryFilter: "series" })).toBe("series");
    expect(resolveLookupCandidateInitialCategory({ candidateCategory: "other", categoryFilter: "all" })).toBe("other");
  });
});

describe("FeedbackDialog clip visibility", () => {
  function renderFeedbackDialog(props: ComponentProps<typeof FeedbackDialog>) {
    dialogSsr.inlinePortal = true;
    try {
      return render(createElement(FeedbackDialog, props));
    } finally {
      dialogSsr.inlinePortal = false;
    }
  }

  it("excludes clips from reportable sources and copy when CLIPS_ENABLED is false", () => {
    const markup = renderFeedbackDialog({
      open: true,
      onOpenChange: () => {},
      context: { kind: "work", detail: workDetail },
      defaultType: "report_broken",
    });
    expect(markup).toContain(primaryVideo.title);
    if (!CLIPS_ENABLED) {
      expect(markup).not.toContain(clip.title);
      expect(markup).not.toContain("切片");
    }
  });

  it("omits the source kind switcher and keeps recording-only add_source when CLIPS_ENABLED is false", () => {
    const emptyStreamsWork: PublicWorkDetailDto = { ...workDetail, streams: [] };
    const markup = renderFeedbackDialog({
      open: true,
      onOpenChange: () => {},
      context: { kind: "work", detail: emptyStreamsWork },
      defaultType: "add_source",
    });
    if (!CLIPS_ENABLED) {
      expect(markup).not.toContain("补充来源类型");
      expect(markup).not.toContain("相关切片");
      expect(markup).not.toContain("切片");
      expect(markup).toContain("关联直播场次");
    }
  });
});
