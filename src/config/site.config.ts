import type { AboutPageConfig, WorkCategory, WorkDomain, WatchWorkStatus, GameWorkStatus, ThemeId, WorkStatus, TrackedUpRole } from "../shared/types";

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
  repositoryUrl: "https://github.com/LongXingLuoLuo/MidoriArchive",
  disclaimer: "本站为粉丝维护的非官方开源直播档案索引站，绝不存储或分发任何音视频内容；点击视频或落点链接将直接跳转 B 站原稿件观看。",
  aboutPurpose: "接棒停更的看剧补档整理专栏，为同好保留明前奶绿的直播与作品追更记录。",
  aboutPrinciples: ["绝不存储或分发音视频", "所有视频直跳 B 站原稿件", "版权缺源时保留作品与场次档案", "尊重录播员、切片员与贡献者意愿"] as const,
  optOutNotice: "如不希望展示或收录链接，请通过公开联系方式告知 UID 或 BV 号；站长将按要求隐藏或永久移除并防止再次收录。",
  contributorRolePresets: ["专栏整理", "资料提供", "测试", "课代表", "视觉", "开发", "特别鸣谢"] as const,
  defaultTheme: "light" as ThemeId,
  themes: [
    { id: "light", label: "亮色", description: "纯净浅灰白主题" },
    { id: "dark", label: "暗色", description: "纯粹深黑暗色主题" },
  ] satisfies readonly { id: ThemeId; label: string; description: string }[],
  defaultStreamQuickTags: ["歌回", "杂谈", "电台", "梦境之花", "一起看", "特殊回"] as const,
  trackedUpRoles: { archiver: { label: "录播员" }, clipper: { label: "切片员" } } satisfies Record<TrackedUpRole, { label: string }>,
  workCategories: {
    game: { label: "游戏" }, anime: { label: "番剧" }, movie: { label: "电影" },
    series: { label: "剧集 / 纪录片" }, video_series: { label: "视频系列" }, other: { label: "其他" },
  } satisfies Record<WorkCategory, { label: string }>,
  workStatuses: {
    in_progress: { label: "正在看" }, completed: { label: "已看完" }, paused: { label: "已搁置" }, recurring: { label: "常驻" },
  } satisfies Record<WorkStatus, { label: string }>,
  watchStatuses: {
    in_progress: { label: "正在看" }, completed: { label: "已看完" }, paused: { label: "已搁置" },
  } satisfies Record<WatchWorkStatus, { label: string }>,
  gameStatuses: {
    in_progress: { label: "游玩中" }, completed: { label: "已通关" }, recurring: { label: "常驻" }, paused: { label: "已搁置" },
  } satisfies Record<GameWorkStatus, { label: string }>,
} as const;

