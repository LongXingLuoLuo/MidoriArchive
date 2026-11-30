import { useState, type ReactNode, type SyntheticEvent } from "react";
import { Film, ImageOff } from "lucide-react";
import { cn } from "../lib/utils";

export interface CoverMediaProps {
  /** 首选 16:9 横版封面地址 */
  coverUrl?: string | null;
  /** 兜底 2:3 竖版海报地址（横图缺失或加载失败时以虚化铺底 + 居中完整展示） */
  posterUrl?: string | null;
  /** 封面语义替代文本（未传时回退至 title） */
  alt?: string;
  /** 作品或视频标题，用于兜底 alt */
  title?: string;
  /** 双图缺失时的简短回退标签（如分类名），可选 */
  fallbackLabel?: string;
  /** 可选单一极克制角标（如切片时长，遵循设计契约最多 0–1 个） */
  badge?: ReactNode;
  /** 是否开启圆角与 1px 边框（默认 true） */
  framed?: boolean;
  /** 首屏高优先级加载（默认 false，使用 lazy） */
  priority?: boolean;
  /** 容器自定义类名 */
  className?: string;
  /** 图片元素自定义类名 */
  imgClassName?: string;
}

export function CoverMedia({
  coverUrl,
  posterUrl,
  alt,
  title,
  fallbackLabel,
  badge,
  framed = true,
  priority = false,
  className,
  imgClassName,
}: CoverMediaProps) {
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const [ratioState, setRatioState] = useState<{
    url: string;
    ratio: number;
  } | null>(null);

  const normalizedCover = (coverUrl ?? "").trim();
  const normalizedPoster = (posterUrl ?? "").trim();

  const candidates: string[] = [];
  if (normalizedCover) candidates.push(normalizedCover);
  if (normalizedPoster && normalizedPoster !== normalizedCover) {
    candidates.push(normalizedPoster);
  }

  const activeUrl =
    candidates.find((candidate) => !failedUrls.includes(candidate)) ?? "";
  const hasFailedAll = candidates.length > 0 && !activeUrl;

  const isUsingPosterFallback =
    Boolean(activeUrl) &&
    activeUrl === normalizedPoster &&
    activeUrl !== normalizedCover;

  const measuredRatio =
    ratioState && ratioState.url === activeUrl ? ratioState.ratio : null;

  // 横图缺失回退到竖图，或实测为竖图/近似方图（宽高比 < 1.15）时，采用同图虚化铺底 + 居中完整展示
  const useBlurredContain =
    isUsingPosterFallback || (measuredRatio !== null && measuredRatio < 1.15);

  const resolvedAlt = alt ?? (title ? `${title}封面` : "视频封面");

  const handleLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    if (!img.naturalWidth || !img.naturalHeight) return;
    setRatioState({
      url: activeUrl,
      ratio: img.naturalWidth / img.naturalHeight,
    });
  };

  const handleError = () => {
    if (!activeUrl) return;
    setFailedUrls((prev) =>
      prev.includes(activeUrl) ? prev : [...prev, activeUrl],
    );
  };

  return (
    <div
      data-slot="cover-media"
      className={cn(
        "relative w-full aspect-video overflow-hidden bg-surface-muted select-none",
        framed && "rounded-control border border-line",
        className,
      )}
    >
      {activeUrl ? (
        <>
          {useBlurredContain && (
            <>
              <img
                aria-hidden="true"
                src={activeUrl}
                alt=""
                referrerPolicy="no-referrer"
                decoding="async"
                className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-45 blur-md"
              />
              <div
                aria-hidden="true"
                className="ui-poster-veil pointer-events-none absolute inset-0"
              />
            </>
          )}
          <img
            src={activeUrl}
            alt={resolvedAlt}
            referrerPolicy="no-referrer"
            loading={priority ? "eager" : "lazy"}
            decoding="async"
            onLoad={handleLoad}
            onError={handleError}
            className={cn(
              useBlurredContain
                ? "relative z-10 h-full w-full object-contain p-1"
                : "h-full w-full object-cover",
              imgClassName,
            )}
          />
        </>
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

      {badge ? (
        <div className="pointer-events-none absolute right-2 bottom-2 z-20">
          {badge}
        </div>
      ) : null}
    </div>
  );
}
