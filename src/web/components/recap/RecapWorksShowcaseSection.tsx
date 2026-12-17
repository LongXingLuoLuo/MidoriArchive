import type { RecapWorkItem } from "@/shared/types";
import { getWorkStatusLabel } from "@/config/site.config";
import { CoverMedia } from "@/web/components/CoverMedia";
import { Badge } from "@/web/components/ui";
import { RecapSectionHeader, ScrollReveal } from "./RecapMotion";
import {
  formatCompactHours,
  formatPct,
  formatShortCnDate,
  resolveSlotColorVar,
} from "./recapUtils";

export interface RecapWorksShowcaseSectionProps {
  index?: string;
  year: number;
  topGames: RecapWorkItem[];
  onOpenWork: (workId: string, list: RecapWorkItem[]) => void;
  onViewAllGames: () => void;
}

/** 统计 12 个月活跃月份与连续区段 */
function getActiveMonthRanges(
  durations: number[],
  counts: number[],
): { activeMonths: number[]; ranges: Array<[number, number]> } {
  const activeMonths: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    if ((durations[i] ?? 0) > 0 || (counts[i] ?? 0) > 0) {
      activeMonths.push(i + 1);
    }
  }
  const ranges: Array<[number, number]> = [];
  for (const month of activeMonths) {
    const prev = ranges[ranges.length - 1];
    if (prev && month === prev[1] + 1) {
      prev[1] = month;
    } else {
      ranges.push([month, month]);
    }
  }
  return { activeMonths, ranges };
}

/** 将 12 个月活跃数组归纳为自然语言活跃时段 */
function formatActiveMonthsSummary(
  durations: number[],
  counts: number[],
  mode: "narrative" | "compact",
): string | null {
  const { activeMonths, ranges } = getActiveMonthRanges(durations, counts);
  if (activeMonths.length === 0) return null;
  if (activeMonths.length === 12) {
    return mode === "narrative" ? "全年 12 个月均有出勤" : "全年活跃";
  }

  const labels = ranges.map(([start, end]) =>
    start === end ? `${start} 月` : `${start}–${end} 月`,
  );

  if (mode === "compact") {
    if (labels.length <= 3) return labels.join("、");
    return `横跨 ${activeMonths.length} 个月`;
  }

  if (ranges.length === 1) {
    return `${labels[0]}集中游玩`;
  }
  if (ranges.length <= 3) {
    return `${labels.join("、")}活跃`;
  }
  return `${labels.slice(0, 2).join("、")}等 ${activeMonths.length} 个月活跃`;
}

/** 解析 YYYY-MM-DD 为 UTC 毫秒时间戳 */
function parseIsoDayUtcMs(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(ms) ? ms : null;
}

/** 第一层：Steam Replay 风格精选游戏专属彩蛋梗（按标题关键词匹配并结合状态微调） */
function matchGameEasterEgg(game: RecapWorkItem): string | null {
  const normalized = game.title.toLowerCase();
  const has = (...keywords: string[]) =>
    keywords.some((kw) => normalized.includes(kw));

  if (has("天国：拯救", "天国:拯救", "天国拯救", "kingdom come")) {
    return game.status === "paused"
      ? "要是你说这几十小时全花在打铁、偷马、打骰子，主线压根没推完，我们也信。"
      : "从铁匠铺学徒一路混成波西米亚传奇，亨利这趟中世纪之旅没白跑。";
  }
  if (has("影之刃零", "phantom blade")) {
    return "刀光剑影里和 Boss 签了长期对线协议，每次都说「再拼一把就收手」";
  }
  if (has("哀鸿")) {
    return "一脚踏进十日烟雨便再没抽身，刀子一把接一把，硬是推到终章";
  }
  if (has("活侠传")) {
    return "逆天改命靠骰子，上头靠剧情——唐门这趟江湖走得够入戏";
  }
  if (has("鬼武者", "onimusha")) {
    return "一闪的手感一旦热起来就收不住，吸魂吸到停不下来";
  }
  if (has("博德之门", "baldur")) {
    return "建人物花了半天，第一章探索到天荒地老，至于博德之门长啥样不着急";
  }
  if (has("艾尔登法环", "elden ring")) {
    return "在交界地和各位半神反复切磋，赐福点的火光比家里的灯还熟";
  }
  if (has("黑神话", "black myth")) {
    return "八十一难一路棍扫乾坤，定身劈棍的手感已经刻进 DNA";
  }
  if (has("赛博朋克", "cyberpunk")) {
    return "夜之城没有活着的传奇，但支线委托和街头风景一个也没落下";
  }
  if (has("只狼", "sekiro")) {
    return "犹豫就会败北，在清脆的打铁声里把招式全练成了肌肉记忆";
  }
  if (has("空洞骑士", "hollow knight")) {
    return "圣巢迷路指南资深读者，也是每一张长椅最忠实的信徒";
  }
  if (has("怪物猎人", "monster hunter")) {
    return "猫车坐得越多，狩猎手感越稳——今天也顺手刷件新装备";
  }
  if (has("星露谷", "stardew")) {
    return "本来只想种两块地就睡，回过神来鹈鹕镇又过完了一整个季节";
  }
  if (has("潜水员戴夫", "dave the diver")) {
    return "白天潜海抓鱼、晚上回寿司店端盘子，比真正上班还敬业";
  }
  if (has("底特律", "detroit")) {
    return "每个分支选项都像在做灵魂拷问，生怕手一抖把全员送进坏结局";
  }
  return null;
}

