import type { StreamCategory, SegmentType, WorkCategory, SourceType, ThemeId, WorkProgressStatus } from "../shared/types";

export const THEME_STORAGE_KEY = "midori-archive-theme";

export const siteConfig = {
  name: "MidoriArchive",
  subtitle: "明前奶绿非官方直播档案站",
  streamerName: "明前奶绿",
  timezone: "Asia/Shanghai",
  license: "MIT",
  phase: "Phase 1 · M2",
  repositoryUrl: "",
  disclaimer: "本站为粉丝维护的非官方开源直播档案索引站，绝不存储或分发任何音视频内容；点击时间轴将直接跳转 B 站原稿件观看。",
  aboutPurpose: "面向粉丝开源归档明前奶绿的过往直播记录，提供精确时间轴空降和跨场作品进度追踪。",
  aboutPrinciples: ["绝不存储或分发音视频", "录播外链跳转 B 站原稿件", "多录播源客观平等展示", "元数据与社区共创透明可追溯"] as const,
  contributorRolePresets: ["课代表", "补档", "校对", "开发", "视觉", "特别鸣谢"] as const,
  defaultTheme: "neutral-mint" as ThemeId,
  themes: [
    { id: "neutral-mint", label: "中性薄荷", description: "清爽的中性薄荷主题" },
    { id: "warm-paper", label: "暖纸笔记", description: "温暖的纸张主题" },
    { id: "midnight-tea", label: "深夜茶墨", description: "深色茶墨主题" },
  ] satisfies readonly { id: ThemeId; label: string; description: string }[],
  streamCategories: {
    game: { label: "游戏" }, movie: { label: "电影" }, anime: { label: "番剧" },
    tokusatsu: { label: "特摄" }, chat: { label: "杂谈" }, singing: { label: "歌回" },
    watch_together: { label: "一起看视频" }, dream_flower: { label: "梦境之花" },
    radio: { label: "电台" }, collab: { label: "联动" }, special: { label: "特殊" },
  } satisfies Record<StreamCategory, { label: string }>,
  segmentTypes: {
    opening: { label: "开场" }, chat: { label: "杂谈" }, main: { label: "正片" },
    interaction: { label: "互动" }, break: { label: "休息" }, collab: { label: "联动" }, ending: { label: "道别" },
  } satisfies Record<SegmentType, { label: string }>,
  workCategories: {
    game: { label: "游戏" }, anime: { label: "番剧" }, movie: { label: "电影" },
    tokusatsu: { label: "特摄" }, drama: { label: "剧集 / 纪录片" },
    book: { label: "书籍 / 漫画" }, other: { label: "其他" },
  } satisfies Record<WorkCategory, { label: string }>,
  sourceTypes: {
    official: { label: "官方录播" }, archive_group: { label: "民间录播" },
    wild_backup: { label: "补档" }, clip: { label: "切片" },
  } satisfies Record<SourceType, { label: string }>,
  workStatuses: {
    planned: { label: "计划中" }, in_progress: { label: "正在看" }, completed: { label: "已看完" },
    paused: { label: "断章中" }, dropped: { label: "已弃坑" },
  } satisfies Record<WorkProgressStatus, { label: string }>,
} as const;
