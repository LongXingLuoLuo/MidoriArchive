import type { PublicWorkStreamEntryDto, StreamVideoDto, WorkDto } from "@/shared/types";
import { resolveWorkAnchorAction } from "@/web/api/public";
import type {
  ClipCardData,
  RecordingSourceData,
  WorkCardData,
} from "@/web/components/domain";

export function encodeSvgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// 使用标准 SVG 命名灰阶构造本地静态 16:9 横图与 2:3 竖图，零硬编码色值、零外部图床依赖、零 404 请求
export const LANDSCAPE_COVER_PRIMARY = encodeSvgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">` +
    `<rect width="640" height="360" fill="gainsboro"/>` +
    `<rect x="24" y="24" width="592" height="312" rx="10" fill="whitesmoke" stroke="silver" stroke-width="2"/>` +
    `<line x1="24" y1="180" x2="616" y2="180" stroke="gainsboro" stroke-width="1.5"/>` +
    `<line x1="320" y1="24" x2="320" y2="336" stroke="gainsboro" stroke-width="1.5"/>` +
    `<circle cx="320" cy="180" r="64" fill="gainsboro" stroke="silver" stroke-width="2"/>` +
    `<polygon points="304,152 356,180 304,208" fill="dimgray"/>` +
    `<text x="48" y="64" font-family="sans-serif" font-size="18" font-weight="600" fill="dimgray">16:9 LANDSCAPE</text>` +
    `<text x="48" y="312" font-family="monospace" font-size="14" fill="gray">640 x 360 · ARCHIVE SAMPLE</text>` +
    `</svg>`,
);

export const LANDSCAPE_COVER_SECONDARY = encodeSvgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">` +
    `<rect width="640" height="360" fill="silver"/>` +
    `<rect x="32" y="32" width="576" height="296" rx="8" fill="gainsboro" stroke="gray" stroke-width="1.5"/>` +
    `<rect x="64" y="88" width="220" height="184" rx="6" fill="whitesmoke"/>` +
    `<rect x="312" y="104" width="248" height="20" rx="4" fill="gray"/>` +
    `<rect x="312" y="142" width="192" height="14" rx="4" fill="silver"/>` +
    `<rect x="312" y="170" width="216" height="14" rx="4" fill="silver"/>` +
    `<rect x="312" y="218" width="112" height="30" rx="4" fill="dimgray"/>` +
    `<text x="64" y="70" font-family="monospace" font-size="14" fill="dimgray">CLIP FRAME · 16:9</text>` +
    `</svg>`,
);

export const PORTRAIT_POSTER_SAMPLE = encodeSvgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 540">` +
    `<rect width="360" height="540" fill="dimgray"/>` +
    `<rect x="20" y="20" width="320" height="500" rx="10" fill="gainsboro" stroke="silver" stroke-width="2"/>` +
    `<rect x="44" y="52" width="272" height="316" rx="6" fill="silver"/>` +
    `<circle cx="180" cy="210" r="56" fill="whitesmoke"/>` +
    `<rect x="44" y="396" width="212" height="18" rx="4" fill="dimgray"/>` +
    `<rect x="44" y="428" width="148" height="14" rx="4" fill="gray"/>` +
    `<text x="44" y="486" font-family="monospace" font-size="14" fill="dimgray">2:3 POSTER FALLBACK</text>` +
    `</svg>`,
);