/** Steam Replay 风格双层轻吐槽生成器：游戏专属彩蛋优先 + 纯玩家体验兜底（同屏去重） */
function buildGameCommentaries(games: RecapWorkItem[]): Map<string, string> {
  const result = new Map<string, string>();
  const usedRuleKeys = new Set<string>();

  for (const game of games) {
    const easterEgg = matchGameEasterEgg(game);
    if (easterEgg) {
      result.set(game.id, easterEgg);
      continue;
    }

    const avgHours =
      game.estimatedDurationSec / 3600 / Math.max(1, game.streamCount);
    const { activeMonths } = getActiveMonthRanges(
      game.monthlyDurationSec,
      game.monthlyCounts,
    );
    const firstMs = parseIsoDayUtcMs(game.firstStreamDate);
    const lastMs = parseIsoDayUtcMs(game.lastStreamDate);
    const spanDays =
      firstMs !== null && lastMs !== null && lastMs >= firstMs
        ? Math.max(1, Math.round((lastMs - firstMs) / 86_400_000) + 1)
        : null;

    const candidates: Array<{ key: string; text: string }> = [];

    if (game.status === "paused") {
      candidates.push({
        key: "paused",
        text: "支线清得比谁都起劲，主线却在终点前体面地留给了「下次一定」",
      });
    }
    if (activeMonths.length === 1 && game.status === "completed") {
      candidates.push({
        key: "single_month_clear",
        text: "点开「开始游戏」就再没抽身，一口气从序章推到制作人名单",
      });
    }
    if (avgHours >= 5.5) {
      candidates.push({
        key: "marathon_session",
        text: "每次都说「就推到下一个存档点」，回过神来天都快亮了",
      });
    }
    if (
      spanDays !== null &&
      spanDays > 0 &&
      spanDays <= 45 &&
      game.status === "completed"
    ) {
      candidates.push({
        key: "dense_clear",
        text: "主线支线连轴转，那阵子脑子里大概全是它的剧情和手感",
      });
    }
    if (!game.isNewInYear) {
      candidates.push({
        key: "cross_year",
        text: "去年的存档还没凉透，今年读档接着肝——好游戏经得起跨年",
      });
    }
    if (game.status === "recurring") {
      candidates.push({
        key: "recurring",
        text: "电子榨菜界的常青树，不知道玩什么时总会默默点开它",
      });
    }
    if (game.status === "in_progress") {
      candidates.push({
        key: "in_progress",
        text: "存档还在继续变厚，离看见通关字幕还有一段冒险要走",
      });
    }
    candidates.push({
      key: "fallback",
      text: "从初见开荒到一路推进，这段冒险绝对值回票价",
    });

    const picked =
      candidates.find((c) => !usedRuleKeys.has(c.key)) ?? candidates[0];
    usedRuleKeys.add(picked.key);
    result.set(game.id, picked.text);
  }

  return result;
}

