import { useState } from "react";
import { buildBilibiliImageSourceSet } from "@/shared/bilibiliImage";
import { resolveArtworkDisplayUrl } from "@/shared/mediaProxy";
import { Film, ImageOff } from "lucide-react";
import { CoverMedia } from "@/web/components/CoverMedia";
import { cn } from "@/web/lib/utils";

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
  sm: "w-20 shrink-0",
  md: "w-32 sm:w-36 shrink-0",
  fluid: "w-full",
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
  const [fallbackUrls, setFallbackUrls] = useState<string[]>([]);

  if (orientation === "landscape") {
    return (
      <CoverMedia
        sizePreset={size === "sm" ? "thumb" : "card"}
        coverUrl={coverUrl ?? url ?? null}
        posterUrl={posterUrl ?? null}
        title={title}
        fallbackLabel={size === "sm" ? undefined : categoryLabel}
        framed={framed}
        className={cn(LANDSCAPE_SIZE_CLASSES[size], className)}
      />
    );
  }

  const normalizedPoster = (posterUrl ?? "").trim();
  const normalizedCover = (coverUrl ?? url ?? "").trim();
  const candidates: string[] = [];
  if (normalizedPoster) candidates.push(normalizedPoster);
  if (normalizedCover && normalizedCover !== normalizedPoster) {
    candidates.push(normalizedCover);
  }

  const activeUrl =
    candidates.find((candidate) => !failedUrls.includes(candidate)) ?? "";
  const hasFailedAll = candidates.length > 0 && !activeUrl;
  const sourceSet = buildBilibiliImageSourceSet(activeUrl, {
    widths: [160, 320, 480], fallbackWidth: 320,
    sizes: size === "sm" ? "48px" : size === "md" ? "96px" : "240px",
  });
  const optimized = sourceSet !== null && !fallbackUrls.includes(activeUrl);

  return (
    <div
      className={cn(
        "relative overflow-hidden bg-surface-muted select-none",
        PORTRAIT_SIZE_CLASSES[size],
        framed && "rounded-control border border-line",
        className,
      )}
    >
      {activeUrl ? (
        optimized ? <picture key={`optimized:${activeUrl}`} className="block h-full w-full">
          <source type="image/avif" srcSet={sourceSet.avifSrcSet} sizes={sourceSet.sizes} />
          <source type="image/webp" srcSet={sourceSet.webpSrcSet} sizes={sourceSet.sizes} />
          <img src={sourceSet.fallbackSrc} srcSet={sourceSet.fallbackSrcSet} sizes={sourceSet.sizes}
            alt={`${title || "作品"}竖版海报`} referrerPolicy="no-referrer" loading="lazy" decoding="async"
            onError={() => setFallbackUrls((prev) => [...prev, activeUrl])}
            className="h-full w-full object-cover object-center" />
        </picture> : <img
          key={`raw:${activeUrl}`}
          src={sourceSet?.originalSrc ?? resolveArtworkDisplayUrl(activeUrl) ?? ""}
          alt={`${title || "作品"}竖版海报`}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() =>
            setFailedUrls((prev) =>
              prev.includes(activeUrl) ? prev : [...prev, activeUrl],
            )
          }
          className="h-full w-full object-cover object-center"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-1.5 text-center text-ink-muted">
          {hasFailedAll ? (
            <ImageOff
              className="size-4 opacity-70"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          ) : (
            <Film
              className="size-4 opacity-70"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          )}
          {size !== "sm" && (
            <span className="max-w-full truncate text-[11px] leading-tight">
              {hasFailedAll ? "加载失败" : categoryLabel}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