export const SAMPLE_WORKS: readonly (WorkCardData & Pick<WorkDto, "progressSummary">)[] = [
  {
    id: "dev-work-1",
    slug: "dev-sample-landscape",
    title: "甄嬛传 · 16:9 标准横图与追更进度",
    category: "series",
    coverUrl: LANDSCAPE_COVER_PRIMARY,
    posterUrl: PORTRAIT_POSTER_SAMPLE,
    status: "in_progress",
    currentEpisode: 18,
    totalEpisodes: 76,
    progressSummary: null,
    streamCount: 6,
    activeVideoStreamCount: 6,
  },
  {
    id: "dev-work-2",
    slug: "dev-sample-poster-long-title",
    title:
      "缺失横版封面时自动以 2:3 竖版海报虚化铺底居中兜底的超长中英文混合标题校验示例（Director's Cut Extended Edition 2026）",
    category: "movie",
    coverUrl: null,
    posterUrl: PORTRAIT_POSTER_SAMPLE,
    status: "completed",
    currentEpisode: 2,
    totalEpisodes: 2,
    progressSummary: null,
    streamCount: 2,
    activeVideoStreamCount: 2,
  },
  {
    id: "dev-work-3",
    slug: "dev-sample-no-cover-no-video",
    title: "无封面占位与右上角暖琥珀缺源警示、右下角自身进度校验",
    category: "anime",
    coverUrl: null,
    posterUrl: null,
    status: "paused",
    currentEpisode: 4,
    totalEpisodes: 12,
    progressSummary: null,
    streamCount: 3,
    activeVideoStreamCount: 0,
  },
  {
    id: "dev-work-4",
    slug: "dev-sample-paused-no-progress",
    title: "断章中弱态徽标与零底沿进度条边界校验",
    category: "game",
    coverUrl: LANDSCAPE_COVER_SECONDARY,
    posterUrl: null,
    status: "paused",
    currentEpisode: null,
    totalEpisodes: null,
    progressSummary: "主线进行中 · 暂停探索",
    streamCount: 1,
    activeVideoStreamCount: 1,
  },
];

export const SAMPLE_WATCH_WORKS: readonly (WorkCardData & Pick<WorkDto, "progressSummary">)[] = [
  {
    id: "dev-watch-in-progress",
    slug: "dev-watch-in-progress",
    title: "甄嬛传 · 16:9 标准横图与正在看追更进度",
    category: "series",
    coverUrl: LANDSCAPE_COVER_PRIMARY,
    posterUrl: PORTRAIT_POSTER_SAMPLE,
    status: "in_progress",
    currentEpisode: 18,
    totalEpisodes: 76,
    progressSummary: null,
    streamCount: 6,
    activeVideoStreamCount: 6,
  },
  {
    id: "dev-watch-completed",
    slug: "dev-watch-completed",
    title:
      "缺失横版封面时自动以 2:3 竖版海报虚化铺底居中兜底的超长中英文混合标题校验示例（Director's Cut Extended Edition 2026）",
    category: "movie",
    coverUrl: null,
    posterUrl: PORTRAIT_POSTER_SAMPLE,
    status: "completed",
    currentEpisode: 2,
    totalEpisodes: 2,
    progressSummary: null,
    streamCount: 2,
    activeVideoStreamCount: 2,
  },
  {
    id: "dev-watch-completed-offline",
    slug: "dev-watch-completed-offline",
    title: "漫长的季节 · 已私下补完（双勾图标并保留真实直播进度条）",
    category: "series",
    coverUrl: LANDSCAPE_COVER_SECONDARY,
    posterUrl: PORTRAIT_POSTER_SAMPLE,
    status: "completed_offline",
    currentEpisode: 18,
    totalEpisodes: 76,
    progressSummary: null,
    streamCount: 5,
    activeVideoStreamCount: 5,
  },
  {
    id: "dev-watch-paused",
    slug: "dev-watch-paused",
    title: "断章中 · 无封面占位与右上角暖琥珀暂缺录播告警",
    category: "anime",
    coverUrl: null,
    posterUrl: null,
    status: "paused",
    currentEpisode: 4,
    totalEpisodes: 12,
    progressSummary: null,
    streamCount: 3,
    activeVideoStreamCount: 0,
  },
  {
    id: "dev-watch-dropped",
    slug: "dev-watch-dropped",
    title: "深夜异世界新番 · 已放弃禁止图标与零进度条校验",
    category: "anime",
    coverUrl: LANDSCAPE_COVER_PRIMARY,
    posterUrl: null,
    status: "dropped",
    currentEpisode: 3,
    totalEpisodes: 24,
    progressSummary: null,
    streamCount: 1,
    activeVideoStreamCount: 1,
  },
];

