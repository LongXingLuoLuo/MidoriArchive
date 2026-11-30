import { useState, type SyntheticEvent } from "react";

interface WorkPosterThumbProps {
  coverUrl?: string | null;
  posterUrl?: string | null;
  /** 向后兼容旧单图属性（等价于 coverUrl） */
  url?: string | null;
  title: string;
  categoryLabel: string;
  orientation?: "landscape" | "portrait";
  size?: "sm" | "md" | "fluid";
  framed?: boolean;
  className?: string;
}

const LANDSCAPE_SIZE_CLASSES: Record<
  NonNullable<WorkPosterThumbProps["size"]>,
  string
> = {
  sm: "w-20 aspect-video shrink-0",
  md: "w-32 sm:w-36 aspect-video shrink-0",
  fluid: "w-full aspect-video",
};

const PORTRAIT_SIZE_CLASSES: Record<
  NonNullable<WorkPosterThumbProps["size"]>,
  string
> = {
  sm: "w-12 aspect-[2/3] shrink-0",
  md: "w-20 sm:w-24 aspect-[2/3] shrink-0",
  fluid: "w-full aspect-[2/3]",
};

export function WorkPosterThumb({
  coverUrl,
  posterUrl,
  url,
  title,
  categoryLabel,
  orientation = "landscape",
  size = "md",
  framed = true,
  className = "",
}: WorkPosterThumbProps) {
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const [ratioState, setRatioState] = useState<{
    url: string;
    ratio: number;
  } | null>(null);

  const normalizedCover = (coverUrl ?? url ?? "").trim();
  const normalizedPoster = (posterUrl ?? "").trim();

  const candidateOrder =
    orientation === "portrait"
      ? [normalizedPoster, normalizedCover]
      : [normalizedCover, normalizedPoster];

  const uniqueCandidates: string[] = [];
  for (const candidate of candidateOrder) {
    if (candidate && !uniqueCandidates.includes(candidate)) {
      uniqueCandidates.push(candidate);
    }
  }

  const activeUrl =
    uniqueCandidates.find((candidate) => !failedUrls.includes(candidate)) ?? "";
  const hadAnyInput = uniqueCandidates.length > 0;

  const sizeClass =
    orientation === "portrait"
      ? PORTRAIT_SIZE_CLASSES[size]
      : LANDSCAPE_SIZE_CLASSES[size];

  const containerClasses = [
    "relative overflow-hidden bg-surface-muted",
    sizeClass,
    framed ? "rounded-control border border-line" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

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

  if (activeUrl) {
    const measuredRatio =
      ratioState && ratioState.url === activeUrl ? ratioState.ratio : null;

    // 横版容器下：若回退到了竖图，或实测宽高比 < 1.15，则用同图虚化铺底 + 居中完整展示
    const isFallbackPosterInLandscape =
      orientation === "landscape" &&
      activeUrl === normalizedPoster &&
      activeUrl !== normalizedCover;

    const useBlurredContain =
      orientation === "landscape" &&
      (isFallbackPosterInLandscape ||
        (measuredRatio !== null && measuredRatio < 1.15));

    return (
      <div className={containerClasses}>
        {useBlurredContain && (
          <>
            <img
              aria-hidden="true"
              src={activeUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover blur-md scale-110 opacity-45 pointer-events-none select-none"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 ui-poster-veil pointer-events-none"
            />
          </>
        )}
        <img
          src={activeUrl}
          alt={`${title || "作品"}${orientation === "portrait" ? "竖版海报" : "封面"}`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onLoad={handleLoad}
          onError={handleError}
          className={
            useBlurredContain
              ? "relative z-10 h-full w-full object-contain p-1"
              : "h-full w-full object-cover"
          }
        />
      </div>
    );
  }

  return (
    <div
      className={`${containerClasses} flex flex-col items-center justify-center gap-1 px-2 text-center text-ink-muted`}
    >
      {orientation === "portrait" ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={size === "sm" ? "h-4 w-4 opacity-70" : "h-5 w-5 opacity-65"}
        >
          <rect x="5" y="3" width="14" height="18" rx="2" />
          <path d="M8.5 8h7" />
          <path d="M8.5 12h4.5" />
        </svg>
      ) : (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={size === "sm" ? "h-4 w-4 opacity-70" : "h-6 w-6 opacity-65"}
        >
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M7 15l3-3 2.5 2.5L16 11l3 4" />
          <circle cx="8.5" cy="9.5" r="1" />
        </svg>
      )}
      {size !== "sm" && (
        <span className="text-[11px] leading-tight line-clamp-1">
          {hadAnyInput ? "图片加载失败" : categoryLabel}
        </span>
      )}
    </div>
  );
}
