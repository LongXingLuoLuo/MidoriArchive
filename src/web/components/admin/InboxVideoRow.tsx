import { useEffect, useState } from "react";
import {
  ExternalLink,
  Loader2,
  MapPin,
  MoreHorizontal,
  RefreshCw,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { buildBilibiliUrl, formatSeconds } from "@/shared/bilibili";
import type {
  StreamVideoDto,
  StreamWorkDto,
  VideoAvailability,
  WorkAnchor,
} from "@/shared/types";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  WORK_ANCHOR_LEVEL_META,
  buildWorkAnchorUrl,
  parseTimecodeToSeconds,
} from "@/web/pages/admin/adminUtils";

interface AnchorDraft {
  level: 1 | 2 | 3 | 4;
  page: string;
  timecode: string;
}

function anchorToDraft(anchor?: WorkAnchor | null): AnchorDraft {
  if (!anchor) return { level: 4, page: "1", timecode: "00:00" };
  return {
    level: anchor.level,
    page: anchor.page !== undefined ? String(anchor.page) : "1",
    timecode:
      anchor.startSec !== undefined ? formatSeconds(anchor.startSec) : "00:00",
  };
}

function formatVideoCompactAnchorText(
  video: StreamVideoDto,
  linkedWorks: StreamWorkDto[],
): string {
  if (linkedWorks.length === 0) return "未关联作品";
  const configured = linkedWorks
    .map((link) => video.workAnchors[link.workId])
    .filter((anchor): anchor is WorkAnchor =>
      Boolean(anchor && anchor.level !== 4),
    );

  if (configured.length === 0) return "默认开头";

  if (configured.length === 1) {
    const a = configured[0];
    if (a.level === 1) return "独立稿件";
    if (a.level === 2) return a.page ? `P${a.page} 直达` : "分 P 定位";
    if (a.level === 3) {
      const p = a.page ? `P${a.page} ` : "";
      const t = a.startSec !== undefined ? formatSeconds(a.startSec) : "00:00";
      return `${p}${t}`;
    }
  }
  return `已设 ${configured.length} 项落点`;
}

export interface InboxVideoRowProps {
  video: StreamVideoDto;
  linkedWorks: StreamWorkDto[];
  syncing?: boolean;
  togglingAvailability?: boolean;
  savingAnchorWorkId?: string | null;
  onSync?: (video: StreamVideoDto) => void;
  onToggleAvailability?: (
    video: StreamVideoDto,
    nextAvailability: VideoAvailability,
  ) => void;
  onSaveAnchor?: (
    video: StreamVideoDto,
    workId: string,
    workTitle: string,
    nextAnchor: WorkAnchor,
  ) => void;
  onRequestDelete?: (video: StreamVideoDto) => void;
  /** 本地落点表单校验错误回调；未传入时默认使用 toast.error */
  onValidationError?: (message: string) => void;
  className?: string;
}