export const DEFAULT_ABOUT_PAGE_CONFIG: AboutPageConfig = {
  heroImageUrl: null,
  pageTitle: siteConfig.name,
  pageSubtitle: siteConfig.subtitle,
  streamerName: siteConfig.streamerName,
  streamerUid: siteConfig.streamerUid,
  streamerRoomId: siteConfig.streamerRoomId,
  streamerAvatarUrl: null,
  introBody:
    `过去 B 站上由同好手工维护的「${siteConfig.streamerName}」看剧补档整理专栏因精力负担较重而停更；本站希望以更轻量的整理方式接棒，把看剧、看番、看电影与打游戏的直播与补档脉络持续保存下来，方便同好随时按作品与日期回看。`,
  principles: [...siteConfig.aboutPrinciples],
  showStats: true,
  creditsIntro: "感谢长期留存完整录播与剪辑精彩切片的各位 UP 主；本站仅提供直达 B 站原稿与个人主页的外链。",
  contributorsIntro: "感谢原看剧整理专栏作者，以及提供资料、协助测试、整理课代表目录与参与项目建设的各位同好。",
  openDataCredits: [
    { id: "bilibili", name: "Bilibili", url: "https://www.bilibili.com/", desc: "直播录播与切片原稿件承载平台，本站仅提供直达原稿外链。" },
    { id: "danmakus", name: "Danmakus", url: "", desc: "历史直播时间与标题元数据曾得益于 Danmakus，现已由本站自建存档服务接管。" },
    { id: "bangumi", name: "Bangumi", url: "https://bgm.tv/", desc: "番剧、剧集与作品中文译名及条目信息参考来源。" },
    { id: "tmdb", name: "TMDB", url: "https://www.themoviedb.org/", desc: "电影、剧集与番剧横竖封面海报及集数信息参考来源。" },
    { id: "steam", name: "Steam", url: "https://store.steampowered.com/", desc: "游戏条目信息、横版封面与发行日期参考来源。" },
    { id: "anilist", name: "AniList", url: "https://anilist.co/", desc: "动画作品横版封面与海报补充参考来源。" },
    { id: "igdb", name: "IGDB", url: "https://www.igdb.com/", desc: "游戏条目信息、别名、发行日期及横竖封面截图参考来源。" },
    { id: "vndb", name: "VNDB", url: "https://vndb.org/", desc: "视觉小说游戏条目信息、多语译名与封面截图参考来源。" },
    { id: "steamgriddb", name: "SteamGridDB", url: "https://www.steamgriddb.com/", desc: "游戏横竖封面、海报与 Hero 背景图补充参考来源。" },
  ],
  openDataFootnote: "作品影视资料与封面信息部分参考自 TMDB 公开数据服务，本站与 TMDB 无官方隶属或认证关系。",
  faqIntro: "整理了站内使用方式、补档规范、版权处理与反馈协助等常见说明。",
  faqs: [
    {
      id: "video-redirect",
      question: "为什么站内点击视频会跳转到 B 站，不能直接在线播放？",
      answer: "MidoriArchive 定位为纯索引与目录整理站，**绝不下载、存储、代理或转码任何音视频内容**。所有录播与切片均通过外链直跳 B 站原稿件（支持按分 P 与空降时间戳直达），最大程度尊重原作者与平台版权。",
    },
    {
      id: "missing-source",
      question: "为什么部分场次或作品显示「暂缺录播」或没有跳转链接？",
      answer: "录播稿件可能因版权原因下架、UP 主自行删除或暂未被收录。按照本站原则，即使录播源失效，我们仍会完整保留该场次的日期、作品进度与幸存切片记录，避免观影与游戏脉络断档。",
    },
    {
      id: "progress-and-anchors",
      question: "作品卡片上的「进度」和直播里的「空降落点」是怎么整理的？",
      answer: "直播记录结合自动开下播台账与人工审核整理；同一场直播可能包含多部作品或多段分段录播，管理员会为每部作品标出对应分 P 与起止时间点，点击即可直达对应段落。",
    },
    {
      id: "feedback",
      question: "发现漏场、集数标错、缺有效源，或者有改进建议怎么反馈？",
      answer: "可点击顶部「更多 → 反馈与协助」或关于页入口免登录提交纠错与补充线索；反馈回执会保存在当前浏览器本地，管理员审核处理后可在「我的反馈记录」查看处理进展与站长回复。",
    },
    {
      id: "opt-out",
      question: "我是录播员 / 切片 UP 主，不希望被展示或收录怎么办？",
      answer: "请参考下方的「UP 主意愿与移除说明」，通过反馈入口或公开仓库告知 B 站 UID 或指定 BV 号。站长可根据你的意愿仅隐藏致谢页展示，或彻底移除相关链接并加入过滤名单防止后续再次收录。",
    },
    {
      id: "contribute",
      question: "如果我也想帮忙整理课代表目录或补充历史档案，可以怎么参与？",
      answer: "欢迎通过「反馈与协助」提交漏场线索、分 P 时间轴或更正信息；如需长期参与协同维护或贡献代码，也可通过反馈留言联系站长。",
    },
  ],
  optOutTitle: "UP 主意愿与移除说明",
  optOutNotice: siteConfig.optOutNotice,
  optOutHideTitle: "仅隐藏关于页致谢展示",
  optOutHideDesc: "若允许保留稿件外链但希望低调不露面，告知 UID 后将立即隐藏致谢展示。",
  optOutRemoveTitle: "彻底移除链接并停止再次收录",
  optOutRemoveDesc: "提供 B 站 UID 或指定 BV 号后，将清理站内全部相关录播、切片与目录外链，并加入过滤名单避免后续再次收录。",
  disclaimer: siteConfig.disclaimer,
  license: siteConfig.license,
  repositoryUrl: siteConfig.repositoryUrl,
};

export function getWorkStatusLabel(status: WorkStatus, categoryOrDomain?: WorkCategory | WorkDomain): string {
  if (categoryOrDomain === "game") return siteConfig.gameStatuses[status].label;
  return (siteConfig.watchStatuses as Partial<Record<WorkStatus, { label: string }>>)[status]?.label ?? siteConfig.workStatuses[status].label;
}
