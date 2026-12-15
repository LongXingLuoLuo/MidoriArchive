import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ExternalLink,
  Play,
  VideoOff,
} from "lucide-react";
import type { VideoAvailability } from "@/shared/types";
import { formatVideoPartLabel } from "@/shared/videoSources";
import { safeBuildBilibiliVideoUrl } from "@/web/api/public";
import { Button, buttonVariants } from "@/web/components/ui";
import { Collapsible } from "../ui/collapsible";
import { cn } from "@/web/lib/utils";

export interface RecordingJumpAction {
  href: string;
  label: string;
  badgeLabel?: string | null;
  isPrecise?: boolean;
  level: 1 | 2 | 3 | 4;
}

export interface RecordingSourceData {
  id: string;
  bvid: string;
  title: string;
  uploaderName: string;
  availability: VideoAvailability;
  pages: ReadonlyArray<unknown>;
  partIndex?: number | null;
  partLabel?: string | null;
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
  const isPrecise =
    action.isPrecise ?? (action.level === 2 || action.level === 3);
  const resolvedVariant =
    variant === "auto" ? (isPrecise ? "default" : "outline") : variant;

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
        <span className={cn(isPrecise && "font-mono")}>{action.label}</span>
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
        <span className={cn(isPrecise && "font-mono")}>{action.label}</span>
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
  reason: "broken" | "missing" | "incomplete";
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
  const isIncomplete = reason === "incomplete";
  const resolvedLabel =
    label ??
    (isIncomplete
      ? "录播不全"
      : variant === "banner"
        ? reason === "broken"
          ? "本场录播均已失效。"
          : "本场暂无可用 B 站录播。"
        : reason === "broken"
          ? "本场录播已失效"
          : "本场暂缺 B 站录播");

  const NoticeIcon = isIncomplete ? AlertTriangle : VideoOff;

  if (variant === "banner") {
    return (
      <div
        className={cn(
          "py-4 px-3 rounded-control border flex items-center gap-2 text-xs",
          isIncomplete
            ? "border-status-warn-border bg-status-warn-soft text-status-warn font-medium"
            : "border-line bg-surface-muted text-ink-secondary",
          className,
        )}
      >
        <NoticeIcon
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
      <NoticeIcon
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
  partLabel?: string | null;
  hideUploader?: boolean;
  action?: RecordingSourceRowAction;
  trailing?: ReactNode;
  className?: string;
}

export function RecordingSourceRow({
  video,
  density = "default",
  partLabel,
  hideUploader = false,
  action,
  trailing,
  className,
}: RecordingSourceRowProps) {
  const isActive = video.availability === "active";
  const isCompact = density === "compact";
  const resolvedPartLabel =
    partLabel !== undefined
      ? partLabel?.trim() || null
      : video.partIndex != null || video.partLabel
        ? formatVideoPartLabel({
            partIndex: video.partIndex ?? null,
            partLabel: video.partLabel ?? null,
          })
        : null;

  if (!isActive) {
    const brokenMetaParts: string[] = [];
    if (!hideUploader) {
      brokenMetaParts.push(`UP 主：${video.uploaderName}`);
    }
    if (video.pages.length > 1) {
      brokenMetaParts.push(`共 ${video.pages.length}P`);
    }
    brokenMetaParts.push("已失效");

    return (
      <div
        className={cn(
          "flex flex-col sm:flex-row sm:items-center justify-between min-w-0 text-xs text-ink-muted",
          isCompact ? "py-1.5 gap-1.5" : "py-2.5 gap-2",
          className,
        )}
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          {resolvedPartLabel ? (
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="inline-flex items-center shrink-0 rounded-control border border-line bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium leading-none text-ink-muted tabular-nums">
                {resolvedPartLabel}
              </span>
              <p className="min-w-0 flex-1 truncate line-through">{video.title}</p>
            </div>
          ) : (
            <p className="truncate line-through">{video.title}</p>
          )}
          <p className="truncate tabular-nums">{brokenMetaParts.join(" · ")}</p>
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
  const activeMetaParts: string[] = [];
  if (!hideUploader) {
    activeMetaParts.push(`UP 主：${video.uploaderName}`);
  }
  if (video.pages.length > 1) {
    activeMetaParts.push(`共 ${video.pages.length}P`);
  }

  return (
    <div
      className={cn(
        "flex flex-col sm:flex-row sm:items-center justify-between min-w-0",
        isCompact ? "py-2 gap-2" : "py-3 gap-2.5",
        className,
      )}
    >
      <div className={cn("min-w-0 flex-1", isCompact ? "space-y-0.5" : "space-y-1")}>
        {resolvedPartLabel ? (
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center shrink-0 rounded-control border border-line-accent bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold leading-none text-ink tabular-nums">
              {resolvedPartLabel}
            </span>
            <p
              className={cn(
                "min-w-0 flex-1 font-medium text-ink",
                isCompact
                  ? "text-xs truncate"
                  : "text-sm line-clamp-2 leading-snug",
              )}
            >
              {video.title}
            </p>
          </div>
        ) : (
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
        )}
        {activeMetaParts.length > 0 && (
          <p className="text-xs text-ink-muted truncate tabular-nums">
            {activeMetaParts.join(" · ")}
          </p>
        )}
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
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform duration-150 ease-out motion-reduce:transition-none",
              isExpanded && "rotate-180",
            )}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </button>
      ) : (
        <p className="text-xs text-ink-muted tabular-nums">
          {expandedLabel ?? `已失效录播留档（${videos.length}）`}
        </p>
      )}

      <Collapsible open={isExpanded}>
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
      </Collapsible>
    </div>
  );
}
