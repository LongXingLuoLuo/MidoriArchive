import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Dices,
  FastForward,
  Film,
  Gamepad2,
  Loader2,
  Mic,
  MicOff,
  RotateCw,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { getWorkStatusLabel } from "@/config/site.config";
import {
  isGameCategory,
  type PublicWorkSummaryDto,
  type WorkCategory,
  type WorkStatus,
} from "@/shared/types";
import { fetchPublicWorks, isAbortError } from "@/web/api/public";
import { CoverMedia } from "@/web/components/CoverMedia";
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/web/components/ui";
import {
  buildCaseRollPlan,
  createCaseSoundEngine,
  easeOutCaseSpin,
  filterCaseCandidates,
  type CaseDomainFilter,
  type CaseRollPlan,
  type CaseSoundEngine,
} from "@/web/lib/randomWorkCase";
import { cn } from "@/web/lib/utils";
import { useFilterPreferences } from "@/web/hooks/useFilterPreferences";
import {
  CatalogFilterToggle,
  CatalogSegmentedGroup,
  CatalogSegmentedItem,
} from "./CatalogToolbar";
import { StateView } from "./StateView";

export interface RandomWorkCaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  works?: readonly PublicWorkSummaryDto[];
  initialDomain?: CaseDomainFilter;
  onSelectWork: (work: PublicWorkSummaryDto) => void;
}

const DOMAIN_OPTIONS: ReadonlyArray<{ key: CaseDomainFilter; label: string }> = [
  { key: "all", label: "全部" },
  { key: "watch", label: "影音" },
  { key: "game", label: "游戏" },
];

const CATEGORY_LABEL: Record<WorkCategory, string> = {
  game: "游戏",
  movie: "电影",
  series: "剧集",
  anime: "番剧",
  video_series: "视频系列",
  other: "其他",
};

const CARD_W = 156;
const CARD_GAP = 10;
const STRIDE = CARD_W + CARD_GAP;
const SPIN_DURATION_MS = 3900;

type RollPhase = "idle" | "spinning" | "revealed";

function getStatusAccentBarClass(status: WorkStatus): string {
  switch (status) {
    case "in_progress":
    case "recurring":
      return "bg-accent";
    case "completed":
      return "bg-status-ok";
    case "paused":
      return "bg-status-warn";
  }
}

function getStatusBadgeVariant(
  status: WorkStatus,
): "accent" | "success" | "warn" | "default" {
  switch (status) {
    case "in_progress":
    case "recurring":
      return "accent";
    case "completed":
      return "success";
    case "paused":
      return "warn";
  }
}

