import type { SegmentCategory, SourceType, ThemeId, WorkProgressStatus } from "../shared/types";

export const THEME_STORAGE_KEY = "midori-archive-theme";

export const siteConfig = {
  name: "MidoriArchive",
  subtitle: "明前奶绿非官方直播档案站",
  streamerName: "明前奶绿",
  timezone: "Asia/Shanghai",
  license: "MIT",
  phase: "Phase 1 · M1",
  repositoryUrl: "",
  disclaimer: "本站为粉丝维护的非官方开源直播档案索引站，绝不存储或分发任何音视频内容；点击时间轴将直接跳转 B 站原稿件观看。",
  defaultTheme: "neutral-mint" as ThemeId,
  themes: [
    { id: "neutral-mint", label: "中性薄荷", description: "清爽的中性薄荷主题" },
    { id: "warm-paper", label: "暖纸笔记", description: "温暖的纸张主题" },
    { id: "midnight-tea", label: "深夜茶墨", description: "深色茶墨主题" },
  ] satisfies readonly { id: ThemeId; label: string; description: string }[],
  categories: {
    watch: { label: "看剧" }, game: { label: "打游戏" }, book: { label: "读书" },
    chat: { label: "杂谈" }, highlight: { label: "名场面" }, other: { label: "其他" },
  } satisfies Record<SegmentCategory, { label: string }>,
  sourceTypes: {
    official: { label: "官方录播" }, archive_group: { label: "录播组" },
    wild_backup: { label: "野生补档" }, clip: { label: "切片" },
  } satisfies Record<SourceType, { label: string }>,
  workStatuses: {
    planned: { label: "计划中" }, in_progress: { label: "进行中" }, completed: { label: "已完成" },
    paused: { label: "暂停" }, dropped: { label: "已放弃" },
  } satisfies Record<WorkProgressStatus, { label: string }>,
  defaultArchiveGroups: [
    { name: "录播组待维护", uid: "", note: "占位配置，待维护" },
  ] satisfies readonly { name: string; uid: string; note?: string }[],
} as const;
