import { Video } from "lucide-react";
import { resolveWorkAnchorAction } from "@/web/api/public";
import {
  BrokenRecordingsDisclosure,
  RecordingCard,
  RecordingCardSkeleton,
  RecordingJumpButton,
  RecordingMissingNotice,
  RecordingSourceRow,
  WatchlistRow,
} from "@/web/components/domain";
import {
  ShowcaseItemBlock,
  ShowcaseSectionHeader,
  type ShowcaseDensity,
} from "../components/ShowcaseChrome";
import {
  SAMPLE_BROKEN_RECORDINGS,
  SAMPLE_RECORDINGS,
  WATCHLIST_EXAMPLES,
  WATCHLIST_WORK_ID,
} from "../sampleData";

const SHOWCASE_JUMP_EXAMPLES = [
  {
    code: "单 P 精准起点",
    description: "单 P 稿件自动省略 P1，仅展示等宽时间戳（实心高亮）",
    action: resolveWorkAnchorAction(
      "BV1xx411c7mD",
      { level: 3, page: 1, startSec: 860 },
      { totalPages: 1 },
    ),
    uploaderName: "小绿茶档案馆",
  },
  {
    code: "多 P 指定分 P",
    description: "多分 P 录播直达对应分 P（实心高亮）",
    action: resolveWorkAnchorAction(
      "BV1xx411c7mD",
      { level: 2, page: 2 },
      { totalPages: 3 },
    ),
    uploaderName: "奶绿录播组",
  },
  {
    code: "多 P 精准起点",
    description: "多分 P 录播同时展示分 P 与时间戳（实心高亮）",
    action: resolveWorkAnchorAction(
      "BV1xx411c7mD",
      { level: 3, page: 2, startSec: 860 },
      { totalPages: 3 },
    ),
    uploaderName: "小绿茶档案馆",
  },
  {
    code: "从头观看",
    description: "无精准时间点时从头播放，统一展示「观看」并采用描边样式",
    action: resolveWorkAnchorAction("BV1xx411c7mD", { level: 4 }),
    uploaderName: "野生录播员",
  },
] as const;

export interface RecordingsShowcaseProps {
  density: ShowcaseDensity;
}