function formatWinnerProgress(work: PublicWorkSummaryDto): string | null {
  if (isGameCategory(work.category)) {
    return work.progressSummary?.trim() || null;
  }
  if (work.currentEpisode !== null && work.currentEpisode > 0) {
    if (work.totalEpisodes !== null && work.totalEpisodes > 0) {
      return `已看 ${work.currentEpisode} / ${work.totalEpisodes} 集`;
    }
    return `已看至第 ${work.currentEpisode} 集`;
  }
  if (work.totalEpisodes !== null && work.totalEpisodes > 0) {
    return `共 ${work.totalEpisodes} 集`;
  }
  return null;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function computeTargetX(viewportWidth: number, plan: CaseRollPlan): number {
  return (
    viewportWidth / 2 -
    (plan.winnerIndex * STRIDE + CARD_W / 2 + plan.offsetRatio * CARD_W)
  );
}

function computeStartX(viewportWidth: number): number {
  return viewportWidth / 2 - (2 * STRIDE + CARD_W / 2);
}

export function RandomWorkCaseDialog({
  open,
  onOpenChange,
  works,
  initialDomain = "all",
  onSelectWork,
}: RandomWorkCaseDialogProps) {
  const [domain, setDomain] = useState<CaseDomainFilter>(initialDomain);
  const {
    hideNoActiveVideo: onlyActiveVideo,
    hideCommentary: excludeCommentary,
    setHideNoActiveVideo,
    setHideCommentary,
  } = useFilterPreferences();
  const [muted, setMuted] = useState(false);

  // 兜底作品池（当调用方未传入或为空时自动加载）
  const [fallbackWorks, setFallbackWorks] = useState<PublicWorkSummaryDto[]>([]);
  const [fallbackLoading, setFallbackLoading] = useState(false);
  const [fallbackError, setFallbackError] = useState<string | null>(null);
  const [fallbackReloadTick, setFallbackReloadTick] = useState(0);

  const [plan, setPlan] = useState<CaseRollPlan | null>(null);
  const [phase, setPhase] = useState<RollPhase>("idle");
  const [rollToken, setRollToken] = useState(0);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const soundEngineRef = useRef<CaseSoundEngine | null>(null);
  const mutedRef = useRef(muted);
  const viewportWidthRef = useRef(640);
  const planRef = useRef<CaseRollPlan | null>(null);
  const phaseRef = useRef<RollPhase>("idle");

  mutedRef.current = muted;
  planRef.current = plan;
  phaseRef.current = phase;

  const ensureSoundEngine = useCallback((): CaseSoundEngine => {
    if (!soundEngineRef.current) {
      soundEngineRef.current = createCaseSoundEngine();
    }
    return soundEngineRef.current;
  }, []);

  const stopAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  // 组件卸载时彻底释放动画与 AudioContext
  useEffect(() => {
    return () => {
      stopAnimation();
      soundEngineRef.current?.dispose();
      soundEngineRef.current = null;
    };
  }, [stopAnimation]);

  // 弹窗打开时对齐初始域；关闭时中止动画
  useEffect(() => {
    if (open) {
      setDomain(initialDomain);
    } else {
      stopAnimation();
      setPhase("idle");
      setPlan(null);
    }
  }, [open, initialDomain, stopAnimation]);

  const hasExternalWorks = Boolean(works && works.length > 0);
  const effectiveWorks = hasExternalWorks ? works! : fallbackWorks;
  const isFallbackLoading = !hasExternalWorks && fallbackLoading;
  const activeFallbackError = hasExternalWorks ? null : fallbackError;

  // 外部 works 为空且打开弹窗时自动兜底拉取作品池
  useEffect(() => {
    if (!open || hasExternalWorks || fallbackWorks.length > 0) {
      setFallbackLoading(false);
      return;
    }

    const controller = new AbortController();
    setFallbackLoading(true);
    setFallbackError(null);

    fetchPublicWorks({ group: "all" }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setFallbackWorks(res.items);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setFallbackError(
          err instanceof Error && err.message
            ? err.message
            : "作品列表加载失败，请稍后重试。",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setFallbackLoading(false);
        }
      });

    return () => {
      controller.abort();
      setFallbackLoading(false);
    };
  }, [open, hasExternalWorks, fallbackWorks.length, fallbackReloadTick]);

  const candidates = useMemo(
    () =>
      filterCaseCandidates(effectiveWorks, {
        domain,
        onlyActiveVideo,
        excludeCommentary,
      }),
    [effectiveWorks, domain, onlyActiveVideo, excludeCommentary],
  );

  // 未开抽时的静态预览轨道（填满视窗宽度，让用户打开即可看到候选池已就绪）
  const idlePreviewWorks = useMemo(() => {
    if (candidates.length === 0) return [];
    const previewCount = 7;
    return Array.from({ length: previewCount }, (_, index) => {
      const work = candidates[index % candidates.length]!;
      return { slotIndex: index, work };
    });
  }, [candidates]);

  // 测量并追踪滚轴视窗宽度，窗口变化时若已揭晓则即时校准落点
  useEffect(() => {
    if (!open) return;
    const viewport = viewportRef.current;
    if (!viewport) return;

    const syncWidth = () => {
      const width = viewport.getBoundingClientRect().width;
      if (width > 0) {
        viewportWidthRef.current = width;
        if (phaseRef.current === "revealed" && planRef.current && trackRef.current) {
          const settledX = computeTargetX(width, planRef.current);
          trackRef.current.style.transform = `translate3d(${settledX}px, 0, 0)`;
        }
      }
    };

    syncWidth();

    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }

    const observer = new ResizeObserver(syncWidth);
    observer.observe(viewport);
    return () => {
      observer.disconnect();
    };
  }, [open, plan]);

  const startRoll = useCallback(
    (
      pool: readonly PublicWorkSummaryDto[],
      excludeWorkId: string | null = null,
    ) => {
      stopAnimation();
      const nextPlan = buildCaseRollPlan(pool, { excludeWorkId });
      if (!nextPlan) {
        setPlan(null);
        setPhase("idle");
        return;
      }

      setPlan(nextPlan);
      setPhase("spinning");
      setRollToken((token) => token + 1);
    },
    [stopAnimation],
  );

  // 抽选进行中若候选池变为空，则中止并回到待抽态；已揭晓的结果不因切换筛选而被清空
  useEffect(() => {
    if (!open || isFallbackLoading) return;
    if (candidates.length === 0 && phaseRef.current === "spinning") {
      stopAnimation();
      setPlan(null);
      setPhase("idle");
    }
  }, [open, candidates.length, isFallbackLoading, stopAnimation]);

  // 驱动 60fps 物理减速滚轴与机械拨片音效
  useEffect(() => {
    if (!open || !plan || phase !== "spinning" || rollToken === 0) return;

    let cancelled = false;

    const beginSpin = () => {
      if (cancelled) return;
      const track = trackRef.current;
      const viewport = viewportRef.current;
      if (!track || !viewport) {
        // Portal 刚挂载时等待下一帧 DOM 节点就绪，避免静默丢失本次抽选
        rafRef.current = window.requestAnimationFrame(beginSpin);
        return;
      }

      const measuredWidth = viewport.getBoundingClientRect().width;
      const viewportWidth =
        measuredWidth > 0 ? measuredWidth : viewportWidthRef.current;
      viewportWidthRef.current = viewportWidth;

      const targetX = computeTargetX(viewportWidth, plan);

      // 遵循 prefers-reduced-motion：直接定格并柔和揭晓，不高速滚动
      if (prefersReducedMotion()) {
        track.style.transform = `translate3d(${targetX}px, 0, 0)`;
        setPhase("revealed");
        if (!mutedRef.current) {
          ensureSoundEngine().playReveal();
        }
        return;
      }

      const startX = computeStartX(viewportWidth);
      const deltaX = targetX - startX;
      track.style.transform = `translate3d(${startX}px, 0, 0)`;

      let startTime: number | null = null;
      let lastTickSlot = Math.floor((viewportWidth / 2 - startX) / STRIDE);
      const soundEngine = ensureSoundEngine();

      const step = (timestamp: number) => {
        if (cancelled) return;
        if (startTime === null) {
          startTime = timestamp;
        }
        const elapsed = timestamp - startTime;
        const rawProgress = Math.min(1, Math.max(0, elapsed / SPIN_DURATION_MS));
        const eased = easeOutCaseSpin(rawProgress);
        const currentX = startX + deltaX * eased;

        if (trackRef.current) {
          trackRef.current.style.transform = `translate3d(${currentX}px, 0, 0)`;
        }

        const currentSlot = Math.floor((viewportWidth / 2 - currentX) / STRIDE);
        if (currentSlot !== lastTickSlot) {
          lastTickSlot = currentSlot;
          if (!mutedRef.current) {
            soundEngine.playTick(rawProgress);
          }
        }

        if (rawProgress < 1) {
          rafRef.current = window.requestAnimationFrame(step);
        } else {
          rafRef.current = null;
          if (trackRef.current) {
            trackRef.current.style.transform = `translate3d(${targetX}px, 0, 0)`;
          }
          setPhase("revealed");
          if (!mutedRef.current) {
            soundEngine.playReveal();
          }
        }
      };

      rafRef.current = window.requestAnimationFrame(step);
    };

    beginSpin();

    return () => {
      cancelled = true;
      stopAnimation();
    };
  }, [open, plan, phase, rollToken, ensureSoundEngine, stopAnimation]);

  const resetToIdle = useCallback(() => {
    stopAnimation();
    setPlan(null);
    setPhase("idle");
  }, [stopAnimation]);

  const handleSkipAnimation = () => {
    if (!plan || phase !== "spinning") return;
    stopAnimation();
    const viewportWidth =
      viewportRef.current?.getBoundingClientRect().width || viewportWidthRef.current;
    viewportWidthRef.current = viewportWidth;
    const targetX = computeTargetX(viewportWidth, plan);
    if (trackRef.current) {
      trackRef.current.style.transform = `translate3d(${targetX}px, 0, 0)`;
    }
    setPhase("revealed");
    if (!mutedRef.current) {
      ensureSoundEngine().playReveal();
    }
  };

  const handleStartRoll = () => {
    if (candidates.length === 0 || isFallbackLoading) return;
    ensureSoundEngine().unlock();
    startRoll(candidates, null);
  };

  const handleReroll = () => {
    if (candidates.length === 0 || isFallbackLoading) return;
    ensureSoundEngine().unlock();
    startRoll(candidates, plan?.winner.id ?? null);
  };

  const stopSpinIfRunning = useCallback(() => {
    if (phaseRef.current === "spinning") {
      resetToIdle();
    }
  }, [resetToIdle]);

  const handleDomainChange = (nextDomain: CaseDomainFilter) => {
    if (nextDomain === domain) return;
    stopSpinIfRunning();
    setDomain(nextDomain);
  };

  const handleOnlyActiveVideoChange = (checked: boolean) => {
    stopSpinIfRunning();
    setHideNoActiveVideo(checked);
  };

  const handleExcludeCommentaryChange = (checked: boolean) => {
    stopSpinIfRunning();
    setHideCommentary(checked);
  };

  const handleToggleMuted = () => {
    setMuted((prev) => {
      const next = !prev;
      if (!next) {
        ensureSoundEngine().unlock();
      }
      return next;
    });
  };

  const handleOpenWinnerDetail = () => {
    if (!plan) return;
    const winner = plan.winner;
    stopAnimation();
    onOpenChange(false);
    onSelectWork(winner);
  };

  const winner = plan?.winner ?? null;
  const winnerIsGame = winner ? isGameCategory(winner.category) : false;
  const winnerDomain = winnerIsGame ? "game" : "watch";
  const winnerProgress = winner ? formatWinnerProgress(winner) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="3xl"
        className="max-w-3xl"
        aria-describedby="random-work-case-desc"
      >
        <DialogHeader>
          <div className="flex items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              className="inline-flex size-6 items-center justify-center rounded-control bg-accent-soft text-accent-soft-text shrink-0"
            >
              <Dices className="size-3.5" strokeWidth={2} />
            </span>
            <DialogTitle>随机挑一部</DialogTitle>
            {!isFallbackLoading && !activeFallbackError ? (
              <span className="text-xs font-normal text-ink-muted tabular-nums">
                {candidates.length} 部候选
              </span>
            ) : null}
          </div>
          <DialogDescription id="random-work-case-desc">
            不知道看哪部？先按范围与条件筛选，再点击开始抽奖，随缘挑一部开看或开玩。
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {/* 顶部紧凑控制栏：范围分段 + 仅看有可用录播 + 屏蔽解说 + 音效开关 */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <CatalogSegmentedGroup ariaLabel="随机抽选范围" className="shrink-0">
              {DOMAIN_OPTIONS.map((item) => (
                <CatalogSegmentedItem
                  key={item.key}
                  active={domain === item.key}
                  onClick={() => handleDomainChange(item.key)}
                >
                  {item.label}
                </CatalogSegmentedItem>
              ))}
            </CatalogSegmentedGroup>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <CatalogFilterToggle
                id="random-case-only-active-video"
                pressed={onlyActiveVideo}
                onPressedChange={handleOnlyActiveVideoChange}
                strikethroughWhenPressed
                icon={
                  onlyActiveVideo ? (
                    <VideoOff
                      className="size-3.5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : (
                    <Video
                      className="size-3.5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  )
                }
                label="无录播"
                ariaLabel={
                  onlyActiveVideo
                    ? "已屏蔽无可用录播，点击恢复包含无录播"
                    : "当前包含无可用录播，点击屏蔽无录播"
                }
                title={
                  onlyActiveVideo
                    ? "已屏蔽无可用录播，点击取消屏蔽"
                    : "当前包含无可用录播，点击屏蔽无录播"
                }
              />

              {domain !== "game" ? (
                <CatalogFilterToggle
                  id="random-case-exclude-commentary"
                  pressed={excludeCommentary}
                  onPressedChange={handleExcludeCommentaryChange}
                  strikethroughWhenPressed
                  icon={
                    excludeCommentary ? (
                      <MicOff
                        className="size-3.5 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <Mic
                        className="size-3.5 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )
                  }
                  label="解说"
                  ariaLabel={
                    excludeCommentary
                      ? "已屏蔽解说，点击恢复包含解说"
                      : "当前包含解说，点击屏蔽解说"
                  }
                  title={
                    excludeCommentary
                      ? "已屏蔽解说作品，点击取消屏蔽"
                      : "当前包含解说作品，点击屏蔽解说"
                  }
                />
              ) : null}

              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={muted ? "开启开箱音效" : "静音开箱音效"}
                aria-pressed={muted}
                title={muted ? "已静音，点击开启音效" : "音效已开启，点击静音"}
                onClick={handleToggleMuted}
                className="size-8 shrink-0 text-ink-secondary hover:text-ink"
              >
                {muted ? (
                  <VolumeX
                    className="size-3.5 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <Volume2
                    className="size-3.5 text-accent"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
              </Button>
            </div>
          </div>

          {/* CS 开箱风格横向滚轴视窗 */}
          <div
            ref={viewportRef}
            data-slot="random-case-viewport"
            className="relative h-[168px] sm:h-[176px] w-full overflow-hidden rounded-card border border-line bg-surface-muted/70 shadow-card select-none"
          >
            {isFallbackLoading ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-xs text-ink-secondary">
                <Loader2
                  className="size-5 animate-spin text-accent motion-reduce:animate-none"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>正在装填档案作品池…</span>
              </div>
            ) : activeFallbackError ? (
              <StateView
                variant="error"
                message={activeFallbackError}
                onRetry={() => setFallbackReloadTick((n) => n + 1)}
                className="h-full py-4"
              />
            ) : !plan && candidates.length === 0 ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center">
                <p className="text-xs sm:text-[13px] font-medium text-ink-secondary">
                  当前筛选条件下暂无可抽选作品
                </p>
                <p className="text-xs text-ink-muted">
                  试试切换范围，或取消「无录播」「解说」屏蔽筛选以扩大候选池。
                </p>
                {domain !== "all" || onlyActiveVideo || excludeCommentary ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      resetToIdle();
                      setDomain("all");
                      setHideNoActiveVideo(false);
                      setHideCommentary(false);
                    }}
                    className="mt-1 h-7 px-2.5 text-xs"
                  >
                    放宽全部筛选
                  </Button>
                ) : null}
              </div>
            ) : !plan ? (
              <>
                {/* 待抽态静态候选预览轨道 */}
                <div
                  className="h-full w-full flex items-center justify-center overflow-hidden"
                  style={{
                    maskImage:
                      "linear-gradient(to right, transparent 0%, black 11%, black 89%, transparent 100%)",
                    WebkitMaskImage:
                      "linear-gradient(to right, transparent 0%, black 11%, black 89%, transparent 100%)",
                  }}
                >
                  <div
                    data-slot="random-case-preview-track"
                    className="flex items-stretch opacity-85"
                    style={{ gap: `${CARD_GAP}px` }}
                  >
                    {idlePreviewWorks.map((item) => (
                      <div
                        key={`preview-${item.slotIndex}-${item.work.id}`}
                        style={{ width: `${CARD_W}px` }}
                        className="shrink-0 flex flex-col overflow-hidden rounded-control border border-line/90 bg-surface/90"
                      >
                        <CoverMedia
                          coverUrl={item.work.coverUrl}
                          posterUrl={item.work.posterUrl}
                          title={item.work.title}
                          fallbackLabel={CATEGORY_LABEL[item.work.category]}
                          sizePreset="thumb"
                          sizes="156px"
                          framed={false}
                        />
                        <div className="px-2 py-1.5 min-w-0">
                          <p
                            title={item.work.title}
                            className="text-[11px] leading-snug truncate font-medium text-ink"
                          >
                            {item.work.title}
                          </p>
                        </div>
                        <span
                          aria-hidden="true"
                          className={cn(
                            "h-[3px] w-full shrink-0",
                            getStatusAccentBarClass(item.work.status),
                          )}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* 中轴准星指针（待抽态同样显示，建立明确开箱预期） */}
                <div
                  aria-hidden="true"
                  data-slot="random-case-pointer"
                  className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center opacity-75"
                >
                  <svg
                    viewBox="0 0 12 8"
                    className="w-3 h-2 text-accent shrink-0"
                    fill="currentColor"
                  >
                    <path d="M6 8L0 0H12L6 8Z" />
                  </svg>
                  <span className="w-[2px] flex-1 bg-accent shadow-card" />
                  <svg
                    viewBox="0 0 12 8"
                    className="w-3 h-2 text-accent shrink-0"
                    fill="currentColor"
                  >
                    <path d="M6 0L12 8H0L6 0Z" />
                  </svg>
                </div>
              </>
            ) : (
              <>
                {/* 左右边缘渐隐羽化遮罩 */}
                <div
                  className="h-full w-full flex items-center"
                  style={{
                    maskImage:
                      "linear-gradient(to right, transparent 0%, black 11%, black 89%, transparent 100%)",
                    WebkitMaskImage:
                      "linear-gradient(to right, transparent 0%, black 11%, black 89%, transparent 100%)",
                  }}
                >
                  {/* 46 格封面轨道（纯 transform 60fps 驱动） */}
                  <div
                    ref={trackRef}
                    data-slot="random-case-track"
                    className="flex items-stretch will-change-transform"
                    style={{ gap: `${CARD_GAP}px` }}
                  >
                    {plan.items.map((item) => {
                      const isRevealedWinner =
                        phase === "revealed" && item.isWinner;

                      return (
                        <div
                          key={`${rollToken}-${item.slotIndex}`}
                          data-slot="random-case-item"
                          data-winner={item.isWinner ? "true" : undefined}
                          style={{ width: `${CARD_W}px` }}
                          className={cn(
                            "shrink-0 flex flex-col overflow-hidden rounded-control border bg-surface/90 transition-[border-color,box-shadow,background-color,transform] duration-200 motion-reduce:transition-none",
                            isRevealedWinner
                              ? "border-accent ring-2 ring-accent/70 bg-surface shadow-popover scale-[1.03] z-10"
                              : "border-line/90",
                          )}
                        >
                          <CoverMedia
                            coverUrl={item.work.coverUrl}
                            posterUrl={item.work.posterUrl}
                            title={item.work.title}
                            fallbackLabel={CATEGORY_LABEL[item.work.category]}
                            sizePreset="thumb"
                            sizes="156px"
                            framed={false}
                            priority
                          />
                          <div className="px-2 py-1.5 min-w-0">
                            <p
                              title={item.work.title}
                              className={cn(
                                "text-[11px] leading-snug truncate",
                                isRevealedWinner
                                  ? "font-semibold text-accent"
                                  : "font-medium text-ink",
                              )}
                            >
                              {item.work.title}
                            </p>
                          </div>
                          <span
                            aria-hidden="true"
                            className={cn(
                              "h-[3px] w-full shrink-0",
                              getStatusAccentBarClass(item.work.status),
                            )}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 中轴准星指针（上下三角游标 + 2px 强调竖线） */}
                <div
                  aria-hidden="true"
                  data-slot="random-case-pointer"
                  className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center"
                >
                  <svg
                    viewBox="0 0 12 8"
                    className="w-3 h-2 text-accent shrink-0"
                    fill="currentColor"
                  >
                    <path d="M6 8L0 0H12L6 8Z" />
                  </svg>
                  <span className="w-[2px] flex-1 bg-accent shadow-card" />
                  <svg
                    viewBox="0 0 12 8"
                    className="w-3 h-2 text-accent shrink-0"
                    fill="currentColor"
                  >
                    <path d="M6 0L12 8H0L6 0Z" />
                  </svg>
                </div>
              </>
            )}
          </div>

          {/* 底部状态与揭晓操作区（固定最小高度防止跳动） */}
          <div className="min-h-[84px] rounded-card border border-line bg-surface-elevated/45 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {phase === "spinning" ? (
              <>
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-8 items-center justify-center rounded-control bg-accent-soft/80 text-accent-soft-text shrink-0"
                  >
                    <Dices className="size-4" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">
                      档案滚轴抽选中…
                    </p>
                    <p className="text-xs text-ink-muted">
                      即将揭晓本次随缘挑中的作品
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSkipAnimation}
                  className="self-end sm:self-auto shrink-0 gap-1.5"
                >
                  <FastForward
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>跳过动画</span>
                </Button>
              </>
            ) : phase === "revealed" && winner ? (
              <>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <Badge variant="default" className="gap-1">
                      {winnerIsGame ? (
                        <Gamepad2
                          className="size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <Film
                          className="size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                      <span>{CATEGORY_LABEL[winner.category]}</span>
                    </Badge>
                    {winner.isCommentary ? (
                      <Badge variant="default">解说</Badge>
                    ) : null}
                    <Badge variant={getStatusBadgeVariant(winner.status)}>
                      {getWorkStatusLabel(winner.status, winnerDomain)}
                    </Badge>
                    {winnerProgress ? (
                      <span className="text-xs text-ink-secondary tabular-nums truncate">
                        {winnerProgress}
                      </span>
                    ) : null}
                  </div>
                  <h3 className="text-[15px] sm:text-base font-semibold tracking-tight text-ink truncate">
                    {winner.title}
                  </h3>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={handleOpenWinnerDetail}
                    className="gap-1.5"
                  >
                    <span>查看详情</span>
                    <ArrowRight
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={candidates.length === 0 || isFallbackLoading}
                    title={
                      candidates.length === 0
                        ? "当前筛选条件下暂无可抽选作品"
                        : undefined
                    }
                    onClick={handleReroll}
                    className="gap-1.5"
                  >
                    <RotateCw
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>再抽一次</span>
                  </Button>
                </div>
              </>
            ) : (
              <div className="flex w-full flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-8 items-center justify-center rounded-control bg-accent-soft/80 text-accent-soft-text shrink-0"
                  >
                    <Dices className="size-4" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">
                      {isFallbackLoading
                        ? "正在读取作品档案…"
                        : candidates.length > 0
                          ? `候选池已就绪（共 ${candidates.length} 部）`
                          : "当前筛选条件下暂无可抽选作品"}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {isFallbackLoading
                        ? "请稍候，加载完成后即可点击开始抽奖"
                        : candidates.length > 0
                          ? "可先在上方调整范围或筛选条件，再点击开始抽奖"
                          : "请调整上方范围或放宽筛选条件"}
                    </p>
                  </div>
                </div>
                {candidates.length > 0 && !isFallbackLoading ? (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={handleStartRoll}
                    className="self-end sm:self-auto gap-1.5 shrink-0"
                  >
                    <Dices
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>开始抽奖</span>
                  </Button>
                ) : null}
              </div>
            )}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
