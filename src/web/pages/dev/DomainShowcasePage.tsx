import { useState } from "react";
import { Film, Layers, Scissors, Video } from "lucide-react";
import type { PublicWorkStreamEntryDto, StreamVideoDto } from "@/shared/types";
import { resolveWorkAnchorAction } from "@/web/api/public";
import {
  BrokenRecordingsDisclosure,
  ClipCard,
  ClipCardSkeleton,
  RecordingJumpButton,
  RecordingMissingNotice,
  RecordingSourceRow,
  WatchlistRow,
  WorkCard,
  WorkCardSkeleton,
  WorkCompactRow,
  type ClipCardData,
  type RecordingSourceData,
  type WorkCardData,
} from "@/web/components/domain";
import { Badge, Button, Switch } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

type ShowcaseDensity = "default" | "compact";

function encodeSvgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// 使用标准 SVG 命名灰阶构造本地静态 16:9 横图与 2:3 竖图，零硬编码色值、零外部图床依赖、零 404 请求
const LANDSCAPE_COVER_PRIMARY = encodeSvgDataUri(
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

const LANDSCAPE_COVER_SECONDARY = encodeSvgDataUri(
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

const PORTRAIT_POSTER_SAMPLE = encodeSvgDataUri(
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

const SAMPLE_WORKS: readonly WorkCardData[] = [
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
    streamCount: 1,
    activeVideoStreamCount: 1,
  },
];

const JUMP_LEVEL_EXAMPLES = [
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

const SAMPLE_RECORDINGS: readonly RecordingSourceData[] = [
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

const WATCHLIST_WORK_ID = "dev-work-1";
const watchlistVideo = (
  id: string,
  title: string,
  uploaderName: string,
  options?: {
    bvid?: string;
    availability?: StreamVideoDto["availability"];
    uploaderUid?: string | null;
    pages?: StreamVideoDto["pages"];
    workAnchors?: StreamVideoDto["workAnchors"];
  },
): StreamVideoDto => ({
  id,
  streamId: "dev-stream-1",
  bvid: options?.bvid ?? "BV1xx411c7mD",
  title,
  uploaderName,
  availability: options?.availability ?? "active",
  uploaderUid: options?.uploaderUid ?? null,
  coverUrl: null,
  pages: options?.pages ?? [],
  workAnchors: options?.workAnchors ?? {},
  chapterNotes: null,
  lastCheckedAt: null,
  createdAt: "",
  updatedAt: "",
});
const watchlistPrimary = watchlistVideo(
  "primary",
  "【明前奶绿录播】2026-04-12 一起看甄嬛传（主源高码全程）",
  "奶绿录播组",
  {
    bvid: "BV1xx411c7mD",
    uploaderUid: "3546669201656045",
    pages: [{ page: 1, part: "P1 完整全程", durationSec: 7200 }],
    workAnchors: {
      [WATCHLIST_WORK_ID]: { level: 3, page: 1, startSec: 860 },
    },
  },
);
const watchlistPrimaryNoUid = watchlistVideo(
  "primary-no-uid",
  "主录播（无 UID）",
  "野生录播员",
  {
    workAnchors: {
      [WATCHLIST_WORK_ID]: { level: 4 },
    },
  },
);
const watchlistBackup = watchlistVideo(
  "backup",
  "【明前奶绿补档】2026-04-12 晚间场多 P 分段版",
  "小绿茶档案馆",
  {
    bvid: "BV1yy411c7mE",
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
const watchlistBroken = watchlistVideo(
  "broken",
  "【已失效原稿】2026-04-12 早期录播留档",
  "历史录播员",
  {
    bvid: "BV1zz411c7mF",
    availability: "broken",
  },
);
const WATCHLIST_EXAMPLES: PublicWorkStreamEntryDto[] = [
  {
    streamId: "dev-stream-1", streamDate: "2026-04-12", startTime: "20:00",
    durationSec: 7200, title: "一起看甄嬛传", quickTags: [], episodeEnd: 18,
    progressNote: "EP17-18 滴血验亲", videos: [watchlistPrimary, watchlistBackup, watchlistBroken],
    primaryVideo: watchlistPrimary, primaryAnchor: { level: 3, page: 1, startSec: 860 },
    hasActiveVideo: true,
  },
  {
    streamId: "dev-stream-2", streamDate: "2026-04-13", startTime: "20:00",
    durationSec: 5400, title: "一起看续集（无范围胶囊对照与无 UID 作者名）", quickTags: [], episodeEnd: null,
    progressNote: null, videos: [watchlistPrimaryNoUid], primaryVideo: watchlistPrimaryNoUid,
    primaryAnchor: { level: 4 }, hasActiveVideo: true,
  },
  {
    streamId: "dev-stream-3", streamDate: "2026-04-14", startTime: null,
    durationSec: null, title: "失效录播留档（静默兜底 EP20）", quickTags: [], episodeEnd: 20,
    progressNote: null, videos: [watchlistBroken], primaryVideo: null,
    primaryAnchor: null, hasActiveVideo: false,
  },
  {
    streamId: "dev-stream-4", streamDate: "2026-04-15", startTime: null,
    durationSec: null, title: "暂缺录播", quickTags: [], episodeEnd: null,
    progressNote: null, videos: [], primaryVideo: null, primaryAnchor: null,
    hasActiveVideo: false,
  },
];

const SAMPLE_BROKEN_RECORDINGS: readonly RecordingSourceData[] = [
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

const SAMPLE_CLIPS: readonly ClipCardData[] = [
  {
    id: "dev-clip-1",
    bvid: "BV1xx411c7mD",
    title: "【切片】三分钟精剪名场面：弹幕瞬间刷屏",
    uploaderName: "奶绿切片机",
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

function SectionHeading({
  id,
  icon,
  title,
  meta,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  meta: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 border-b border-line">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-ink-muted shrink-0">{icon}</span>
        <h2
          id={id}
          className="text-base sm:text-lg font-semibold tracking-tight ui-display-heading"
        >
          {title}
        </h2>
      </div>
      <span className="text-xs font-mono text-ink-muted">{meta}</span>
    </div>
  );
}

function SubBlockLabel({
  title,
  note,
}: {
  title: string;
  note?: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
        {title}
      </h3>
      {note ? <span className="text-xs text-ink-muted">{note}</span> : null}
    </div>
  );
}

export function DomainShowcasePage() {
  const [density, setDensity] = useState<ShowcaseDensity>("default");
  const [showClipPubDate, setShowClipPubDate] = useState(true);

  return (
    <div className="min-w-0 space-y-8">
      {/* 页头与全局控制栏 */}
      <header className="space-y-4 pb-5 border-b border-line">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Layers
                className="size-4 text-ink-muted shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight ui-display-heading">
                领域组件总览
              </h1>
              <Badge variant="default">开发态限定</Badge>
            </div>
            <p className="text-xs sm:text-sm text-ink-secondary">
              集中校验「作品 / 录播视频 / 切片」三组领域组件在不同密度、主题与极端数据边界下的渲染表现。
            </p>
          </div>

          {/* 密度切换与锚点 */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="组件密度切换"
              className="inline-flex items-center rounded-control border border-line bg-surface-muted p-0.5"
            >
              <button
                type="button"
                aria-pressed={density === "default"}
                onClick={() => setDensity("default")}
                className={cn(
                  "h-7 px-2.5 rounded-[calc(var(--radius-control)-2px)] text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring",
                  density === "default"
                    ? "bg-surface text-ink shadow-card"
                    : "text-ink-secondary hover:text-ink",
                )}
              >
                default 宽松
              </button>
              <button
                type="button"
                aria-pressed={density === "compact"}
                onClick={() => setDensity("compact")}
                className={cn(
                  "h-7 px-2.5 rounded-[calc(var(--radius-control)-2px)] text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring",
                  density === "compact"
                    ? "bg-surface text-ink shadow-card"
                    : "text-ink-secondary hover:text-ink",
                )}
              >
                compact 紧凑
              </button>
            </div>
          </div>
        </div>

        <nav
          aria-label="总览区块导航"
          className="flex flex-wrap items-center gap-1.5 text-xs"
        >
          <a
            href="#section-works"
            className="px-2.5 py-1 rounded-pill border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink transition-colors duration-150 ui-focus-ring"
          >
            01 · 作品
          </a>
          <a
            href="#section-recordings"
            className="px-2.5 py-1 rounded-pill border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink transition-colors duration-150 ui-focus-ring"
          >
            02 · 录播视频
          </a>
          <a
            href="#section-clips"
            className="px-2.5 py-1 rounded-pill border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink transition-colors duration-150 ui-focus-ring"
          >
            03 · 切片
          </a>
        </nav>
      </header>

      {/* 区块 1：作品 */}
      <section aria-labelledby="section-works" className="space-y-6">
        <SectionHeading
          id="section-works"
          icon={<Film className="size-4" strokeWidth={1.75} aria-hidden="true" />}
          title="作品组件"
          meta="WorkCard / CoverBadge / WorkCompactRow / WorkCardSkeleton"
        />

        <div className="space-y-2.5">
          <SubBlockLabel
            title="WorkCard · 四态磨砂徽标、底沿进度条与封面兜底"
            note="正在看（奶绿播放图标 + 进度条） / 已看完（勾选 + 2:3 竖图兜底 + 100%） / 暂缺录播（右上角暖琥珀警示 + 右下角自身进度） / 断章中（弱态零进度条）"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-6">
            {SAMPLE_WORKS.map((work, idx) => (
              <WorkCard key={work.id} work={work} priority={idx === 0} />
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <SubBlockLabel
            title="WorkCompactRow · 弹窗与列表紧凑行"
            note="带跳转整行链接 vs 无跳转 div + 自定义 trailing（防嵌套交互）"
          />
          <div className="rounded-card border border-line bg-surface px-4 divide-y divide-line">
            <WorkCompactRow
              work={SAMPLE_WORKS[0]}
              subtitle="看到第 18 集 · 滴血验亲名场面"
              to={`/works/${encodeURIComponent(SAMPLE_WORKS[0].slug)}`}
            />
            <WorkCompactRow
              work={SAMPLE_WORKS[1]}
              subtitle="看到第 12 集 · 这是一段用于验证单行 truncate 与 min-w-0 弹性防撑爆的超长备注说明文案"
              to={`/works/${encodeURIComponent(SAMPLE_WORKS[1].slug)}`}
            />
            <WorkCompactRow
              work={SAMPLE_WORKS[2]}
              subtitle="非链接容器（无 to），右侧可安全承载独立按钮"
              trailing={
                <Button variant="outline" size="sm">
                  独立操作
                </Button>
              }
            />
          </div>
        </div>

        <div className="space-y-2.5">
          <SubBlockLabel
            title="WorkCardSkeleton · 骨架占位"
            note="与 WorkCard 保持 16:9 + 两行文字等高对齐"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-6">
            <WorkCardSkeleton />
            <WorkCardSkeleton />
            <WorkCardSkeleton />
          </div>
        </div>
      </section>

      {/* 区块 2：录播视频 */}
      <section aria-labelledby="section-recordings" className="space-y-6">
        <SectionHeading
          id="section-recordings"
          icon={<Video className="size-4" strokeWidth={1.75} aria-hidden="true" />}
          title="录播视频组件"
          meta="WatchlistRow / RecordingJumpButton / RecordingSourceRow / RecordingMissingNotice / BrokenRecordingsDisclosure"
        />

        <div className="space-y-2.5">
          <SubBlockLabel
            title="WatchlistRow · 追更清单行（整行直跳 B 站 + 多源实时切换）"
            note="自适应范围胶囊（无范围不留占位） / 标题后置录播员 / 时钟图标时长 / 整行直跳 B 站与外链箭头微位移反馈 / 多源实时切换与缺源降噪"
          />
          <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
            {WATCHLIST_EXAMPLES.map((entry, index) => (
              <WatchlistRow key={entry.streamId} entry={entry} workId={WATCHLIST_WORK_ID} orderNumber={index + 1} />
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <SubBlockLabel
            title="RecordingJumpButton · 4 级落点矩阵"
            note="variant='auto' 下 L1–L3 主色实心，L4 自动降级为 outline"
          />
          <div className="rounded-card border border-line bg-surface divide-y divide-line">
            {JUMP_LEVEL_EXAMPLES.map((item) => (
              <div
                key={item.code}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0"
              >
                <div className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <span className="font-mono text-xs font-semibold text-ink">
                    {item.code}
                  </span>
                  <span className="text-xs text-ink-secondary">
                    {item.description}
                  </span>
                </div>
                <div className="flex items-center shrink-0">
                  <RecordingJumpButton
                    action={item.action}
                    uploaderName={item.uploaderName}
                    size={density === "compact" ? "sm" : "default"}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <SubBlockLabel
            title="RecordingSourceRow · 可用源（单 P / 多 P 超长标题）与失效留档"
            note={`当前密度：${density}`}
          />
          <div className="rounded-card border border-line bg-surface px-4 divide-y divide-line">
            <RecordingSourceRow video={SAMPLE_RECORDINGS[0]} density={density} />
            <RecordingSourceRow
              video={SAMPLE_RECORDINGS[1]}
              density={density}
              action={{
                href: JUMP_LEVEL_EXAMPLES[2].action.href,
                label: JUMP_LEVEL_EXAMPLES[2].action.label,
                style: density === "compact" ? "link" : "button",
              }}
            />
            <RecordingSourceRow video={SAMPLE_RECORDINGS[2]} density={density} />
          </div>
        </div>

        <div className="space-y-2.5">
          <SubBlockLabel
            title="RecordingMissingNotice · 缺源与失效诚实提示"
            note="pill（追更清单暖琥珀警示与 120px 对齐）与 banner（场次详情中性底 + 暖琥珀图标点缀）"
          />
          <div className="rounded-card border border-line bg-surface p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <RecordingMissingNotice reason="missing" variant="pill" />
              <RecordingMissingNotice reason="broken" variant="pill" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <RecordingMissingNotice reason="missing" variant="banner" />
              <RecordingMissingNotice reason="broken" variant="banner" />
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <SubBlockLabel
            title="BrokenRecordingsDisclosure · 已失效源折叠留档"
            note={`左侧可折叠态，右侧不可折叠常展开态（当前密度：${density}）`}
          />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-card border border-line bg-surface p-4">
              <BrokenRecordingsDisclosure
                videos={SAMPLE_BROKEN_RECORDINGS}
                collapsible
                defaultOpen={false}
                collapsedLabel={`展开已失效录播（${SAMPLE_BROKEN_RECORDINGS.length}）`}
                expandedLabel="收起已失效录播"
                density={density}
              />
            </div>
            <div className="rounded-card border border-line bg-surface p-4">
              <BrokenRecordingsDisclosure
                videos={SAMPLE_BROKEN_RECORDINGS.slice(0, 2)}
                collapsible={false}
                defaultOpen
                expandedLabel="已失效历史源留档（2）"
                density={density}
              />
            </div>
          </div>
        </div>
      </section>

      {/* 区块 3：切片 */}
      <section aria-labelledby="section-clips" className="space-y-6">
        <SectionHeading
          id="section-clips"
          icon={
            <Scissors className="size-4" strokeWidth={1.75} aria-hidden="true" />
          }
          title="切片组件"
          meta="ClipCard / ClipCardSkeleton"
        />

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SubBlockLabel
              title={`ClipCard · 响应密度（${density}）与时长角标边界`}
            />
            <label
              htmlFor="dev-clip-show-date"
              className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none"
            >
              <Switch
                id="dev-clip-show-date"
                checked={showClipPubDate}
                onCheckedChange={setShowClipPubDate}
              />
              <span>显示发布日期</span>
            </label>
          </div>
          <div
            className={cn(
              "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
              density === "compact" ? "gap-3.5" : "gap-x-5 gap-y-5",
            )}
          >
            {SAMPLE_CLIPS.map((clip) => (
              <ClipCard
                key={clip.id}
                clip={clip}
                density={density}
                showPubDate={showClipPubDate}
              />
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <SubBlockLabel
            title="ClipCard · 宽松态 vs 紧凑弹窗态同屏对照"
            note="左：default + pubDate / 右：compact 无日期（场次弹窗同源）"
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
            <div className="rounded-card border border-line bg-surface p-4 space-y-2.5">
              <span className="text-xs font-mono text-ink-muted">
                density=&quot;default&quot; · showPubDate=true
              </span>
              <ClipCard
                clip={SAMPLE_CLIPS[0]}
                density="default"
                showPubDate
              />
            </div>
            <div className="rounded-card border border-line bg-surface p-4 space-y-2.5">
              <span className="text-xs font-mono text-ink-muted">
                density=&quot;compact&quot; · showPubDate=false
              </span>
              <ClipCard
                clip={SAMPLE_CLIPS[0]}
                density="compact"
                showPubDate={false}
              />
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <SubBlockLabel
            title="ClipCardSkeleton · 骨架占位"
            note={`当前密度：${density}`}
          />
          <div
            className={cn(
              "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
              density === "compact" ? "gap-3.5" : "gap-x-5 gap-y-5",
            )}
          >
            <ClipCardSkeleton density={density} />
            <ClipCardSkeleton density={density} />
            <ClipCardSkeleton density={density} />
          </div>
        </div>
      </section>
    </div>
  );
}
