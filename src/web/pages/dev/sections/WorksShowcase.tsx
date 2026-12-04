import type { ReactNode } from "react";
import {
  Ban,
  Check,
  CheckCheck,
  Compass,
  Film,
  Gamepad2,
  Pause,
  Play,
  Repeat,
  Tv,
  VideoOff,
} from "lucide-react";
import { getWorkStatusLabel } from "@/config/site.config";
import type { GameWorkStatus, WatchWorkStatus, WorkStatus } from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import { TitleCoverArtwork } from "@/web/components/TitleCoverArtwork";
import {
  CoverBadge,
  WorkCard,
  WorkCardSkeleton,
  WorkCompactRow,
  type CoverBadgeTone,
} from "@/web/components/domain";
import { Badge, Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { WORK_STATUS_VARIANT } from "@/web/pages/admin/adminUtils";
import {
  ShowcaseItemBlock,
  ShowcaseSectionHeader,
  type ShowcaseDensity,
} from "../components/ShowcaseChrome";
import {
  LANDSCAPE_COVER_PRIMARY,
  PORTRAIT_POSTER_SAMPLE,
  SAMPLE_GAME_WORKS,
  SAMPLE_WATCH_WORKS,
  SAMPLE_WORKS,
} from "../sampleData";

export interface WorksShowcaseProps {
  density: ShowcaseDensity;
}

interface BaseToneDemo {
  key: string;
  propLabel: string;
  description: string;
  badge: ReactNode;
}

interface StatusMatrixRow<T extends WorkStatus> {
  rowKey: string;
  status: T;
  condition?: string;
  coverTone: CoverBadgeTone;
  coverText: string;
  coverIcon: ReactNode;
  ruleNote: string;
}

function CoverBadgeBackdrop({
  children,
  size = "md",
  className,
}: {
  children: ReactNode;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative inline-flex items-center justify-center overflow-hidden rounded-control border border-line bg-surface-muted select-none",
        size === "sm" ? "h-9 px-2.5 min-w-[9.5rem]" : "h-14 w-full px-3",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 grid grid-cols-2"
      >
        <img
          src={LANDSCAPE_COVER_PRIMARY}
          alt=""
          className="size-full object-cover opacity-80"
        />
        <img
          src={PORTRAIT_POSTER_SAMPLE}
          alt=""
          className="size-full object-cover opacity-85"
        />
      </div>
      <div className="relative z-10 flex items-center justify-center">
        {children}
      </div>
    </div>
  );
}

const BASE_COVER_BADGE_TONES: readonly BaseToneDemo[] = [
  {
    key: "live-dot",
    propLabel: 'tone="live"（无 icon）',
    description: "未传 icon 时自动前置 ui-cover-badge-dot 奶绿圆点",
    badge: <CoverBadge tone="live">活跃录播</CoverBadge>,
  },
  {
    key: "live-icon",
    propLabel: 'tone="live" + Play',
    description: "传入奶绿填充 Play 图标时替代圆点，用于正在看 / 游玩中",
    badge: (
      <CoverBadge
        tone="live"
        icon={
          <Play
            className="size-3 shrink-0 text-status-ok fill-current"
            strokeWidth={2}
            aria-hidden="true"
          />
        }
      >
        正在看 · 18/76
      </CoverBadge>
    ),
  },
  {
    key: "default",
    propLabel: 'tone="default"',
    description: "中性深色磨砂，用于已完结 / 私下补完 / 无录播常驻",
    badge: (
      <CoverBadge
        tone="default"
        icon={
          <Check
            className="size-3 shrink-0"
            strokeWidth={2.25}
            aria-hidden="true"
          />
        }
      >
        已看完
      </CoverBadge>
    ),
  },
  {
    key: "muted",
    propLabel: 'tone="muted"',
    description: "低权重半透明磨砂，用于断章 / 暂搁 / 试玩 / 已放弃或无可用录播",
    badge: (
      <CoverBadge
        tone="muted"
        icon={
          <Pause
            className="size-3 shrink-0 opacity-85"
            strokeWidth={2}
            aria-hidden="true"
          />
        }
      >
        断章中 · 4/12
      </CoverBadge>
    ),
  },
  {
    key: "warn",
    propLabel: 'tone="warn" + VideoOff',
    description: "封面右上角暖琥珀警示，无可用录播源时与右下角状态叠加",
    badge: (
      <CoverBadge
        tone="warn"
        icon={
          <VideoOff
            className="size-3 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        }
      >
        暂缺录播
      </CoverBadge>
    ),
  },
  {
    key: "mono",
    propLabel: 'tone="default" mono',
    description: "启用 font-mono + tabular-nums 等宽数字，用于切片时长角标",
    badge: <CoverBadge mono>12:34</CoverBadge>,
  },
];

const WATCH_STATUS_MATRIX: readonly StatusMatrixRow<WatchWorkStatus>[] = [
  {
    rowKey: "watch-in_progress-live",
    status: "in_progress",
    condition: "有可用录播",
    coverTone: "live",
    coverText: `${getWorkStatusLabel("in_progress", "watch")} · 18/76`,
    coverIcon: (
      <Play
        className="size-3 shrink-0 text-status-ok fill-current"
        strokeWidth={2}
        aria-hidden="true"
      />
    ),
    ruleNote: "附带当前/总集数，底沿展示真实进度条",
  },
  {
    rowKey: "watch-in_progress-muted",
    status: "in_progress",
    condition: "暂缺录播",
    coverTone: "muted",
    coverText: `${getWorkStatusLabel("in_progress", "watch")} · 18/76`,
    coverIcon: (
      <Play
        className="size-3 shrink-0 opacity-80"
        strokeWidth={2}
        aria-hidden="true"
      />
    ),
    ruleNote: "activeVideoStreamCount = 0 时降为 muted，隐藏进度条并叠右上角告警",
  },
  {
    rowKey: "watch-completed",
    status: "completed",
    coverTone: "default",
    coverText: getWorkStatusLabel("completed", "watch"),
    coverIcon: (
      <Check
        className="size-3 shrink-0"
        strokeWidth={2.25}
        aria-hidden="true"
      />
    ),
    ruleNote: "单勾图标；有总集数与录播时进度条固定 100%",
  },
  {
    rowKey: "watch-completed_offline",
    status: "completed_offline",
    coverTone: "default",
    coverText: getWorkStatusLabel("completed_offline", "watch"),
    coverIcon: (
      <CheckCheck
        className="size-3 shrink-0"
        strokeWidth={2}
        aria-hidden="true"
      />
    ),
    ruleNote: "双勾图标；底沿保留真实直播观看进度百分比",
  },
  {
    rowKey: "watch-paused",
    status: "paused",
    coverTone: "muted",
    coverText: `${getWorkStatusLabel("paused", "watch")} · 4/12`,
    coverIcon: (
      <Pause
        className="size-3 shrink-0 opacity-85"
        strokeWidth={2}
        aria-hidden="true"
      />
    ),
    ruleNote: "附带断章集数；有录播且有集数时仍展示底沿进度条",
  },
  {
    rowKey: "watch-dropped",
    status: "dropped",
    coverTone: "muted",
    coverText: getWorkStatusLabel("dropped", "watch"),
    coverIcon: (
      <Ban
        className="size-3 shrink-0 opacity-80"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    ),
    ruleNote: "禁止图标；不展示底沿进度条",
  },
];

const GAME_STATUS_MATRIX: readonly StatusMatrixRow<GameWorkStatus>[] = [
  {
    rowKey: "game-in_progress-live",
    status: "in_progress",
    condition: "有可用录播",
    coverTone: "live",
    coverText: getWorkStatusLabel("in_progress", "game"),
    coverIcon: (
      <Play
        className="size-3 shrink-0 text-status-ok fill-current"
        strokeWidth={2}
        aria-hidden="true"
      />
    ),
    ruleNote: "奶绿实心 Play + live 描边，卡片下方展示 progressSummary",
  },
  {
    rowKey: "game-in_progress-muted",
    status: "in_progress",
    condition: "暂缺录播",
    coverTone: "muted",
    coverText: getWorkStatusLabel("in_progress", "game"),
    coverIcon: (
      <Play
        className="size-3 shrink-0 opacity-80"
        strokeWidth={2}
        aria-hidden="true"
      />
    ),
    ruleNote: "无可用录播时降为 muted，右上角叠加暖琥珀暂缺录播",
  },
  {
    rowKey: "game-completed",
    status: "completed",
    coverTone: "default",
    coverText: getWorkStatusLabel("completed", "game"),
    coverIcon: (
      <Check
        className="size-3 shrink-0"
        strokeWidth={2.25}
        aria-hidden="true"
      />
    ),
    ruleNote: "主线通关完结，中性深色磨砂 + 单勾",
  },
  {
    rowKey: "game-completed_offline",
    status: "completed_offline",
    coverTone: "default",
    coverText: getWorkStatusLabel("completed_offline", "game"),
    coverIcon: (
      <CheckCheck
        className="size-3 shrink-0"
        strokeWidth={2}
        aria-hidden="true"
      />
    ),
    ruleNote: "台下通关补完，中性深色磨砂 + 双勾",
  },
  {
    rowKey: "game-recurring-live",
    status: "recurring",
    condition: "有可用录播",
    coverTone: "live",
    coverText: getWorkStatusLabel("recurring", "game"),
    coverIcon: (
      <Repeat
        className="size-3 shrink-0 text-status-ok"
        strokeWidth={2}
        aria-hidden="true"
      />
    ),
    ruleNote: "常驻保留项目，有录播时以 live + 奶绿循环图标高亮",
  },
  {
    rowKey: "game-recurring-default",
    status: "recurring",
    condition: "无可用录播",
    coverTone: "default",
    coverText: getWorkStatusLabel("recurring", "game"),
    coverIcon: (
      <Repeat
        className="size-3 shrink-0 opacity-85"
        strokeWidth={2}
        aria-hidden="true"
      />
    ),
    ruleNote: "无可用录播时回落为 default 磨砂（区别于 in_progress 的 muted）",
  },
  {
    rowKey: "game-tried",
    status: "tried",
    coverTone: "muted",
    coverText: getWorkStatusLabel("tried", "game"),
    coverIcon: (
      <Compass
        className="size-3 shrink-0 opacity-85"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    ),
    ruleNote: "探索指南针图标，标识单场尝鲜或试玩",
  },
  {
    rowKey: "game-paused",
    status: "paused",
    coverTone: "muted",
    coverText: getWorkStatusLabel("paused", "game"),
    coverIcon: (
      <Pause
        className="size-3 shrink-0 opacity-85"
        strokeWidth={2}
        aria-hidden="true"
      />
    ),
    ruleNote: "暂搁弱态，页面胶囊使用 warn 语义强调待续",
  },
  {
    rowKey: "game-dropped",
    status: "dropped",
    coverTone: "muted",
    coverText: getWorkStatusLabel("dropped", "game"),
    coverIcon: (
      <Ban
        className="size-3 shrink-0 opacity-80"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    ),
    ruleNote: "已放弃禁止图标，弱态收尾",
  },
];

function StatusMatrixPanel<T extends WorkStatus>({
  icon,
  title,
  summary,
  domain,
  rows,
  isCompact,
}: {
  icon: ReactNode;
  title: string;
  summary: string;
  domain: "watch" | "game";
  rows: readonly StatusMatrixRow<T>[];
  isCompact: boolean;
}) {
  return (
    <div className="rounded-card border border-line bg-surface overflow-hidden min-w-0">
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-muted/60",
          isCompact ? "px-3.5 py-2" : "px-4 py-2.5",
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-ink-muted shrink-0" aria-hidden="true">
            {icon}
          </span>
          <h4 className="text-xs sm:text-[13px] font-semibold text-ink truncate">
            {title}
          </h4>
        </div>
        <span className="text-[11px] font-mono text-ink-muted tabular-nums">
          {summary}
        </span>
      </div>

      <div className="hidden md:grid md:grid-cols-[minmax(9.5rem,1.1fr)_minmax(10.5rem,1.15fr)_minmax(8.5rem,0.9fr)_minmax(0,1.45fr)] items-center gap-3 border-b border-line bg-surface-muted/30 px-4 py-2 text-[11px] font-medium text-ink-muted">
        <span>状态 Key</span>
        <span>封面磨砂徽标（CoverBadge）</span>
        <span>语义胶囊（Badge）</span>
        <span>展示规则说明</span>
      </div>

      <ul className="divide-y divide-line">
        {rows.map((row) => {
          const badgeVariant = WORK_STATUS_VARIANT[row.status];
          const domainLabel = getWorkStatusLabel(row.status, domain);

          return (
            <li
              key={row.rowKey}
              className={cn(
                "grid grid-cols-1 md:grid-cols-[minmax(9.5rem,1.1fr)_minmax(10.5rem,1.15fr)_minmax(8.5rem,0.9fr)_minmax(0,1.45fr)] items-start md:items-center min-w-0",
                isCompact ? "gap-2 px-3.5 py-2.5" : "gap-3 px-4 py-3",
              )}
            >
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <code className="rounded-control border border-line bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink">
                  {row.status}
                </code>
                {row.condition ? (
                  <span className="text-[11px] text-ink-muted">
                    {row.condition}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <CoverBadgeBackdrop size="sm">
                  <CoverBadge tone={row.coverTone} icon={row.coverIcon}>
                    {row.coverText}
                  </CoverBadge>
                </CoverBadgeBackdrop>
                <span className="font-mono text-[11px] text-ink-muted">
                  {row.coverTone}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <Badge variant={badgeVariant}>{domainLabel}</Badge>
                <span className="font-mono text-[11px] text-ink-muted">
                  {badgeVariant}
                </span>
              </div>

              <p className="text-xs text-ink-secondary leading-relaxed min-w-0">
                {row.ruleNote}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function WorksShowcase({ density }: WorksShowcaseProps) {
  const isCompact = density === "compact";

  return (
    <section aria-label="作品组件展示" className="min-w-0 space-y-8">
      <ShowcaseSectionHeader
        icon={<Film className="size-4" strokeWidth={1.75} aria-hidden="true" />}
        title="作品组件"
        components="CoverBadge / Badge / WorkCard / WorkCompactRow / WorkCardSkeleton"
        description="完整校验观影域 5 态与游戏域 7 态的作品封面卡、四色调封面磨砂徽标、页面与后台语义状态胶囊矩阵、16:9 横图与 2:3 竖图虚化兜底、底沿进度条、游戏进度摘要、紧凑作品行及骨架占位。"
      />

      <ShowcaseItemBlock
        id="work-status-badges"
        title="CoverBadge & Badge · 全状态徽标矩阵"
        note="在浅/深双图纹模拟封面衬底上对照四色调封面磨砂徽标，并逐项核对观影 5 态与游戏 7 态在封面端（CoverBadge）及页面/详情/后台端（Badge）的图标与语义变体。"
      >
        <div className={cn("min-w-0", isCompact ? "space-y-4" : "space-y-5")}>
          {/* 1. CoverBadge 基础色调 */}
          <div className="rounded-card border border-line bg-surface overflow-hidden min-w-0">
            <div
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-muted/60",
                isCompact ? "px-3.5 py-2" : "px-4 py-2.5",
              )}
            >
              <h4 className="text-xs sm:text-[13px] font-semibold text-ink">
                封面磨砂徽标基础色调（CoverBadge）
              </h4>
              <span className="text-[11px] font-mono text-ink-muted">
                live / default / muted / warn / mono · 浅深双衬底对比
              </span>
            </div>

            <div
              className={cn(
                "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3",
                isCompact ? "gap-3 p-3.5" : "gap-4 p-4",
              )}
            >
              {BASE_COVER_BADGE_TONES.map((item) => (
                <div
                  key={item.key}
                  className={cn(
                    "rounded-control border border-line bg-surface-elevated/40 min-w-0 flex flex-col",
                    isCompact ? "p-2.5 space-y-2" : "p-3 space-y-2.5",
                  )}
                >
                  <CoverBadgeBackdrop>{item.badge}</CoverBadgeBackdrop>
                  <div className="space-y-1 min-w-0">
                    <p className="font-mono text-[11px] font-medium text-ink truncate">
                      {item.propLabel}
                    </p>
                    <p className="text-xs text-ink-secondary leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 2. 观影域 5 态对照 */}
          <StatusMatrixPanel
            icon={<Tv className="size-3.5" strokeWidth={1.75} />}
            title="观影域（剧集 / 电影 / 番剧）状态对照"
            summary="5 态 · 6 种封面表现"
            domain="watch"
            rows={WATCH_STATUS_MATRIX}
            isCompact={isCompact}
          />

          {/* 3. 游戏域 7 态对照 */}
          <StatusMatrixPanel
            icon={<Gamepad2 className="size-3.5" strokeWidth={1.75} />}
            title="游戏域状态对照"
            summary="7 态 · 9 种封面表现"
            domain="game"
            rows={GAME_STATUS_MATRIX}
            isCompact={isCompact}
          />
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="work-card"
        title="WorkCard · 观影域全 5 态、封面兜底与进度条"
        note="正在看（18/76 + 16:9 横图 + 进度条） / 已看完（2:3 竖图虚化兜底 + 超长标题 + 100%） / 已私下补完（双勾 + 保留真实直播进度 18/76） / 断章中（4/12 + 无封面 + 右上角暂缺录播 + 零进度条） / 已放弃（禁止图标 + 零进度条）"
      >
        <div
          className={cn(
            "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3",
            isCompact ? "gap-3.5" : "gap-x-5 gap-y-6",
          )}
        >
          {SAMPLE_WATCH_WORKS.map((work, idx) => (
            <WorkCard key={work.id} work={work} priority={idx === 0} />
          ))}
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="work-card-game"
        title="WorkCard · 游戏域全 7 态与进度摘要"
        note="游玩中 / 已通关 / 已私下通关（2:3 竖图兜底 + 超长摘要截断） / 常驻 / 浅尝 / 试玩 / 暂搁 / 已放弃（无封面 + 右上角暖琥珀暂缺录播叠加）；游戏域无集数与底沿进度条，正文下方展示 progressSummary。"
      >
        <div
          className={cn(
            "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3",
            isCompact ? "gap-3.5" : "gap-x-5 gap-y-6",
          )}
        >
          {SAMPLE_GAME_WORKS.map((work) => (
            <WorkCard key={work.id} work={work} />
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
        id="title-cover-artwork"
        title="CoverMedia & TitleCoverArtwork · 无封面标题视觉（16:9 横版 vs 2:3 竖版）"
        note="按标题确定性哈希选择 4 种几何底纹（正交网格 / 斜向细线 / 几何角弧 / 标尺刻度），@container 阶梯适配微缩（<84px）、中图（84–159px）与常规卡片（>=160px），并与上下角标及底沿进度条保持安全间距。"
      >
        <div className={cn("min-w-0", isCompact ? "space-y-4" : "space-y-5")}>
          <div className="grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] gap-4 min-w-0">
            {/* 16:9 横版样本 */}
            <div className="rounded-card border border-line bg-surface p-3.5 space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  16:9 横版刊头版式
                </span>
                <span className="text-[11px] font-mono text-ink-muted">
                  landscape · 左对齐刊头 + 角标安全区
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <CoverMedia
                  title="《黑暗之魂 3》环印城全收集"
                  fallbackLabel="游戏"
                  topLeftBadge={<CoverBadge>EP18</CoverBadge>}
                  topRightBadge={
                    <CoverBadge
                      tone="warn"
                      icon={
                        <VideoOff
                          className="size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      }
                    >
                      暂缺录播
                    </CoverBadge>
                  }
                  badge={
                    <CoverBadge
                      tone="live"
                      icon={
                        <Play
                          className="size-3 shrink-0 text-status-ok fill-current"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      }
                    >
                      游玩中
                    </CoverBadge>
                  }
                  progressPercent={42}
                />
                <div className="@container relative aspect-video w-full overflow-hidden rounded-control border border-line bg-surface-muted select-none">
                  <TitleCoverArtwork
                    title="STEINS;GATE 0（命运石之门 零）"
                    orientation="landscape"
                    eyebrow="番剧"
                    imageFailed
                  />
                </div>
              </div>
            </div>

            {/* 2:3 竖版样本 */}
            <div className="rounded-card border border-line bg-surface p-3.5 space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  2:3 竖版精装海报
                </span>
                <span className="text-[11px] font-mono text-ink-muted">
                  portrait · 内框 + 居中排版 + 底部印记
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <CoverMedia
                  orientation="portrait"
                  title="「葬送的芙莉莲」一级魔法使篇"
                  fallbackLabel="番剧"
                />
                <div className="@container relative aspect-[2/3] w-full overflow-hidden rounded-control border border-line bg-surface-muted select-none">
                  <TitleCoverArtwork
                    title="十三机兵防卫圈"
                    orientation="portrait"
                    eyebrow="游戏"
                    imageFailed
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 尺寸阶梯对比：<84px 微缩 vs 84–159px 中图 */}
          <div className="rounded-card border border-line bg-surface p-3.5 space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink">
                缩略图容器阶梯对比（@container）
              </span>
              <span className="text-[11px] font-mono text-ink-muted">
                44px / 48px / 80px（微缩字标）· 96px / 128px（紧凑排版）
              </span>
            </div>
            <div className="flex flex-wrap items-end gap-4">
              <div className="space-y-1">
                <CoverMedia
                  title="《双人成行》"
                  className="w-11"
                />
                <p className="text-[11px] font-mono text-ink-muted">44px 横</p>
              </div>
              <div className="space-y-1">
                <CoverMedia
                  orientation="portrait"
                  title="《双人成行》"
                  className="w-12"
                />
                <p className="text-[11px] font-mono text-ink-muted">48px 竖</p>
              </div>
              <div className="space-y-1">
                <CoverMedia
                  title="cyberpunk 2077"
                  className="w-20"
                />
                <p className="text-[11px] font-mono text-ink-muted">80px 横</p>
              </div>
              <div className="space-y-1">
                <CoverMedia
                  orientation="portrait"
                  title="cyberpunk 2077"
                  fallbackLabel="游戏"
                  className="w-24"
                />
                <p className="text-[11px] font-mono text-ink-muted">96px 竖</p>
              </div>
              <div className="space-y-1">
                <CoverMedia
                  title="甄嬛传 · 滴血验亲名场面"
                  fallbackLabel="剧集"
                  className="w-32"
                />
                <p className="text-[11px] font-mono text-ink-muted">128px 横</p>
              </div>
            </div>
          </div>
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
