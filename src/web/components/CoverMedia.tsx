import { useCallback, useState, type ReactNode, type SyntheticEvent } from "react";
import { Film, ImageOff } from "lucide-react";
import { cn } from "../lib/utils";
import { buildBilibiliImageSourceSet, buildBilibiliImageUrl, COVER_IMAGE_PRESETS, type CoverMediaSizePreset } from "@/shared/bilibiliImage";
import { resolveArtworkDisplayUrl } from "@/shared/mediaProxy";
import { TitleCoverArtwork } from "./TitleCoverArtwork";
import { useInViewLoad } from "@/web/hooks/useInViewLoad";

export interface CoverMediaProps {
  /** 首选 16:9 横版封面地址 */
  coverUrl?: string | null;
  /** 兜底 2:3 竖版海报地址（横图缺失或加载失败时以虚化铺底 + 居中完整展示） */
  posterUrl?: string | null;
  orientation?: "landscape" | "portrait";
  /** 封面语义替代文本（未传时回退至 title） */
  alt?: string;
  /** 作品或视频标题，用于兜底 alt */
  title?: string;
  /** 双图缺失时的简短回退标签（如分类名），可选 */
  fallbackLabel?: string;
  /** 可选右下角状态/进度或切片时长角标 */
  badge?: ReactNode;
  /** 可选左下角悬停显露徽标（静息隐藏，hover/focus 时柔和显现） */
  bottomLeftHoverBadge?: ReactNode;
  /** 可选底部无框渐变元信息条 */
  bottomBar?: ReactNode;
  /** 可选左上角范围/进度角标 */
  topLeftBadge?: ReactNode;
  /** 可选右上角异常告警角标 */
  topRightBadge?: ReactNode;
  /** 是否渲染底部微渐变护底遮罩 */
  hoverScrim?: boolean;
  /** 可选封面底沿 2px 极细进度条百分比（0 < p <= 100 时显示） */
  progressPercent?: number | null;
  /** 底沿进度条是否仅在支持 hover 的设备上悬停/聚焦时显现 */
  progressRevealOnHover?: boolean;
  /** 底沿进度条填充色调 */
  progressTone?: "ok" | "muted";
  /** 是否开启圆角与 1px 边框（默认 true） */
  framed?: boolean;
  /** 首屏高优先级加载（默认 false，使用 lazy） */
  priority?: boolean;
  /** 父级 group-hover 时主图极克制微推放大（默认 false） */
  hoverZoom?: boolean;
  /** 容器自定义类名 */
  className?: string;
  /** 图片元素自定义类名 */
  imgClassName?: string;
  sizePreset?: CoverMediaSizePreset;
  sizes?: string;
}

