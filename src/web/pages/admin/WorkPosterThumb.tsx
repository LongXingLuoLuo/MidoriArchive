import { useState } from "react";

interface WorkPosterThumbProps {
  url: string | null;
  title: string;
  categoryLabel: string;
  size?: "xs" | "sm" | "md";
}

const SIZE_CLASSES: Record<NonNullable<WorkPosterThumbProps["size"]>, string> =
  {
    xs: "w-10",
    sm: "w-14",
    md: "w-20 sm:w-24",
  };

export function WorkPosterThumb({
  url,
  title,
  categoryLabel,
  size = "md",
}: WorkPosterThumbProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const trimmed = url?.trim() ?? "";
  const canShowImage = Boolean(trimmed) && failedUrl !== trimmed;
  const widthClass = SIZE_CLASSES[size];

  if (canShowImage) {
    return (
      <div
        className={`${widthClass} aspect-[2/3] shrink-0 overflow-hidden rounded-control border border-line bg-surface-muted`}
      >
        <img
          src={trimmed}
          alt={`${title || "作品"}封面`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailedUrl(trimmed)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`${widthClass} aspect-[2/3] shrink-0 rounded-control border border-line bg-surface-muted flex flex-col items-center justify-center gap-1 px-1 text-center text-ink-muted`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={size === "xs" ? "h-3.5 w-3.5 opacity-70" : "h-5 w-5 opacity-70"}
      >
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path d="M8 7h8" />
        <path d="M8 11h5" />
      </svg>
      {size !== "xs" && (
        <span className="text-[10px] leading-tight line-clamp-2">
          {trimmed ? "加载失败" : categoryLabel}
        </span>
      )}
    </div>
  );
}
