import { useState } from "react";
import { Scissors } from "lucide-react";
import {
  ClipCard,
  ClipCardSkeleton,
  ClipRow,
  ClipRowSkeleton,
} from "@/web/components/domain";
import { Switch } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  ShowcaseItemBlock,
  ShowcaseSectionHeader,
  type ShowcaseDensity,
} from "../components/ShowcaseChrome";
import { SAMPLE_CLIPS } from "../sampleData";

export interface ClipsShowcaseProps {
  density: ShowcaseDensity;
}

export function ClipsShowcase({ density }: ClipsShowcaseProps) {
  const [showClipPubDate, setShowClipPubDate] = useState(true);

  return (
    <section aria-label="切片组件展示" className="min-w-0 space-y-8">
      <ShowcaseSectionHeader
        icon={
          <Scissors className="size-4" strokeWidth={1.75} aria-hidden="true" />
        }
        title="切片组件"
        components="ClipCard / ClipCardSkeleton / ClipRow / ClipRowSkeleton"
        description="校验切片卡片与行状列表在宽松/紧凑密度、缩略图显隐、UP 主独立外链、超长标题、超一小时时长角标、缺图零角标与骨架占位下的表现。"
      />

      <ShowcaseItemBlock
        id="clip-card"
        title={`ClipCard · 响应密度（${density}）与时长角标边界`}
        note="常规时长、超 1 小时 HH:MM:SS 角标与无封面无时长零角标边界对照"
        action={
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
        }
      >
        <div
          className={cn(
            "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3",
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
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="clip-card-density"
        title="ClipCard · 宽松态 vs 紧凑弹窗态同屏对照"
        note="左：default + pubDate / 右：compact 无日期（场次弹窗同源）"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
          <div className="rounded-card border border-line bg-surface p-4 space-y-2.5 min-w-0">
            <span className="block text-xs font-mono text-ink-muted truncate">
              density=&quot;default&quot; · showPubDate=true
            </span>
            <ClipCard clip={SAMPLE_CLIPS[0]} density="default" showPubDate />
          </div>
          <div className="rounded-card border border-line bg-surface p-4 space-y-2.5 min-w-0">
            <span className="block text-xs font-mono text-ink-muted truncate">
              density=&quot;compact&quot; · showPubDate=false
            </span>
            <ClipCard
              clip={SAMPLE_CLIPS[0]}
              density="compact"
              showPubDate={false}
            />
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="clip-row"
        title="ClipRow · 行状列表显示"
        note={`联动密度（${density}）与发布日期开关；第 1 条带 UP 主 UID 可独立跳转，第 2/3 条无 UID 静态展示`}
      >
        <div className="space-y-4 min-w-0">
          <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
            {SAMPLE_CLIPS.map((clip) => (
              <ClipRow
                key={clip.id}
                clip={clip}
                density={density}
                showPubDate={showClipPubDate}
              />
            ))}
          </div>

          <div className="space-y-2 min-w-0">
            <p className="text-xs text-ink-secondary">
              无缩略图紧凑模式（
              <span className="font-mono text-ink-muted">
                density=&quot;compact&quot; · showThumb=false
              </span>
              ，时长自动以时钟图标回填至元数据行）
            </p>
            <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
              {SAMPLE_CLIPS.map((clip) => (
                <ClipRow
                  key={`${clip.id}-no-thumb`}
                  clip={clip}
                  density="compact"
                  showThumb={false}
                  showPubDate={showClipPubDate}
                />
              ))}
            </div>
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="clip-card-skeleton"
        title="ClipCardSkeleton & ClipRowSkeleton · 骨架占位"
        note={`当前密度：${density}`}
      >
        <div className="space-y-4 min-w-0">
          <div
            className={cn(
              "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3",
              density === "compact" ? "gap-3.5" : "gap-x-5 gap-y-5",
            )}
          >
            <ClipCardSkeleton density={density} />
            <ClipCardSkeleton density={density} />
            <ClipCardSkeleton density={density} />
          </div>

          <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
            <ClipRowSkeleton density={density} count={2} />
          </div>
        </div>
      </ShowcaseItemBlock>
    </section>
  );
}
