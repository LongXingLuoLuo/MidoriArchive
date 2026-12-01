import { Film } from "lucide-react";
import {
  WorkCard,
  WorkCardSkeleton,
  WorkCompactRow,
} from "@/web/components/domain";
import { Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  ShowcaseItemBlock,
  ShowcaseSectionHeader,
  type ShowcaseDensity,
} from "../components/ShowcaseChrome";
import { SAMPLE_WORKS } from "../sampleData";

export interface WorksShowcaseProps {
  density: ShowcaseDensity;
}

export function WorksShowcase({ density }: WorksShowcaseProps) {
  const isCompact = density === "compact";

  return (
    <section aria-label="作品组件展示" className="min-w-0 space-y-8">
      <ShowcaseSectionHeader
        icon={<Film className="size-4" strokeWidth={1.75} aria-hidden="true" />}
        title="作品组件"
        components="WorkCard / CoverBadge / WorkCompactRow / WorkCardSkeleton"
        description="校验 16:9 横图与 2:3 竖图虚化兜底、四态磨砂徽标、紧凑作品行与骨架加载占位。"
      />

      <ShowcaseItemBlock
        id="work-card"
        title="WorkCard · 四态磨砂徽标、底沿进度条与封面兜底"
        note="正在看（奶绿播放图标 + 进度条） / 已看完（勾选 + 2:3 竖图兜底 + 100%） / 暂缺录播（右上角暖琥珀警示 + 右下角自身进度） / 断章中（弱态零进度条）"
      >
        <div
          className={cn(
            "grid grid-cols-1 sm:grid-cols-2",
            isCompact ? "gap-3.5" : "gap-x-5 gap-y-6",
          )}
        >
          {SAMPLE_WORKS.map((work, idx) => (
            <WorkCard key={work.id} work={work} priority={idx === 0} />
          ))}
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="work-compact-row"
        title="WorkCompactRow · 弹窗与列表紧凑行"
        note="带跳转整行链接 vs 无跳转 div + 自定义 trailing（防嵌套交互）"
      >
        <div className="rounded-card border border-line bg-surface px-4 divide-y divide-line min-w-0">
          <WorkCompactRow
            work={SAMPLE_WORKS[0]}
            subtitle="看到第 18 集 · 滴血验亲名场面"
            to={`/works/${encodeURIComponent(SAMPLE_WORKS[0].slug)}`}
            thumbWidthClass={isCompact ? "w-20 sm:w-24" : undefined}
          />
          <WorkCompactRow
            work={SAMPLE_WORKS[1]}
            subtitle="看到第 12 集 · 这是一段用于验证单行 truncate 与 min-w-0 弹性防撑爆的超长备注说明文案"
            to={`/works/${encodeURIComponent(SAMPLE_WORKS[1].slug)}`}
            thumbWidthClass={isCompact ? "w-20 sm:w-24" : undefined}
          />
          <WorkCompactRow
            work={SAMPLE_WORKS[2]}
            subtitle="非链接容器（无 to），右侧可安全承载独立按钮"
            thumbWidthClass={isCompact ? "w-20 sm:w-24" : undefined}
            trailing={
              <Button variant="outline" size="sm">
                独立操作
              </Button>
            }
          />
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="work-card-skeleton"
        title="WorkCardSkeleton · 骨架占位"
        note="与 WorkCard 保持 16:9 + 两行文字等高对齐"
      >
        <div
          className={cn(
            "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3",
            isCompact ? "gap-3.5" : "gap-x-5 gap-y-6",
          )}
        >
          <WorkCardSkeleton />
          <WorkCardSkeleton />
          <WorkCardSkeleton />
        </div>
      </ShowcaseItemBlock>
    </section>
  );
}