export function CoverMedia({
  coverUrl,
  posterUrl,
  orientation = "landscape",
  alt,
  title,
  fallbackLabel,
  badge,
  bottomLeftHoverBadge,
  bottomBar,
  topLeftBadge,
  topRightBadge,
  hoverScrim = false,
  progressPercent,
  progressRevealOnHover = false,
  progressTone = "ok",
  framed = true,
  priority = false,
  hoverZoom = false,
  className,
  imgClassName,
  sizePreset = "card",
  sizes,
}: CoverMediaProps) {
  const { ref: containerRef, shouldLoad } = useInViewLoad({ eager: priority });
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const [fallbackOriginalUrls, setFallbackOriginalUrls] = useState<string[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [bgLoadedKey, setBgLoadedKey] = useState<string | null>(null);
  const [ratioState, setRatioState] = useState<{
    url: string;
    ratio: number;
  } | null>(null);

  const normalizedCover = (coverUrl ?? "").trim();
  const normalizedPoster = (posterUrl ?? "").trim();

  const candidates: string[] = [];
  const first = orientation === "portrait" ? normalizedPoster : normalizedCover;
  const second = orientation === "portrait" ? normalizedCover : normalizedPoster;
  if (first) candidates.push(first);
  if (second && second !== first) {
    candidates.push(second);
  }

  const activeUrl =
    candidates.find((candidate) => !failedUrls.includes(candidate)) ?? "";
  const hasFailedAll = candidates.length > 0 && !activeUrl;
  const preset = COVER_IMAGE_PRESETS[sizePreset];
  const sourceSet = buildBilibiliImageSourceSet(activeUrl, { ...preset, sizes: sizes ?? preset.sizes });
  const optimized = sourceSet !== null && !fallbackOriginalUrls.includes(activeUrl);
  const imageKey = activeUrl
    ? `${optimized ? "optimized" : "raw"}:${activeUrl}`
    : "";
  const isLoaded = Boolean(imageKey) && loadedKey === imageKey;
  const isBgLoaded = Boolean(imageKey) && bgLoadedKey === imageKey;

  const isUsingPosterFallback =
    Boolean(activeUrl) &&
    activeUrl === normalizedPoster &&
    activeUrl !== normalizedCover;

  const measuredRatio =
    ratioState && ratioState.url === activeUrl ? ratioState.ratio : null;

  // 横图缺失回退到竖图，或实测宽高比明显偏离 16:9（竖图/方图/4:3 或超宽条幅）时，采用同源虚化铺底 + 居中完整展示
  const useBlurredContain =
    orientation === "landscape" &&
    (isUsingPosterFallback ||
      (measuredRatio !== null && (measuredRatio < 1.45 || measuredRatio > 2.35)));

  const resolvedAlt = alt ?? (title ? `${title}封面` : "视频封面");
  const trimmedTitle = (title ?? "").trim();
  const clampedProgress =
    typeof progressPercent === "number" &&
    Number.isFinite(progressPercent) &&
    progressPercent > 0
      ? Math.min(100, Math.max(0, progressPercent))
      : null;

  const updateMeasuredRatio = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img || !activeUrl || !img.naturalWidth || !img.naturalHeight) return;
      const ratio = img.naturalWidth / img.naturalHeight;
      setRatioState((prev) =>
        prev && prev.url === activeUrl && Math.abs(prev.ratio - ratio) < 0.001
          ? prev
          : { url: activeUrl, ratio },
      );
    },
    [activeUrl],
  );

  const handleImgRef = useCallback(
    (img: HTMLImageElement | null) => {
      if (img && img.complete && img.naturalWidth > 0) {
        if (imageKey) {
          setLoadedKey((prev) => (prev === imageKey ? prev : imageKey));
        }
        if (img.naturalHeight > 0) {
          updateMeasuredRatio(img);
        }
      }
    },
    [imageKey, updateMeasuredRatio],
  );

  const handleLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    if (imageKey) {
      setLoadedKey((prev) => (prev === imageKey ? prev : imageKey));
    }
    updateMeasuredRatio(event.currentTarget);
  };

  const handleBgImgRef = useCallback(
    (img: HTMLImageElement | null) => {
      if (img && img.complete && img.naturalWidth > 0 && imageKey) {
        setBgLoadedKey((prev) => (prev === imageKey ? prev : imageKey));
      }
    },
    [imageKey],
  );

  const handleBgLoad = () => {
    if (imageKey) {
      setBgLoadedKey((prev) => (prev === imageKey ? prev : imageKey));
    }
  };

  const mainImgClassName = cn(
    "pointer-events-none",
    useBlurredContain
      ? "relative z-10 h-full w-full object-contain drop-shadow-md"
      : "h-full w-full object-cover object-center",
    hoverZoom
      ? "transition-[opacity,transform] duration-200 ease-out [@media(hover:hover)]:group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:[@media(hover:hover)]:group-hover:scale-100"
      : "transition-opacity duration-150 ease-out motion-reduce:transition-none",
    isLoaded && "opacity-100",
    imgClassName,
    !isLoaded && "opacity-0",
  );

  const handleError = () => {
    if (!activeUrl) return;
    if (optimized) {
      setFallbackOriginalUrls((prev) => prev.includes(activeUrl) ? prev : [...prev, activeUrl]);
      return;
    }
    setFailedUrls((prev) =>
      prev.includes(activeUrl) ? prev : [...prev, activeUrl],
    );
  };

  return (
    <div
      data-slot="cover-media"
      ref={containerRef}
      className={cn(
        "@container pointer-events-none relative w-full overflow-hidden bg-surface-muted ring-1 ring-inset ring-ink/[0.06] select-none",
        orientation === "portrait" ? "aspect-[2/3]" : "aspect-video",
        framed && "rounded-control border border-line",
        className,
      )}
    >
      {activeUrl ? shouldLoad && (
        <>
          {useBlurredContain && (
            <img
              key={`bg:${imageKey}`}
              ref={handleBgImgRef}
              aria-hidden="true"
              src={optimized ? buildBilibiliImageUrl(activeUrl, { width: 160, format: "webp" }) : sourceSet?.originalSrc ?? resolveArtworkDisplayUrl(activeUrl) ?? ""}
              alt=""
              referrerPolicy="no-referrer"
              loading={priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : "low"}
              decoding="async"
              onLoad={handleBgLoad}
              className={cn(
                "pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover object-center blur-xl saturate-125 brightness-90 transition-opacity ease-out motion-reduce:transition-none",
                hoverZoom ? "duration-200" : "duration-150",
                isLoaded && isBgLoaded ? "opacity-85" : "opacity-0",
              )}
            />
          )}
          {optimized ? <picture key={imageKey} className="block h-full w-full">
            <source type="image/avif" srcSet={sourceSet.avifSrcSet} sizes={sourceSet.sizes} />
            <source type="image/webp" srcSet={sourceSet.webpSrcSet} sizes={sourceSet.sizes} />
            <img
            ref={handleImgRef}
            src={sourceSet.fallbackSrc}
            srcSet={sourceSet.fallbackSrcSet}
            sizes={sourceSet.sizes}
            alt={resolvedAlt}
            referrerPolicy="no-referrer"
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "low"}
            decoding="async"
            onLoad={handleLoad}
            onError={handleError}
            className={mainImgClassName}
            />
          </picture> : <img
            key={imageKey}
            ref={handleImgRef}
            src={sourceSet?.originalSrc ?? resolveArtworkDisplayUrl(activeUrl) ?? ""}
            alt={resolvedAlt}
            referrerPolicy="no-referrer"
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "low"}
            decoding="async"
            onLoad={handleLoad}
            onError={handleError}
            className={mainImgClassName}
          />}
        </>
      ) : trimmedTitle ? (
        <TitleCoverArtwork
          title={trimmedTitle}
          orientation={orientation}
          eyebrow={fallbackLabel}
          imageFailed={hasFailedAll}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-3 text-center text-ink-muted">
          {hasFailedAll ? (
            <ImageOff
              className="size-5 opacity-70"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          ) : (
            <Film
              className="size-5 opacity-70"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          )}
          {fallbackLabel ? (
            <span className="max-w-full truncate text-xs text-ink-muted">
              {fallbackLabel}
            </span>
          ) : null}
        </div>
      )}

      {hoverScrim ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-16 ui-cover-scrim transition-opacity duration-200 opacity-30 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100"
        />
      ) : null}

      {topLeftBadge ? (
        <div
          className={cn(
            "pointer-events-none absolute top-2 left-2 z-20 flex",
            topRightBadge
              ? "max-w-[calc(100%-5.5rem)]"
              : "max-w-[calc(100%-1rem)]",
          )}
        >
          {topLeftBadge}
        </div>
      ) : null}

      {topRightBadge ? (
        <div className="pointer-events-none absolute top-2 right-2 z-20">
          {topRightBadge}
        </div>
      ) : null}

      {bottomLeftHoverBadge ? (
        <div
          className={cn(
            "pointer-events-none absolute left-2 z-20 opacity-0 [@media(hover:hover)]:translate-y-0.5 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-hover:translate-y-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-focus-within:translate-y-0 transition-[opacity,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none",
            clampedProgress !== null ? "bottom-2.5" : "bottom-2",
          )}
        >
          {bottomLeftHoverBadge}
        </div>
      ) : null}

      {badge ? (
        <div
          className={cn(
            "pointer-events-none absolute right-2 z-20",
            clampedProgress !== null ? "bottom-2.5" : "bottom-2",
          )}
        >
          {badge}
        </div>
      ) : null}

      {bottomBar ? (
        <div
          data-slot="cover-bottom-bar"
          className="ui-cover-bottom-bar pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-2 px-2.5 pb-2 pt-7"
        >
          {bottomBar}
        </div>
      ) : null}

      {clampedProgress !== null ? (
        <div
          aria-hidden="true"
          data-slot="cover-progress"
          className={cn(
            "ui-cover-progress-track pointer-events-none absolute inset-x-0 bottom-0 z-20 h-0.5",
            progressRevealOnHover &&
              "transition-opacity duration-150 opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100",
          )}
        >
          <div
            className={
              progressTone === "muted"
                ? "ui-cover-progress-fill-muted h-full"
                : "ui-cover-progress-fill h-full"
            }
            style={{ width: `${clampedProgress}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}