/** 构造 #01 极轻档案事实行（首尾出勤日期 + 可选切片数） */
function buildTop1ArchiveFact(game: RecapWorkItem): string | null {
  const parts: string[] = [];
  if (game.firstStreamDate && game.lastStreamDate) {
    if (game.firstStreamDate === game.lastStreamDate) {
      parts.push(`出勤 ${formatShortCnDate(game.firstStreamDate)}`);
    } else {
      parts.push(
        `首播 ${formatShortCnDate(game.firstStreamDate)} · 最近 ${formatShortCnDate(game.lastStreamDate)}`,
      );
    }
  } else if (game.firstStreamDate) {
    parts.push(`首播 ${formatShortCnDate(game.firstStreamDate)}`);
  } else if (game.lastStreamDate) {
    parts.push(`最近 ${formatShortCnDate(game.lastStreamDate)}`);
  }

  if (game.clipCount > 0) {
    parts.push(`收录 ${game.clipCount} 条切片`);
  }

  return parts.length > 0 ? parts.join(" · ") : null;
}

/** #01 年度第一主力：宽幅编辑部 Hero 舞台 */
function TopGameHero({
  game,
  commentary,
  onClick,
}: {
  game: RecapWorkItem;
  commentary: string;
  onClick: () => void;
}) {
  const colorVar =
    game.colorSlot !== null
      ? resolveSlotColorVar(game.colorSlot)
      : "var(--accent-primary)";
  const statusLabel = getWorkStatusLabel(game.status, "game");
  const activeNarrative = formatActiveMonthsSummary(
    game.monthlyDurationSec,
    game.monthlyCounts,
    "narrative",
  );
  const archiveFact = buildTop1ArchiveFact(game);

  return (
    <button
      type="button"
      onClick={onClick}
      className="recap-top1-stage group grid grid-cols-1 md:grid-cols-12 items-stretch w-full text-left rounded-card overflow-hidden cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      {/* 左侧 58%：干净完整的 16:9 横版大图封面，零贴纸遮挡 */}
      <div className="md:col-span-7 bg-surface-muted overflow-hidden flex items-center">
        <CoverMedia
          coverUrl={game.coverUrl}
          posterUrl={game.posterUrl}
          title={game.title}
          framed={false}
          hoverZoom
          sizePreset="detail"
          sizes="(min-width: 1024px) 580px, (min-width: 768px) 58vw, 100vw"
          className="w-full"
        />
      </div>

      {/* 右侧 42%：杂志编辑部排版信息区（上标题 + 中轻吐槽短评与档案小字 + 下左辅右主） */}
      <div className="md:col-span-5 p-5 sm:p-6 lg:p-7 flex flex-col justify-between gap-5 min-w-0">
        {/* 上半部：眉标与标题 */}
        <div className="space-y-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="size-2 rounded-full shrink-0"
              style={{ backgroundColor: colorVar }}
              aria-hidden="true"
            />
            <span className="font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-ink-muted tabular-nums truncate">
              NO.01 · 年度主力之最
            </span>
          </div>

          <div className="flex items-start justify-between gap-2.5">
            <h3 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink leading-snug line-clamp-2 group-hover:text-accent transition-colors">
              {game.title}
            </h3>
            <Badge
              variant={game.status === "completed" ? "success" : "default"}
              className="shrink-0 mt-1"
            >
              {statusLabel}
            </Badge>
          </div>
        </div>

        {/* 中段：编辑部引用短评 + 首尾出勤档案小字 */}
        <div
          className="border-l-2 pl-3.5 space-y-2 min-w-0"
          style={{
            borderColor: `color-mix(in srgb, ${colorVar} 75%, transparent)`,
          }}
        >
          <p className="text-[13px] sm:text-sm leading-relaxed text-ink-secondary">
            {commentary}
          </p>
          {game.progressSummary && (
            <p className="text-xs text-ink-muted line-clamp-1">
              {game.progressSummary}
            </p>
          )}
          {archiveFact && (
            <p className="text-[11px] text-ink-muted tabular-nums">
              {archiveFact}
            </p>
          )}
        </div>

        {/* 下半部：左下辅助信息 + 右下超大号场数锚点 */}
        <div className="flex items-end justify-between gap-4 pt-1 min-w-0">
          <div className="space-y-1 min-w-0">
            <p className="text-xs sm:text-[13px] text-ink-secondary tabular-nums">
              约{" "}
              <span className="font-medium text-ink">
                {formatCompactHours(game.estimatedDurationSec)}
              </span>
              {game.yearSharePct > 0 && (
                <>
                  <span className="mx-1.5 text-line-strong" aria-hidden="true">
                    ·
                  </span>
                  <span>占全年 {formatPct(game.yearSharePct)}</span>
                </>
              )}
            </p>
            {activeNarrative && (
              <p className="text-xs text-ink-muted truncate">{activeNarrative}</p>
            )}
          </div>

          <div className="flex items-baseline justify-end gap-1.5 shrink-0 text-right font-display tabular-nums leading-none">
            <span className="text-5xl sm:text-6xl font-bold tracking-tight text-ink">
              {game.streamCount}
            </span>
            <span className="text-sm sm:text-base font-medium text-ink-muted">
              场
            </span>
          </div>
        </div>
      </div>
    </button>
  );
}

