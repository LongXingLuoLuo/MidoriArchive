import { useState } from "react";

interface UploaderAvatarProps {
  url?: string | null;
  name: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASS: Record<NonNullable<UploaderAvatarProps["size"]>, string> = {
  xs: "h-5 w-5 text-[10px]",
  sm: "h-8 w-8 text-xs",
  md: "h-11 w-11 text-sm",
  lg: "h-14 w-14 text-base",
};

export function UploaderAvatar({
  url,
  name,
  size = "md",
  className = "",
}: UploaderAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const trimmedUrl = url?.trim() ?? "";
  const canShowImage = Boolean(trimmedUrl) && failedUrl !== trimmedUrl;
  const initial = name.trim().slice(0, 1) || "?";

  if (canShowImage) {
    return (
      <span
        className={[
          "inline-flex shrink-0 overflow-hidden rounded-pill border border-line bg-surface-muted",
          SIZE_CLASS[size],
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <img
          src={trimmedUrl}
          alt={`${name} 头像`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailedUrl(trimmedUrl)}
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      aria-label={`${name} 头像`}
      className={[
        "inline-flex shrink-0 items-center justify-center rounded-pill border border-line-accent bg-accent-soft text-accent font-semibold select-none",
        SIZE_CLASS[size],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {initial}
    </span>
  );
}
