import {
  Check,
  ChevronDown,
  ExternalLink,
  EyeOff,
  Film,
  Loader2,
  MoreHorizontal,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { buildBilibiliUrl, formatSeconds } from "@/shared/bilibili";
import type {
  ClipDto,
  StreamWorkDto,
  VideoAvailability,
} from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import { CoverBadge } from "@/web/components/domain/CoverBadge";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

export interface InboxClipRowProps {
  clip: ClipDto;
  linkedWorks: StreamWorkDto[];
  busy?: boolean;
  onUpdateWork?: (clip: ClipDto, nextWorkId: string | null) => void;
  onToggleAvailability?: (
    clip: ClipDto,
    nextAvailability: VideoAvailability,
  ) => void;
  onRequestDelete?: (clip: ClipDto) => void;
  className?: string;
}

export function InboxClipRow({
  clip,
  linkedWorks,
  busy = false,
  onUpdateWork,
  onToggleAvailability,
  onRequestDelete,
  className,
}: InboxClipRowProps) {
  const isBroken = clip.availability !== "active";
  const nextAvailability: VideoAvailability = isBroken ? "active" : "broken";
  const durationLabel =
    clip.durationSec !== null && clip.durationSec > 0
      ? formatSeconds(clip.durationSec)
      : null;

  const matchedWork = clip.workId
    ? linkedWorks.find((link) => link.workId === clip.workId) ?? null
    : null;
  const currentWorkTitle = matchedWork?.work.title ?? null;
  const canSwitchWork =
    Boolean(onUpdateWork) && (linkedWorks.length > 0 || clip.workId !== null);

  return (
    <div
      className={cn(
        "flex items-start gap-3 py-2.5 first:pt-0 last:pb-0 min-w-0",
        className,
      )}
    >
      {/* 左侧与 InboxVideoRow 同规格 16:9 缩略图 */}
      <div className="w-24 shrink-0 pt-0.5">
        <CoverMedia
          coverUrl={clip.coverUrl}
          sizePreset="thumb"
          sizes="96px"
          title={clip.title}
          imgClassName={isBroken ? "opacity-55 grayscale" : undefined}
          badge={
            durationLabel ? <CoverBadge mono>{durationLabel}</CoverBadge> : null
          }
        />
      </div>

      {/* 右侧两行信息与行内快捷操作 */}
      <div className="min-w-0 flex-1 space-y-1.5">
        {/* 第 1 行：状态小圆点 + 切片标题外链 + ··· 菜单 */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span
              aria-label={isBroken ? "已失效" : "可用"}
              title={isBroken ? "切片已失效" : "切片可用"}
              className={cn(
                "size-2 rounded-full shrink-0",
                isBroken ? "bg-ink-muted/60" : "bg-status-ok",
              )}
            />
            <a
              href={buildBilibiliUrl(clip.bvid)}
              target="_blank"
              rel="noopener noreferrer"
              title={clip.title}
              className={cn(
                "text-[13px] font-medium truncate min-w-0 flex-1 hover:underline underline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent rounded-[2px]",
                isBroken ? "text-ink-muted line-through" : "text-ink",
              )}
            >
              {clip.title}
            </a>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={busy}
                aria-label={`切片 ${clip.bvid} 更多操作`}
                className="size-7 shrink-0 text-ink-muted hover:text-ink"
              >
                {busy ? (
                  <Loader2
                    className="size-3.5 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <MoreHorizontal
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={busy}
                onSelect={() =>
                  onToggleAvailability?.(clip, nextAvailability)
                }
              >
                {isBroken ? (
                  <RotateCcw
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <EyeOff
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
                {isBroken ? "恢复为可用" : "标记为已失效"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                disabled={busy}
                onSelect={() => onRequestDelete?.(clip)}
              >
                <Trash2
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                删除切片
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* 第 2 行：UP 名 + 同款 BV 外链 + 行内「归属作品」快速切换胶囊 */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1 text-xs">
            <span
              title={clip.uploaderName}
              className={cn(
                "truncate min-w-0",
                isBroken
                  ? "text-ink-muted line-through"
                  : "text-ink-secondary",
              )}
            >
              {clip.uploaderName}
            </span>

            <a
              href={buildBilibiliUrl(clip.bvid)}
              target="_blank"
              rel="noopener noreferrer"
              title={`在 B 站打开 ${clip.bvid}`}
              className={cn(
                "inline-flex items-center gap-0.5 shrink-0 font-mono text-[11px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent rounded-[2px]",
                isBroken
                  ? "text-ink-muted line-through"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              <span>{clip.bvid}</span>
              <ExternalLink
                className="size-2.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </a>
          </div>

          {canSwitchWork ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={busy}
                  title={
                    currentWorkTitle
                      ? `归属作品：${currentWorkTitle}（点击切换）`
                      : "点击为切片选择归属作品"
                  }
                  className={cn(
                    "inline-flex items-center gap-1 shrink-0 max-w-[148px] rounded-md px-1.5 py-0.5 text-[11px] transition-colors duration-150 cursor-pointer disabled:opacity-50",
                    "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                    currentWorkTitle
                      ? "border border-line bg-surface-muted/70 text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink font-medium"
                      : "border border-dashed border-line-strong/70 text-ink-muted hover:border-line-strong hover:bg-surface-muted/60 hover:text-ink",
                  )}
                >
                  <Film
                    className="size-3 shrink-0 opacity-75"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="truncate min-w-0">
                    {currentWorkTitle ?? "关联作品"}
                  </span>
                  <ChevronDown
                    className="size-3 shrink-0 opacity-65"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="text-[11px] py-1">
                  归属作品
                </DropdownMenuLabel>
                <DropdownMenuItem
                  disabled={busy}
                  onSelect={() => onUpdateWork?.(clip, null)}
                >
                  <span className="flex-1 truncate">仅关联本场（不绑作品）</span>
                  {clip.workId === null ? (
                    <Check
                      className="size-3.5 shrink-0 text-ink"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : null}
                </DropdownMenuItem>
                {linkedWorks.map((link) => {
                  const selected = clip.workId === link.workId;
                  return (
                    <DropdownMenuItem
                      key={link.workId}
                      disabled={busy}
                      onSelect={() => onUpdateWork?.(clip, link.workId)}
                    >
                      <span
                        className="flex-1 truncate"
                        title={link.work.title}
                      >
                        {link.work.title}
                      </span>
                      {selected ? (
                        <Check
                          className="size-3.5 shrink-0 text-ink"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : null}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
    </div>
  );
}