export const SAMPLE_GAME_WORKS: readonly (WorkCardData & Pick<WorkDto, "progressSummary">)[] = [
  {
    id: "dev-game-in-progress",
    slug: "dev-game-in-progress",
    title: "黑神话：悟空 · 主线游玩推进",
    category: "game",
    coverUrl: LANDSCAPE_COVER_PRIMARY,
    posterUrl: PORTRAIT_POSTER_SAMPLE,
    status: "in_progress",
    currentEpisode: null,
    totalEpisodes: null,
    progressSummary: "第四回 · 盘丝岭探索中",
    streamCount: 7,
    activeVideoStreamCount: 7,
  },
  {
    id: "dev-game-completed",
    slug: "dev-game-completed",
    title: "双影奇境 · 主线全程已通关",
    category: "game",
    coverUrl: LANDSCAPE_COVER_SECONDARY,
    posterUrl: null,
    status: "completed",
    currentEpisode: null,
    totalEpisodes: null,
    progressSummary: "主线全章节通关 · 隐藏支线全清",
    streamCount: 5,
    activeVideoStreamCount: 5,
  },
  {
    id: "dev-game-completed-offline",
    slug: "dev-game-completed-offline",
    title: "艾尔登法环 · 已私下通关与 2:3 竖图兜底",
    category: "game",
    coverUrl: null,
    posterUrl: PORTRAIT_POSTER_SAMPLE,
    status: "completed_offline",
    currentEpisode: null,
    totalEpisodes: null,
    progressSummary: "台下补完黄金树幽影 DLC 终局与全追忆 Boss 挑战记录（超长摘要截断校验）",
    streamCount: 4,
    activeVideoStreamCount: 4,
  },
  {
    id: "dev-game-recurring",
    slug: "dev-game-recurring",
    title: "雀魂麻将 · 常驻保留项目",
    category: "game",
    coverUrl: LANDSCAPE_COVER_PRIMARY,
    posterUrl: null,
    status: "recurring",
    currentEpisode: null,
    totalEpisodes: null,
    progressSummary: "雀豪二星 · 不定期水友赛与段位冲分",
    streamCount: 18,
    activeVideoStreamCount: 18,
  },
  {
    id: "dev-game-tried",
    slug: "dev-game-tried",
    title: "苏丹的游戏 · 浅尝试玩体验回",
    category: "game",
    coverUrl: LANDSCAPE_COVER_SECONDARY,
    posterUrl: null,
    status: "tried",
    currentEpisode: null,
    totalEpisodes: null,
    progressSummary: "单场尝鲜试玩两轮周目 · 体验核心机制",
    streamCount: 1,
    activeVideoStreamCount: 1,
  },
  {
    id: "dev-game-paused",
    slug: "dev-game-paused",
    title: "博德之门 3 · 第二章暂搁待续",
    category: "game",
    coverUrl: LANDSCAPE_COVER_PRIMARY,
    posterUrl: null,
    status: "paused",
    currentEpisode: null,
    totalEpisodes: null,
    progressSummary: "幽影诅咒之地探索中断 · 档期排开后继续",
    streamCount: 6,
    activeVideoStreamCount: 6,
  },
  {
    id: "dev-game-dropped",
    slug: "dev-game-dropped",
    title: "深夜恐怖逃生试炼 · 已放弃且暂缺录播",
    category: "game",
    coverUrl: null,
    posterUrl: null,
    status: "dropped",
    currentEpisode: null,
    totalEpisodes: null,
    progressSummary: "高能跳脸过多 · 放弃后续流程（无可用录播叠加警示）",
    streamCount: 1,
    activeVideoStreamCount: 0,
  },
];

export const JUMP_LEVEL_EXAMPLES = [
  {
    code: "L1",
    description: "独立切片/单作品整稿，直接跳稿件",
    action: resolveWorkAnchorAction("BV1xx411c7mD", { level: 1 }),
    uploaderName: "奶绿录播组",
  },
  {
    code: "L2",
    description: "多分 P 录播直达对应分 P",
    action: resolveWorkAnchorAction("BV1xx411c7mD", { level: 2, page: 2 }),
    uploaderName: "奶绿录播组",
  },
  {
    code: "L3",
    description: "精准空降指定分 P 与时间戳",
    action: resolveWorkAnchorAction("BV1xx411c7mD", {
      level: 3,
      page: 1,
      startSec: 860,
    }),
    uploaderName: "小绿茶档案馆",
  },
  {
    code: "L4",
    description: "仅有原稿无精准定位，自动降级为描边按钮",
    action: resolveWorkAnchorAction("BV1xx411c7mD", { level: 4 }),
    uploaderName: "野生录播员",
  },
] as const;

