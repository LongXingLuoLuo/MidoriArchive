import { useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Play,
  VideoOff,
} from "lucide-react";
import type { VideoAvailability } from "@/shared/types";
import { safeBuildBilibiliVideoUrl } from "@/web/api/public";
import { Button, buttonVariants } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

export interface RecordingJumpAction {
  href: string;
  label: string;
  level: 1 | 2 | 3 | 4;
}

export interface RecordingSourceData {
  id: string;
  bvid: string;
  title: string;
  uploaderName: string;
  availability: VideoAvailability;
  pages: ReadonlyArray<unknown>;
}

export interface RecordingJumpButtonProps {
  action: RecordingJumpAction;
  uploaderName?: string;
  size?: "sm" | "default";
  variant?: "auto" | "default" | "outline";
  showPlayIcon?: boolean;
  interactive?: boolean;
  className?: string;
}

export function RecordingJumpButton({
  action,
  uploaderName,
  size = "sm",
  variant = "auto",
  showPlayIcon = true,
  interactive = true,
  className,
}: RecordingJumpButtonProps) {
  const resolvedVariant =
    variant === "auto"
      ? action.level === 4
        ? "outline"
        : "default"
      : variant;

  if (!interactive) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          buttonVariants({ variant: resolvedVariant, size }),
          "pointer-events-none tabular-nums",
          resolvedVariant === "default"
            ? "group-hover/row:border-accent-hover group-hover/row:bg-accent-hover"
            : "group-hover/row:bg-surface-elevated group-hover/row:border-line-strong group-hover/row:text-ink",
          className,
        )}
      >
        {showPlayIcon && (
          <Play className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        )}
        <span>{action.label}</span>
        <ExternalLink
          className="size-3.5 opacity-80 transition-transform duration-150 group-hover/row:translate-x-0.5 group-hover/row:-translate-y-0.5 motion-reduce:transform-none"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </span>
    );
  }

  return (
    <Button
      asChild
      size={size}
      variant={resolvedVariant}
      className={cn("group/jump tabular-nums", className)}
    >
      <a
        href={action.href}
        target="_blank"
        rel="noopener noreferrer"
        title={uploaderName ? `UP 主：${uploaderName}` : undefined}
      >
        {showPlayIcon && (
          <Play className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        )}
        <span>{action.label}</span>
        <ExternalLink
          className="size-3.5 opacity-80 transition-transform duration-150 group-hover/jump:translate-x-0.5 group-hover/jump:-translate-y-0.5 motion-reduce:transform-none"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </a>
    </Button>
  );
}

export interface RecordingMissingNoticeProps {
  reason: "broken" | "missing";
  variant?: "pill" | "banner";
  label?: string;
  className?: string;
}

export function RecordingMissingNotice({
  reason,
  variant = "pill",
  label,
  className,
}: RecordingMissingNoticeProps) {
  const resolvedLabel =
    label ??
    (variant === "banner"
      ? reason === "broken"
        ? "本场录播均已失效。"
        : "本场暂无可用 B 站录播。"
      : reason === "broken"
        ? "本场录播已失效"
        : "本场暂缺 B 站录播");

  if (variant === "banner") {
    return (
      <div
        className={cn(
          "py-4 px-3 rounded-control border border-line bg-surface-muted flex items-center gap-2 text-xs text-ink-secondary",
          className,
        )}
      >
        <VideoOff
          className="size-4 shrink-0 text-status-warn"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span>{resolvedLabel}</span>
      </div>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center gap-1.5 h-8 px-2.5 sm:min-w-[120px] rounded-control border border-status-warn-border bg-status-warn-soft text-xs font-medium text-status-warn whitespace-nowrap shrink-0",
        className,
      )}
    >
      <VideoOff
        className="size-3.5 shrink-0"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <span>{resolvedLabel}</span>
    </span>
  );
}

export interface RecordingSourceRowAction {
  href: string;
  label: string;
  style?: "button" | "link";
}

export interface RecordingSourceRowProps {
  video: RecordingSourceData;
  density?: "default" | "compact";
  action?: RecordingSourceRowAction;
  trailing?: ReactNode;
  className?: string;
}