export function RecordingsShowcase({ density }: RecordingsShowcaseProps) {
  return (
    <section aria-label="录播视频组件展示" className="min-w-0 space-y-8">
      <ShowcaseSectionHeader
        icon={<Video className="size-4" strokeWidth={1.75} aria-hidden="true" />}
        title="录播视频组件"
        components="RecordingCard / RecordingCardSkeleton / WatchlistRow / RecordingJumpButton / RecordingSourceRow / RecordingMissingNotice / BrokenRecordingsDisclosure"
        description="覆盖 16:9 封面纵向与左图右文横向录播卡片（含浮层多源切换、分段直达与骨架占位）、追更清单行、精准时间点 / 从头观看跳转按钮、录播源条目、缺源提示与失效历史源折叠留档。"
      />

      <ShowcaseItemBlock
        id="recording-card-vertical"
        title="RecordingCard · 16:9 封面纵向卡片（作品详情页同源）"
        note="4 列响应网格 / 封面左上角 EP 进度与右下角时长、右上角缺源告警 / 整卡直跳 B 站 / UP 主与多源合一浮层切换 / 无缝内嵌分段编号胶囊"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5 min-w-0">
          {WATCHLIST_EXAMPLES.map((entry, index) => (
            <RecordingCard
              key={entry.streamId}
              layout="vertical"
              entry={entry}
              workId={WATCHLIST_WORK_ID}
              orderNumber={index + 1}
            />
          ))}
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="recording-card-horizontal"
        title="RecordingCard · 左图右文横向卡片（作品弹窗同源）"
        note="模拟弹窗内宽（max-w-3xl）2 列网格 / 左侧紧凑 16:9 缩略图承载 EP、时长与缺源角标 / 右侧标题、日期、UP 主合一切源胶囊与分段编号胶囊"
      >
        <div className="max-w-3xl grid grid-cols-1 md:grid-cols-2 gap-2.5 min-w-0">
          {WATCHLIST_EXAMPLES.map((entry, index) => (
            <RecordingCard
              key={entry.streamId}
              layout="horizontal"
              entry={entry}
              workId={WATCHLIST_WORK_ID}
              orderNumber={index + 1}
            />
          ))}
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="recording-card-skeleton"
        title="RecordingCardSkeleton · 纵向与横向骨架占位"
        note="上方 4 列纵向卡片骨架（详情页加载态），下方 2 列左图右文横向卡片骨架（弹窗加载态）"
      >
        <div className="space-y-6 min-w-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5 min-w-0">
            <RecordingCardSkeleton layout="vertical" count={4} />
          </div>
          <div className="max-w-3xl grid grid-cols-1 md:grid-cols-2 gap-2.5 min-w-0">
            <RecordingCardSkeleton layout="horizontal" count={4} />
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="watchlist-row"
        title="WatchlistRow · 追更清单行（整行直跳 B 站 + 多源实时切换）"
        note="自适应范围胶囊（无范围不留占位） / 标题后置录播员 / 时钟图标时长 / 整行直跳 B 站与外链箭头微位移反馈 / 多源实时切换与缺源降噪"
      >
        <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden min-w-0">
          {WATCHLIST_EXAMPLES.map((entry, index) => (
            <WatchlistRow
              key={entry.streamId}
              entry={entry}
              workId={WATCHLIST_WORK_ID}
              orderNumber={index + 1}
            />
          ))}
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="recording-jump-button"
        title="RecordingJumpButton · 精准时间点 vs 从头观看"
        note="有精准时间点（14:20 / P2 / P2 14:20）→ 主色实心 + 等宽字体；从头播放 → 描边「观看」"
      >
        <div className="rounded-card border border-line bg-surface divide-y divide-line min-w-0">
          {SHOWCASE_JUMP_EXAMPLES.map((item) => (
            <div
              key={item.code}
              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0"
            >
              <div className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <span className="text-xs font-semibold text-ink">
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
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="recording-source-row"
        title="RecordingSourceRow · 可用源（单 P / 多 P 超长标题）与失效留档"
        note={`当前密度：${density}`}
      >
        <div className="rounded-card border border-line bg-surface px-4 divide-y divide-line min-w-0">
          <RecordingSourceRow video={SAMPLE_RECORDINGS[0]} density={density} />
          <RecordingSourceRow
            video={SAMPLE_RECORDINGS[1]}
            density={density}
            action={{
              href: SHOWCASE_JUMP_EXAMPLES[2].action.href,
              label: SHOWCASE_JUMP_EXAMPLES[2].action.label,
              style: density === "compact" ? "link" : "button",
            }}
          />
          <RecordingSourceRow video={SAMPLE_RECORDINGS[2]} density={density} />
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="recording-missing-notice"
        title="RecordingMissingNotice · 缺源与失效诚实提示"
        note="pill（追更清单暖琥珀警示与 120px 对齐）与 banner（场次详情中性底 + 暖琥珀图标点缀）"
      >
        <div className="rounded-card border border-line bg-surface p-4 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <RecordingMissingNotice reason="missing" variant="pill" />
            <RecordingMissingNotice reason="broken" variant="pill" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <RecordingMissingNotice reason="missing" variant="banner" />
            <RecordingMissingNotice reason="broken" variant="banner" />
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="broken-recordings-disclosure"
        title="BrokenRecordingsDisclosure · 已失效源折叠留档"
        note={`左侧可折叠态，右侧不可折叠常展开态（当前密度：${density}）`}
      >
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="rounded-card border border-line bg-surface p-4 min-w-0">
            <BrokenRecordingsDisclosure
              videos={SAMPLE_BROKEN_RECORDINGS}
              collapsible
              defaultOpen={false}
              collapsedLabel={`展开已失效录播（${SAMPLE_BROKEN_RECORDINGS.length}）`}
              expandedLabel="收起已失效录播"
              density={density}
            />
          </div>
          <div className="rounded-card border border-line bg-surface p-4 min-w-0">
            <BrokenRecordingsDisclosure
              videos={SAMPLE_BROKEN_RECORDINGS.slice(0, 2)}
              collapsible={false}
              defaultOpen
              expandedLabel="已失效历史源留档（2）"
              density={density}
            />
          </div>
        </div>
      </ShowcaseItemBlock>
    </section>
  );
}