export const SAMPLE_RECORDINGS: readonly RecordingSourceData[] = [
  {
    id: "dev-rec-1",
    bvid: "BV1xx411c7mD",
    title: "【明前奶绿录播】2026-04-12 晚间一起看 · 单 P 完整版",
    uploaderName: "奶绿录播组",
    availability: "active",
    pages: [{ page: 1 }],
  },
  {
    id: "dev-rec-2",
    bvid: "BV1yy411c7mE",
    title:
      "【明前奶绿高码率多 P 全程留档】超长录播标题截断测试：前半场杂谈 + 中段一起看经典悬疑剧集第 17-19 集 + 深夜点歌回完整高码录屏",
    uploaderName: "一个名字非常非常长的多机位高清录播归档员一号机",
    availability: "active",
    pages: [{ page: 1 }, { page: 2 }, { page: 3 }, { page: 4 }],
  },
  {
    id: "dev-rec-3",
    bvid: "BV1zz411c7mF",
    title: "【已失效原稿】2025-11-08 一起看版权下架留档记录",
    uploaderName: "历史录播员",
    availability: "broken",
    pages: [{ page: 1 }, { page: 2 }],
  },
];

export const WATCHLIST_WORK_ID = "dev-work-1";

function createWatchlistVideo(
  id: string,
  title: string,
  uploaderName: string,
  options?: {
    bvid?: string;
    availability?: StreamVideoDto["availability"];
    uploaderUid?: string | null;
    coverUrl?: string | null;
    partIndex?: number | null;
    partLabel?: string | null;
    pages?: StreamVideoDto["pages"];
    workAnchors?: StreamVideoDto["workAnchors"];
  },
): StreamVideoDto {
  return {
    id,
    streamId: "dev-stream-1",
    partIndex: options?.partIndex ?? null,
    partLabel: options?.partLabel ?? null,
    bvid: options?.bvid ?? "BV1xx411c7mD",
    title,
    uploaderName,
    availability: options?.availability ?? "active",
    uploaderUid: options?.uploaderUid ?? null,
    coverUrl: options?.coverUrl ?? null,
    pages: options?.pages ?? [],
    workAnchors: options?.workAnchors ?? {},
    chapterNotes: null,
    lastCheckedAt: null,
    createdAt: "",
    updatedAt: "",
  };
}

const watchlistPrimary = createWatchlistVideo(
  "primary",
  "【明前奶绿录播】2026-04-12 一起看甄嬛传（主源高码全程）",
  "奶绿录播组",
  {
    bvid: "BV1xx411c7mD",
    coverUrl: LANDSCAPE_COVER_PRIMARY,
    uploaderUid: "3546669201656045",
    pages: [{ page: 1, part: "P1 完整全程", durationSec: 7200 }],
    workAnchors: {
      [WATCHLIST_WORK_ID]: { level: 3, page: 1, startSec: 860 },
    },
  },
);

const watchlistPrimaryNoUid = createWatchlistVideo(
  "primary-no-uid",
  "主录播（无 UID）",
  "野生录播员",
  {
    workAnchors: {
      [WATCHLIST_WORK_ID]: { level: 4 },
    },
  },
);

const watchlistBackup = createWatchlistVideo(
  "backup",
  "【明前奶绿补档】2026-04-12 晚间场多 P 分段版",
  "小绿茶档案馆",
  {
    bvid: "BV1yy411c7mE",
    coverUrl: LANDSCAPE_COVER_SECONDARY,
    uploaderUid: "208259",
    pages: [
      { page: 1, part: "P1 开场杂谈", durationSec: 1800 },
      { page: 2, part: "P2 一起看甄嬛传", durationSec: 5400 },
    ],
    workAnchors: {
      [WATCHLIST_WORK_ID]: { level: 2, page: 2 },
    },
  },
);

const watchlistBroken = createWatchlistVideo(
  "broken",
  "【已失效原稿】2026-04-12 早期录播留档",
  "历史录播员",
  {
    bvid: "BV1zz411c7mF",
    availability: "broken",
  },
);

const watchlistParts = [1, 3].map((partIndex) => ({
  ...createWatchlistVideo(
    `multipart-${partIndex}`,
    `分段录播 第 ${partIndex} 段`,
    "分段录播组",
    {
      uploaderUid: "208259",
      coverUrl: LANDSCAPE_COVER_SECONDARY,
      partIndex,
      partLabel: partIndex === 1 ? "上半场" : "下半场",
    },
  ),
  streamId: "dev-stream-multipart",
}));

