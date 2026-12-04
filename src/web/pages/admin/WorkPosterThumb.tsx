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
  sm: "w-12 shrink-0",
  md: "w-20 sm:w-24 shrink-0",
  fluid: "w-full",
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
  const resolvedCoverUrl = coverUrl ?? url ?? null;
  const resolvedPosterUrl = posterUrl ?? null;
  const sizePreset = size === "sm" ? "thumb" : "card";
  const fallbackLabel = size === "sm" ? undefined : categoryLabel;

  if (orientation === "portrait") {
    return (
      <CoverMedia
        orientation="portrait"
        sizePreset={sizePreset}
        sizes={size === "sm" ? "48px" : size === "md" ? "96px" : "240px"}
        coverUrl={resolvedCoverUrl}
        posterUrl={resolvedPosterUrl}
        alt={`${title || "作品"}竖版海报`}
        title={title}
        fallbackLabel={fallbackLabel}
        framed={framed}
        className={cn(PORTRAIT_SIZE_CLASSES[size], className)}
      />
    );
  }

  return (
    <CoverMedia
      sizePreset={sizePreset}
      coverUrl={resolvedCoverUrl}
      posterUrl={resolvedPosterUrl}
      title={title}
      fallbackLabel={fallbackLabel}
      framed={framed}
      className={cn(LANDSCAPE_SIZE_CLASSES[size], className)}
    />
  );
}