/** #02–#05 无框无横线编辑部榜单行 */
function TopGameRankingRow({
  game,
  rank,
  maxStreamCount,
  commentary,
  onClick,
}: {
  game: RecapWorkItem;
  rank: number;
  maxStreamCount: number;
  commentary: string;
  onClick: () => void;
}) {
  const colorVar =
    game.colorSlot !== null
      ? resolveSlotColorVar(game.colorSlot)
      : "var(--accent-primary)";
  const statusLabel = getWorkStatusLabel(game.status, "game");
  const activeCompact = formatActiveMonthsSummary(
    game.monthlyDurationSec,
    game.monthlyCounts,
    "compact",
  );
  const ratioPct =
    maxStreamCount > 0
      ? Math.min(
          100,
          Math.max(4, Math.round((game.streamCount / maxStreamCount) * 100)),
        )
      : 0;

  const secondaryMetaParts: string[] = [];
  if (activeCompact) secondaryMetaParts.push(activeCompact);
  if (game.progressSummary) secondaryMetaParts.push(game.progressSummary);

  return (
    <button
      type="button"
      onClick={onClick}
      className="recap-rank-row group block w-full text-left py-3.5 sm:py-4 px-2.5 sm:px-3.5 rounded-card cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <div className="flex items-start sm:items-center gap-3 sm:gap-5">
        {/* 1. 独立大号排行数字 */}
        <span className="font-mono text-xl sm:text-[26px] font-medium tabular-nums tracking-tight text-ink-muted/60 group-hover:text-ink transition-colors w-7 sm:w-10 shrink-0 select-none pt-0.5 sm:pt-0">
          {String(rank).padStart(2, "0")}
        </span>

        {/* 2. 干净的 16:9 横版缩略封面 */}
        <div className="w-24 sm:w-32 md:w-36 shrink-0 rounded-[calc(var(--radius-control)+2px)] overflow-hidden bg-surface-muted">
          <CoverMedia
            coverUrl={game.coverUrl}
            posterUrl={game.posterUrl}
            title={game.title}
            framed={false}
            hoverZoom
            sizePreset="thumb"
            sizes="(min-width: 768px) 144px, (min-width: 640px) 128px, 96px"
          />
        </div>

        {/* 3. 作品信息区 */}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            {game.colorSlot !== null && (
              <span
                className="size-2 rounded-full shrink-0 mt-1.5 sm:mt-0"
                style={{ backgroundColor: colorVar }}
                title="与上方月度柱状图对应色槽"
                aria-hidden="true"
              />
            )}
            <h3 className="text-sm sm:text-base font-semibold text-ink leading-snug line-clamp-2 sm:truncate group-hover:text-accent transition-colors">
              {game.title}
            </h3>
            <Badge
              variant={game.status === "completed" ? "success" : "default"}
              className="hidden sm:inline-flex shrink-0"
            >
              {statusLabel}
            </Badge>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <Badge
              variant={game.status === "completed" ? "success" : "default"}
              className="sm:hidden shrink-0"
            >
              {statusLabel}
            </Badge>
            {secondaryMetaParts.length > 0 && (
              <p className="text-xs text-ink-muted truncate">
                {secondaryMetaParts.join(" · ")}
              </p>
            )}
          </div>

          {commentary && (
            <p className="text-xs text-ink-secondary/85 leading-relaxed line-clamp-2">
              {commentary}
            </p>
          )}
        </div>

        {/* 4. 桌面端中右区：拉长加厚比例轨 + 上方轻量辅助时长占比 */}
        <div className="hidden sm:block sm:w-48 md:w-64 lg:w-72 shrink-0 space-y-2">
          <p className="text-xs text-ink-muted tabular-nums truncate">
            约 {formatCompactHours(game.estimatedDurationSec)}
            {game.yearSharePct > 0
              ? ` · 占全年 ${formatPct(game.yearSharePct)}`
              : ""}
          </p>
          <div
            className="h-1 w-full rounded-pill overflow-hidden recap-rank-ratio-track"
            aria-hidden="true"
          >
            <div
              className="h-full rounded-pill"
              style={{
                width: `${ratioPct}%`,
                backgroundColor: colorVar,
                opacity: 0.88,
              }}
            />
          </div>
        </div>

        {/* 5. 桌面端最右侧：放大场数视觉锚点 */}
        <div className="hidden sm:flex items-baseline justify-end gap-1 min-w-[4.5rem] shrink-0 text-right font-display tabular-nums leading-none">
          <span className="text-2xl font-semibold tracking-tight text-ink">
            {game.streamCount}
          </span>
          <span className="text-xs font-normal text-ink-muted">场</span>
        </div>
      </div>

      {/* 移动端量化对比与拉满比例轨 */}
      <div className="sm:hidden mt-3 pl-10 space-y-2">
        <div className="flex items-baseline justify-between gap-2 tabular-nums">
          <span className="text-xs text-ink-muted">
            约 {formatCompactHours(game.estimatedDurationSec)}
            {game.yearSharePct > 0
              ? ` · 占全年 ${formatPct(game.yearSharePct)}`
              : ""}
          </span>
          <span className="inline-flex items-baseline gap-0.5 font-display leading-none shrink-0">
            <span className="text-lg font-semibold tracking-tight text-ink">
              {game.streamCount}
            </span>
            <span className="text-xs font-normal text-ink-muted">场</span>
          </span>
        </div>
        <div
          className="h-1 w-full rounded-pill overflow-hidden recap-rank-ratio-track"
          aria-hidden="true"
        >
          <div
            className="h-full rounded-pill"
            style={{
              width: `${ratioPct}%`,
              backgroundColor: colorVar,
              opacity: 0.88,
            }}
          />
        </div>
      </div>
    </button>
  );
}