export function RecordingSourceRow({
  video,
  density = "default",
  action,
  trailing,
  className,
}: RecordingSourceRowProps) {
  const isActive = video.availability === "active";
  const isCompact = density === "compact";

  if (!isActive) {
    return (
      <div
        className={cn(
          "flex flex-col sm:flex-row sm:items-center justify-between min-w-0 text-xs text-ink-muted",
          isCompact ? "py-1.5 gap-1.5" : "py-2.5 gap-2",
          className,
        )}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate line-through">{video.title}</p>
          <p className="truncate tabular-nums">
            UP 主：{video.uploaderName} · 已失效
          </p>
        </div>

        {trailing !== undefined ? (
          trailing ? (
            <div className="shrink-0 self-start sm:self-center">{trailing}</div>
          ) : null
        ) : (
          <a
            href={action?.href ?? safeBuildBilibiliVideoUrl(video.bvid)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-ink-muted hover:text-ink shrink-0 self-start sm:self-center transition-colors duration-150 ui-focus-ring rounded-control"
          >
            <span>{action?.label ?? "查看原稿链接"}</span>
            <ExternalLink
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        )}
      </div>
    );
  }

  const resolvedHref = action?.href ?? safeBuildBilibiliVideoUrl(video.bvid);
  const resolvedLabel = action?.label ?? "直跳 B 站";
  const resolvedStyle = action?.style ?? (isCompact ? "link" : "button");

  return (
    <div
      className={cn(
        "flex flex-col sm:flex-row sm:items-center justify-between min-w-0",
        isCompact ? "py-2 gap-2" : "py-3 gap-2.5",
        className,
      )}
    >
      <div className={cn("min-w-0 flex-1", isCompact ? "space-y-0.5" : "space-y-1")}>
        <p
          className={cn(
            "font-medium text-ink",
            isCompact
              ? "text-xs truncate"
              : "text-sm line-clamp-2 leading-snug",
          )}
        >
          {video.title}
        </p>
        <p className="text-xs text-ink-muted truncate tabular-nums">
          UP 主：{video.uploaderName}
          {video.pages.length > 1 ? ` · 共 ${video.pages.length}P` : ""}
        </p>
      </div>

      {trailing !== undefined ? (
        trailing ? (
          <div className="shrink-0 self-start sm:self-center">{trailing}</div>
        ) : null
      ) : resolvedStyle === "button" ? (
        <Button
          asChild
          variant="outline"
          size="sm"
          className="shrink-0 self-start sm:self-center tabular-nums"
        >
          <a href={resolvedHref} target="_blank" rel="noopener noreferrer">
            <span>{resolvedLabel}</span>
            <ExternalLink
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        </Button>
      ) : (
        <a
          href={resolvedHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-accent hover:underline shrink-0 self-start sm:self-center tabular-nums ui-focus-ring rounded-control"
        >
          <span>{resolvedLabel}</span>
          <ExternalLink
            className="size-3.5"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </a>
      )}
    </div>
  );
}

export interface BrokenRecordingsDisclosureProps {
  videos: ReadonlyArray<RecordingSourceData>;
  defaultOpen?: boolean;
  collapsible?: boolean;
  collapsedLabel?: string;
  expandedLabel?: string;
  density?: "default" | "compact";
  className?: string;
}

export function BrokenRecordingsDisclosure({
  videos,
  defaultOpen = false,
  collapsible = true,
  collapsedLabel,
  expandedLabel,
  density = "default",
  className,
}: BrokenRecordingsDisclosureProps) {
  const [open, setOpen] = useState(collapsible ? defaultOpen : true);

  if (videos.length === 0) {
    return null;
  }

  const isExpanded = !collapsible || open;
  const resolvedCollapsedLabel =
    collapsedLabel ?? `展开已失效录播（${videos.length}）`;
  const resolvedExpandedLabel =
    expandedLabel ?? `收起已失效录播（${videos.length}）`;

  return (
    <div className={cn("min-w-0", className)}>
      {collapsible ? (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={isExpanded}
          className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink cursor-pointer transition-colors duration-150 tabular-nums ui-focus-ring rounded-control"
        >
          <span>
            {isExpanded ? resolvedExpandedLabel : resolvedCollapsedLabel}
          </span>
          {isExpanded ? (
            <ChevronUp
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          ) : (
            <ChevronDown
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          )}
        </button>
      ) : (
        <p className="text-xs text-ink-muted tabular-nums">
          {expandedLabel ?? `已失效录播留档（${videos.length}）`}
        </p>
      )}

      {isExpanded && (
        <ul
          className={cn(
            "divide-y divide-line",
            collapsible ? "mt-2 border-t border-line" : "mt-1.5",
          )}
        >
          {videos.map((video) => (
            <li key={video.id}>
              <RecordingSourceRow video={video} density={density} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