export const WATCHLIST_EXAMPLES: readonly PublicWorkStreamEntryDto[] = [
  {
    streamId: "dev-stream-1",
    streamDate: "2026-04-12",
    startTime: "20:00",
    durationSec: 7200,
    title: "一起看甄嬛传",
    quickTags: [],
    episodeEnd: 18,
    progressNote: "EP17-18 滴血验亲",
    videos: [watchlistPrimary, watchlistBackup, watchlistBroken],
    primaryVideo: watchlistPrimary,
    primaryAnchor: { level: 3, page: 1, startSec: 860 },
    hasActiveVideo: true,
  },
  {
    streamId: "dev-stream-multipart",
    streamDate: "2026-04-12",
    startTime: "21:00",
    durationSec: 7200,
    title: "分段录播（第 2 段缺失）",
    quickTags: [],
    episodeEnd: null,
    progressNote: null,
    videos: watchlistParts,
    primaryVideo: watchlistParts[0],
    primaryAnchor: null,
    hasActiveVideo: true,
  },
  {
    streamId: "dev-stream-2",
    streamDate: "2026-04-13",
    startTime: "20:00",
    durationSec: 5400,
    title: "一起看续集（无范围胶囊对照与无 UID 作者名）",
    quickTags: [],
    episodeEnd: null,
    progressNote: null,
    videos: [watchlistPrimaryNoUid],
    primaryVideo: watchlistPrimaryNoUid,
    primaryAnchor: { level: 4 },
    hasActiveVideo: true,
  },
  {
    streamId: "dev-stream-3",
    streamDate: "2026-04-14",
    startTime: null,
    durationSec: null,
    title: "失效录播留档（静默兜底 EP20）",
    quickTags: [],
    episodeEnd: 20,
    progressNote: null,
    videos: [watchlistBroken],
    primaryVideo: null,
    primaryAnchor: null,
    hasActiveVideo: false,
  },
  {
    streamId: "dev-stream-4",
    streamDate: "2026-04-15",
    startTime: null,
    durationSec: null,
    title: "暂缺录播",
    quickTags: [],
    episodeEnd: null,
    progressNote: null,
    videos: [],
    primaryVideo: null,
    primaryAnchor: null,
    hasActiveVideo: false,
  },
];

export const SAMPLE_BROKEN_RECORDINGS: readonly RecordingSourceData[] = [
  {
    id: "dev-broken-1",
    bvid: "BV1aa411c7mA",
    title: "【录播】2025-10-01 电影夜全程（因版权声明失效）",
    uploaderName: "录播员甲",
    availability: "broken",
    pages: [{ page: 1 }],
  },
  {
    id: "dev-broken-2",
    bvid: "BV1bb411c7mB",
    title:
      "【高码备源】超长失效标题防撑爆校验：2025-10-01 补档备用源第二机位原画质完整版（已下架）",
    uploaderName: "录播员乙",
    availability: "broken",
    pages: [{ page: 1 }, { page: 2 }, { page: 3 }],
  },
  {
    id: "dev-broken-3",
    bvid: "BV1cc411c7mC",
    title: "【录播】2025-10-01 音频回溯备档",
    uploaderName: "录播员丙",
    availability: "broken",
    pages: [{ page: 1 }],
  },
];

export const SAMPLE_CLIPS: readonly ClipCardData[] = [
  {
    id: "dev-clip-1",
    bvid: "BV1xx411c7mD",
    title: "【切片】三分钟精剪名场面：弹幕瞬间刷屏",
    uploaderName: "奶绿切片机",
    uploaderUid: "3546669201656045",
    coverUrl: LANDSCAPE_COVER_SECONDARY,
    durationSec: 222,
    pubDate: "2026-04-13T12:00:00Z",
  },
  {
    id: "dev-clip-2",
    bvid: "BV1yy411c7mE",
    title:
      "【超长标题与超一小时时长角标验证】全剧终名台词高能复盘合集：从第一集伏笔一路拆解到最终回完整精华（含弹幕反应）",
    uploaderName: "一个名字非常长的深夜手工精细剪辑切片员",
    coverUrl: LANDSCAPE_COVER_PRIMARY,
    durationSec: 4095,
    pubDate: "2026-04-10T08:30:00Z",
  },
  {
    id: "dev-clip-3",
    bvid: "BV1zz411c7mF",
    title: "无封面图且无时长数据时不显示角标（零角标态验证）",
    uploaderName: "极简切片站",
    coverUrl: null,
    durationSec: null,
    pubDate: "2026-04-02T19:45:00Z",
  },
];