export function RecapWorksShowcaseSection({
  index = "05",
  year,
  topGames,
  onOpenWork,
}: RecapWorksShowcaseSectionProps) {
  if (topGames.length === 0) return null;

  const orderedTopGames = [...topGames].sort(
    (a, b) =>
      b.streamCount - a.streamCount ||
      b.estimatedDurationSec - a.estimatedDurationSec,
  );
  const topFive = orderedTopGames.slice(0, 5);
  const [champion, ...runnersUp] = topFive;
  const maxStreamCount = Math.max(
    1,
    champion.streamCount,
    ...runnersUp.map((g) => g.streamCount),
  );
  const commentaries = buildGameCommentaries(topFive);

  return (
    <section id="recap-games" className="scroll-mt-20 space-y-6">
      <ScrollReveal>
        <RecapSectionHeader
          index={index}
          eyebrow="Top 5 Games"
          title={`${year} 年度主力游戏榜`}
          subtitle={`从全年 ${orderedTopGames.length} 款游戏中按出勤场次精选 Top ${topFive.length} 作品，点击任意条目展开年度档案与场次明细。`}
        />
      </ScrollReveal>

      <div className="space-y-5 sm:space-y-6">
        {/* #01 宽幅主角舞台 */}
        <ScrollReveal delayMs={30}>
          <TopGameHero
            game={champion}
            commentary={commentaries.get(champion.id) ?? ""}
            onClick={() => onOpenWork(champion.id, orderedTopGames)}
          />
        </ScrollReveal>

        {/* #02–#05 无框无横线编辑部榜单行 */}
        {runnersUp.length > 0 && (
          <div className="space-y-2.5 sm:space-y-1.5">
            {runnersUp.map((game, idx) => (
              <ScrollReveal key={game.id} delayMs={(idx + 1) * 45}>
                <TopGameRankingRow
                  game={game}
                  rank={idx + 2}
                  maxStreamCount={maxStreamCount}
                  commentary={commentaries.get(game.id) ?? ""}
                  onClick={() => onOpenWork(game.id, orderedTopGames)}
                />
              </ScrollReveal>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
