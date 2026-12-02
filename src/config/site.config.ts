import type { WorkCategory, WorkDomain, WatchWorkStatus, GameWorkStatus, ThemeId, WorkStatus, TrackedUpRole } from "../shared/types";

export const THEME_STORAGE_KEY = "midori-archive-theme";

export const siteConfig = {
  name: "MidoriArchive",
  subtitle: "明前奶绿非官方直播档案站",
  streamerName: "明前奶绿",
  streamerUid: "2132180406",
  streamerRoomId: "25034104",
  timezone: "Asia/Shanghai",
  license: "MIT",
  phase: "S2 · 档案与工作台",
  repositoryUrl: "",
  disclaimer: "本站为粉丝维护的非官方开源直播档案索引站，绝不存储或分发任何音视频内容；点击视频或落点链接将直接跳转 B 站原稿件观看。",
  aboutPurpose: "接棒停更的看剧补档整理专栏，为同好保留明前奶绿的直播与作品追更记录。",
  aboutPrinciples: ["绝不存储或分发音视频", "所有视频直跳 B 站原稿件", "版权缺源时保留作品与场次档案", "尊重录播员、切片员与贡献者意愿"] as const,
  optOutNotice: "如不希望展示或收录链接，请通过公开联系方式告知 UID 或 BV 号；站长将按要求隐藏或永久移除并防止再次收录。",
  contributorRolePresets: ["专栏整理", "资料提供", "测试", "课代表", "视觉", "开发", "特别鸣谢"] as const,
  defaultTheme: "neutral-mint" as ThemeId,
  themes: [
    { id: "neutral-mint", label: "中性薄荷", description: "清爽的中性薄荷主题" },
    { id: "warm-paper", label: "暖纸笔记", description: "温暖的纸张主题" },
    { id: "midnight-tea", label: "深夜茶墨", description: "深色茶墨主题" },
  ] satisfies readonly { id: ThemeId; label: string; description: string }[],
  defaultStreamQuickTags: ["歌回", "杂谈", "电台", "梦境之花", "一起看", "特殊回"] as const,
  trackedUpRoles: { archiver: { label: "录播员" }, clipper: { label: "切片员" } } satisfies Record<TrackedUpRole, { label: string }>,
  workCategories: {
    game: { label: "游戏" }, anime: { label: "番剧" }, movie: { label: "电影" },
    series: { label: "剧集 / 纪录片" }, other: { label: "其他" },
  } satisfies Record<WorkCategory, { label: string }>,
  workStatuses: {
    in_progress: { label: "正在看" }, completed: { label: "已看完" }, completed_offline: { label: "已私下补完" },
    paused: { label: "断章中" }, dropped: { label: "已放弃" }, recurring: { label: "常驻" }, tried: { label: "浅尝 / 试玩" },
  } satisfies Record<WorkStatus, { label: string }>,
  watchStatuses: {
    in_progress: { label: "正在看" }, completed: { label: "已看完" }, completed_offline: { label: "已私下补完" }, paused: { label: "断章中" }, dropped: { label: "已放弃" },
  } satisfies Record<WatchWorkStatus, { label: string }>,
  gameStatuses: {
    in_progress: { label: "游玩中" }, completed: { label: "已通关" }, completed_offline: { label: "已私下通关" }, recurring: { label: "常驻" }, tried: { label: "浅尝 / 试玩" }, paused: { label: "暂搁" }, dropped: { label: "已放弃" },
  } satisfies Record<GameWorkStatus, { label: string }>,
} as const;

export function getWorkStatusLabel(status: WorkStatus, categoryOrDomain?: WorkCategory | WorkDomain): string {
  if (categoryOrDomain === "game") return siteConfig.gameStatuses[status].label;
  return (siteConfig.watchStatuses as Partial<Record<WorkStatus, { label: string }>>)[status]?.label ?? siteConfig.workStatuses[status].label;
}
