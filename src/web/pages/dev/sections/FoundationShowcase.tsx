import { useState } from "react";
import { Blocks, Inbox } from "lucide-react";
import {
  ClipCardSkeleton,
  StateView,
  StreamRowSkeleton,
  WatchlistRowSkeleton,
  WorkCardSkeleton,
} from "@/web/components/domain";
import { Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  ShowcaseItemBlock,
  ShowcaseSectionHeader,
  type ShowcaseDensity,
} from "../components/ShowcaseChrome";

export interface FoundationShowcaseProps {
  density: ShowcaseDensity;
}

export function FoundationShowcase({ density }: FoundationShowcaseProps) {
  const isCompact = density === "compact";

  const [retryCount, setRetryCount] = useState(0);
  const [emptyActionCount, setEmptyActionCount] = useState(0);

  return (
    <section aria-label="基础状态与骨架展示" className="min-w-0 space-y-8">
      <ShowcaseSectionHeader
        icon={
          <Blocks className="size-4" strokeWidth={1.75} aria-hidden="true" />
        }
        title="基础状态与骨架"
        components="StateView / WatchlistRowSkeleton / StreamRowSkeleton / WorkCardSkeleton / ClipCardSkeleton"
        description="集中校验全站通用错误重试与空态提示，以及列表行与网格卡片骨架占位在亮/暗主题下的明度对比与对齐尺寸。"
      />

      <ShowcaseItemBlock
        id="state-view"
        title="StateView · 全站通用错误重试与空态"
        note="双列并排展示：左为 variant='error'（含可点击计数的重试按钮），右为 variant='empty'（含空态图标与单一行动按钮）。"
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          <div className="rounded-card border border-line bg-surface flex flex-col min-w-0 overflow-hidden">
            <div className="px-4 py-2 border-b border-line bg-surface-muted/40 flex items-center justify-between gap-2 min-w-0">
              <span className="font-mono text-[11px] text-ink-muted truncate">
                variant=&quot;error&quot;
              </span>
              <span className="font-mono text-[11px] tabular-nums text-ink-secondary shrink-0">
                {retryCount > 0
                  ? `已点击重试 ${retryCount} 次`
                  : "点击下方重试按钮计数"}
              </span>
            </div>
            <StateView
              variant="error"
              title="无法加载直播场次列表"
              message="数据接口响应超时或网络暂时不可用，当前页面状态已保留，请稍后重试。"
              onRetry={() => setRetryCount((count) => count + 1)}
              retryLabel="重新加载"
              className={isCompact ? "py-8" : undefined}
            />
          </div>

          <div className="rounded-card border border-line bg-surface flex flex-col min-w-0 overflow-hidden">
            <div className="px-4 py-2 border-b border-line bg-surface-muted/40 flex items-center justify-between gap-2 min-w-0">
              <span className="font-mono text-[11px] text-ink-muted truncate">
                variant=&quot;empty&quot;
              </span>
              <span className="font-mono text-[11px] tabular-nums text-ink-secondary shrink-0">
                {emptyActionCount > 0
                  ? `已触发行动 ${emptyActionCount} 次`
                  : "筛选条件无匹配"}
              </span>
            </div>
            <StateView
              variant="empty"
              icon={
                <Inbox
                  className="size-5 shrink-0 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              title="当前条件下暂无直播归档"
              message="本月或所选快捷标签下尚未收录公开场次记录，可重置筛选浏览全部归档。"
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setEmptyActionCount((count) => count + 1)}
                >
                  重置筛选条件
                </Button>
              }
              className={isCompact ? "py-8" : undefined}
            />
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="row-skeletons"
        title="WatchlistRowSkeleton & StreamRowSkeleton · 列表骨架占位"
        note="包在真实卡片边框与分割线容器内，分别展示 2 行追更清单骨架与 2 行场次列表骨架，便于核对行高与元素对齐。"
      >
        <div className="space-y-5 min-w-0">
          <div className="space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="text-xs font-medium text-ink-secondary truncate">
                WatchlistRowSkeleton · 追更清单行骨架
              </span>
              <span className="font-mono text-[11px] text-ink-muted shrink-0">
                count=2
              </span>
            </div>
            <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
              <WatchlistRowSkeleton count={2} />
            </div>
          </div>

          <div className="space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="text-xs font-medium text-ink-secondary truncate">
                StreamRowSkeleton · 直播场次列表骨架
              </span>
              <span className="font-mono text-[11px] text-ink-muted shrink-0">
                count=2
              </span>
            </div>
            <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
              <StreamRowSkeleton count={2} />
            </div>
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="grid-skeletons"
        title="WorkCardSkeleton & ClipCardSkeleton · 网格骨架占位"
        note="3 列作品卡骨架与宽松/紧凑切片卡骨架同屏陈列，切换顶栏主题即可一站式核对骨架明度与圆角层级。"
      >
        <div className="space-y-5 min-w-0">
          <div className="space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="text-xs font-medium text-ink-secondary truncate">
                WorkCardSkeleton · 3 列作品卡骨架
              </span>
              <span className="font-mono text-[11px] text-ink-muted shrink-0">
                aspect-video + 2 lines
              </span>
            </div>
            <div
              className={cn(
                "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 min-w-0",
                isCompact ? "gap-3.5" : "gap-5",
              )}
            >
              <WorkCardSkeleton />
              <WorkCardSkeleton />
              <WorkCardSkeleton />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
            <div className="rounded-card border border-line bg-surface p-4 space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-xs font-medium text-ink-secondary truncate">
                  ClipCardSkeleton · 宽松态
                </span>
                <span className="font-mono text-[11px] text-ink-muted shrink-0">
                  density=&quot;default&quot;
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
                <ClipCardSkeleton density="default" />
                <ClipCardSkeleton density="default" />
              </div>
            </div>

            <div className="rounded-card border border-line bg-surface p-4 space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-xs font-medium text-ink-secondary truncate">
                  ClipCardSkeleton · 紧凑态
                </span>
                <span className="font-mono text-[11px] text-ink-muted shrink-0">
                  density=&quot;compact&quot;
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                <ClipCardSkeleton density="compact" />
                <ClipCardSkeleton density="compact" />
              </div>
            </div>
          </div>
        </div>
      </ShowcaseItemBlock>
    </section>
  );
}