export function InboxVideoRow({
  video,
  linkedWorks,
  syncing = false,
  togglingAvailability = false,
  savingAnchorWorkId = null,
  onSync,
  onToggleAvailability,
  onSaveAnchor,
  onRequestDelete,
  onValidationError,
  className,
}: InboxVideoRowProps) {
  const [anchorPopoverOpen, setAnchorPopoverOpen] = useState(false);

  const [anchorDrafts, setAnchorDrafts] = useState<Record<string, AnchorDraft>>(
    () =>
      Object.fromEntries(
        linkedWorks.map((link) => [
          link.workId,
          anchorToDraft(video.workAnchors[link.workId]),
        ]),
      ),
  );

  useEffect(() => {
    setAnchorDrafts(
      Object.fromEntries(
        linkedWorks.map((link) => [
          link.workId,
          anchorToDraft(video.workAnchors[link.workId]),
        ]),
      ),
    );
  }, [linkedWorks, video.workAnchors]);

  const reportValidationError = (message: string) => {
    if (onValidationError) {
      onValidationError(message);
    } else {
      toast.error(message);
    }
  };

  const handleValidateAndSaveAnchor = (workId: string, workTitle: string) => {
    const draft = anchorDrafts[workId] ?? anchorToDraft(null);
    let nextAnchor: WorkAnchor = { level: draft.level };

    if (draft.level === 2 || draft.level === 3) {
      const parsedPage = Number(draft.page.trim() || "1");
      if (!Number.isSafeInteger(parsedPage) || parsedPage < 1) {
        reportValidationError(`《${workTitle}》的落点分 P 需为正整数`);
        return;
      }
      nextAnchor = { ...nextAnchor, page: parsedPage };
    }

    if (draft.level === 3) {
      const parsedSec = parseTimecodeToSeconds(draft.timecode);
      if (parsedSec === null) {
        reportValidationError(
          `《${workTitle}》的时间点格式无效，请输入 MM:SS、HH:MM:SS 或纯秒数`,
        );
        return;
      }
      nextAnchor = { ...nextAnchor, startSec: parsedSec };
    }

    onSaveAnchor?.(video, workId, workTitle, nextAnchor);
  };

  const isBroken = video.availability === "broken";
  const nextAvailability: VideoAvailability = isBroken ? "active" : "broken";
  const isBusy = syncing || togglingAvailability;
  const compactAnchorSummary = formatVideoCompactAnchorText(video, linkedWorks);

  return (
    <div className={cn("py-2.5 first:pt-0 last:pb-0 space-y-1 min-w-0", className)}>
      {/* 第 1 行：状态小点 + UP 名 + 分 P + BV 外链 + ··· 菜单 */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span
            aria-label={isBroken ? "已失效" : "可用"}
            title={isBroken ? "录播已失效" : "录播可用"}
            className={cn(
              "size-2 rounded-full shrink-0",
              isBroken ? "bg-ink-muted/60" : "bg-status-ok",
            )}
          />
          <span
            title={video.uploaderName}
            className={cn(
              "text-[13px] font-medium truncate min-w-0",
              isBroken ? "text-ink-muted line-through" : "text-ink",
            )}
          >
            {video.uploaderName}
          </span>
          <span className="shrink-0 text-[11px] font-mono tabular-nums text-ink-muted">
            {video.pages.length || 1}P
          </span>
          <a
            href={buildBilibiliUrl(video.bvid)}
            target="_blank"
            rel="noopener noreferrer"
            title={`在 B 站打开 ${video.bvid}`}
            className={cn(
              "inline-flex items-center gap-0.5 shrink-0 font-mono text-[11px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent rounded-[2px]",
              isBroken
                ? "text-ink-muted line-through"
                : "text-ink-secondary hover:text-ink",
            )}
          >
            <span>{video.bvid}</span>
            <ExternalLink
              className="size-2.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              disabled={isBusy}
              aria-label={`录播 ${video.bvid} 更多操作`}
              className="size-6 shrink-0 text-ink-muted hover:text-ink"
            >
              {isBusy ? (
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
            <DropdownMenuItem onSelect={() => onSync?.(video)}>
              <RefreshCw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              同步刷新
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => onToggleAvailability?.(video, nextAvailability)}
            >
              <Video
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              {isBroken ? "恢复可用" : "标为失效"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => onRequestDelete?.(video)}
            >
              <Trash2
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              删除录播
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* 第 2 行：单行截断标题 + 极简落点摘要 + 调落点 Popover */}
      <div className="flex items-center justify-between gap-2 pl-3.5 min-w-0">
        <a
          href={buildBilibiliUrl(video.bvid)}
          target="_blank"
          rel="noopener noreferrer"
          title={video.title}
          className="text-xs text-ink-secondary hover:text-ink truncate min-w-0 flex-1 transition-colors"
        >
          {video.title}
        </a>

        {linkedWorks.length > 0 ? (
          <Popover open={anchorPopoverOpen} onOpenChange={setAnchorPopoverOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1 shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer"
              >
                <MapPin
                  className="size-3 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="max-w-[96px] truncate tabular-nums">
                  {compactAnchorSummary}
                </span>
                <span className="text-ink font-medium">调落点</span>
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              sideOffset={6}
              className="w-[340px] sm:w-[390px] p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink truncate">
                    调整作品落点 · {video.bvid}
                  </p>
                  <p className="text-[11px] text-ink-muted truncate tabular-nums">
                    {video.uploaderName} · {video.pages.length || 1}P
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="关闭落点面板"
                  onClick={() => setAnchorPopoverOpen(false)}
                  className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                >
                  <X
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-line">
                {linkedWorks.map((link) => {
                  const saved = video.workAnchors[link.workId];
                  const draft =
                    anchorDrafts[link.workId] ?? anchorToDraft(saved);
                  const previewAnchor: WorkAnchor = {
                    level: draft.level,
                    ...(draft.level === 2 || draft.level === 3
                      ? { page: Number(draft.page) || 1 }
                      : {}),
                    ...(draft.level === 3
                      ? { startSec: parseTimecodeToSeconds(draft.timecode) ?? 0 }
                      : {}),
                  };
                  const isSavingThis = savingAnchorWorkId === link.workId;

                  return (
                    <div
                      key={link.workId}
                      className="py-2.5 first:pt-0 last:pb-0 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="text-xs font-medium text-ink truncate">
                          {link.work.title}
                        </span>
                        <Badge
                          variant={
                            WORK_ANCHOR_LEVEL_META[saved?.level ?? 4].variant
                          }
                          className="shrink-0"
                        >
                          {WORK_ANCHOR_LEVEL_META[saved?.level ?? 4].short}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <div className="w-32">
                          <Select
                            value={String(draft.level)}
                            disabled={isSavingThis}
                            onValueChange={(val) => {
                              const nextLevel = Number(val) as 1 | 2 | 3 | 4;
                              setAnchorDrafts((prev) => ({
                                ...prev,
                                [link.workId]: { ...draft, level: nextLevel },
                              }));
                            }}
                          >
                            <SelectTrigger
                              aria-label={`选择《${link.work.title}》落点级别`}
                              className="h-7 text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="1">L1 · 独立稿件</SelectItem>
                              <SelectItem value="2">L2 · 分 P 定位</SelectItem>
                              <SelectItem value="3">L3 · 时间空降</SelectItem>
                              <SelectItem value="4">L4 · 原稿开头</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        {draft.level === 2 || draft.level === 3 ? (
                          <div className="inline-flex items-center gap-1">
                            <span className="text-[11px] font-mono text-ink-muted">
                              P
                            </span>
                            <Input
                              type="number"
                              min={1}
                              step={1}
                              aria-label={`《${link.work.title}》分 P`}
                              value={draft.page}
                              disabled={isSavingThis}
                              onChange={(e) =>
                                setAnchorDrafts((prev) => ({
                                  ...prev,
                                  [link.workId]: {
                                    ...draft,
                                    page: e.target.value,
                                  },
                                }))
                              }
                              className="h-7 w-12 px-1.5 text-center font-mono tabular-nums text-xs"
                            />
                          </div>
                        ) : null}

                        {draft.level === 3 ? (
                          <Input
                            type="text"
                            aria-label={`《${link.work.title}》空降时间`}
                            placeholder="MM:SS"
                            value={draft.timecode}
                            disabled={isSavingThis}
                            onChange={(e) =>
                              setAnchorDrafts((prev) => ({
                                ...prev,
                                [link.workId]: {
                                  ...draft,
                                  timecode: e.target.value,
                                },
                              }))
                            }
                            className="h-7 w-[72px] px-1.5 font-mono tabular-nums text-xs"
                          />
                        ) : null}

                        <Button
                          size="sm"
                          disabled={isSavingThis}
                          onClick={() =>
                            handleValidateAndSaveAnchor(
                              link.workId,
                              link.work.title,
                            )
                          }
                          className="h-7 px-2 text-xs ml-auto"
                        >
                          {isSavingThis ? (
                            <Loader2
                              className="size-3 animate-spin"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          ) : null}
                          保存
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          asChild
                          className="h-7 px-1.5 text-xs text-ink-secondary hover:text-ink"
                        >
                          <a
                            href={buildWorkAnchorUrl(video.bvid, previewAnchor)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="打开 B 站核验落点"
                          >
                            <ExternalLink
                              className="size-3"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </a>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        ) : null}
      </div>
    </div>
  );
}
