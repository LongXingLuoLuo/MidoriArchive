import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Clock,
  ExternalLink,
  ListOrdered,
  Loader2,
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
import { formatVideoPartLabel } from "@/shared/videoSources";
import { CoverMedia } from "@/web/components/CoverMedia";
import {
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
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  buildWorkAnchorUrl,
  formatAnchorInputValue,
  formatWorkAnchorSummary,
  parseSmartAnchorInput,
} from "@/web/pages/admin/adminUtils";

interface WorkAnchorDraft {
  input: string;
  excluded: boolean;
}

function buildInitialAnchorDrafts(
  linkedWorks: StreamWorkDto[],
  workAnchors: Record<string, WorkAnchor>,
  totalPages: number,
): Record<string, WorkAnchorDraft> {
  return Object.fromEntries(
    linkedWorks.map((link) => {
      const saved = workAnchors[link.workId];
      const excluded = saved?.level === 0;
      return [
        link.workId,
        {
          input: excluded ? "" : formatAnchorInputValue(saved, totalPages),
          excluded,
        },
      ];
    }),
  );
}

function normalizeAnchorForCompare(anchor?: WorkAnchor | null): {
  level: WorkAnchor["level"];
  page?: number;
  startSec?: number;
} {
  if (!anchor) return { level: 4 };
  if (anchor.level === 2) {
    return { level: 2, page: anchor.page ?? 1 };
  }
  if (anchor.level === 3) {
    return {
      level: 3,
      page: anchor.page ?? 1,
      startSec: anchor.startSec ?? 0,
    };
  }
  return { level: anchor.level };
}

function anchorsEqual(
  a?: WorkAnchor | null,
  b?: WorkAnchor | null,
): boolean {
  const na = normalizeAnchorForCompare(a);
  const nb = normalizeAnchorForCompare(b);
  return (
    na.level === nb.level &&
    na.page === nb.page &&
    na.startSec === nb.startSec
  );
}

function isPreciseAnchor(anchor: WorkAnchor, totalPages: number): boolean {
  if (anchor.level === 3) {
    return (anchor.startSec ?? 0) > 0 || (anchor.page ?? 1) > 1;
  }
  if (anchor.level === 2) {
    return (anchor.page ?? 1) > 1 || totalPages > 1;
  }
  return false;
}

function getCompactAnchorTriggerState(
  video: StreamVideoDto,
  linkedWorks: StreamWorkDto[],
): {
  label: string;
  highlighted: boolean;
  mono: boolean;
} {
  const totalPages = video.pages.length || 1;
  let excludedCount = 0;
  const preciseAnchors: WorkAnchor[] = [];

  for (const link of linkedWorks) {
    const anchor = video.workAnchors[link.workId];
    if (!anchor) continue;
    if (anchor.level === 0) {
      excludedCount += 1;
    } else if (isPreciseAnchor(anchor, totalPages)) {
      preciseAnchors.push(anchor);
    }
  }

  if (preciseAnchors.length === 1) {
    return {
      label: formatWorkAnchorSummary(preciseAnchors[0], totalPages),
      highlighted: true,
      mono: true,
    };
  }

  if (preciseAnchors.length > 1) {
    return {
      label: `${preciseAnchors.length} 处时间点`,
      highlighted: true,
      mono: false,
    };
  }

  if (excludedCount > 0) {
    return {
      label:
        linkedWorks.length === 1 || excludedCount === linkedWorks.length
          ? "不含"
          : `${excludedCount} 项不含`,
      highlighted: false,
      mono: false,
    };
  }

  return {
    label: "时间点",
    highlighted: false,
    mono: false,
  };
}

export interface InboxVideoRowProps {
  video: StreamVideoDto;
  linkedWorks: StreamWorkDto[];
  syncing?: boolean;
  togglingAvailability?: boolean;
  savingPart?: boolean;
  savingAnchorWorkId?: string | null;
  onSync?: (video: StreamVideoDto) => void;
  onToggleAvailability?: (
    video: StreamVideoDto,
    nextAvailability: VideoAvailability,
  ) => void;
  onSavePart?: (
    video: StreamVideoDto,
    input: { partIndex: number | null; partLabel: string | null },
  ) => void | Promise<boolean | void>;
  onSaveAnchor?: (
    video: StreamVideoDto,
    workId: string,
    workTitle: string,
    nextAnchor: WorkAnchor,
  ) => void | Promise<boolean | void>;
  onRequestDelete?: (video: StreamVideoDto) => void;
  /** 本地落点/分段表单校验错误回调；未传入时默认使用 toast.error */
  onValidationError?: (message: string) => void;
  className?: string;
}

export function InboxVideoRow({
  video,
  linkedWorks,
  syncing = false,
  togglingAvailability = false,
  savingPart = false,
  savingAnchorWorkId = null,
  onSync,
  onToggleAvailability,
  onSavePart,
  onSaveAnchor,
  onRequestDelete,
  onValidationError,
  className,
}: InboxVideoRowProps) {
  const totalPages = video.pages.length || 1;
  const [anchorPopoverOpen, setAnchorPopoverOpen] = useState(false);
  const [focusedAnchorWorkId, setFocusedAnchorWorkId] = useState<string | null>(
    null,
  );
  const [savingAnchors, setSavingAnchors] = useState(false);
  const [partPopoverOpen, setPartPopoverOpen] = useState(false);
  const [partIndexDraft, setPartIndexDraft] = useState(
    video.partIndex != null ? String(video.partIndex) : "",
  );
  const [partLabelDraft, setPartLabelDraft] = useState(video.partLabel ?? "");
  const partBadgeRef = useRef<HTMLButtonElement | null>(null);
  const anchorInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const focusAnchorInputToEnd = (workId: string) => {
    window.setTimeout(() => {
      const inputEl = anchorInputRefs.current[workId];
      if (!inputEl || inputEl.disabled) return;
      inputEl.focus();
      const end = inputEl.value.length;
      try {
        inputEl.setSelectionRange(end, end);
      } catch {
        // 忽略不支持选区的输入元素
      }
    }, 0);
  };

  const [anchorDrafts, setAnchorDrafts] = useState<
    Record<string, WorkAnchorDraft>
  >(() =>
    buildInitialAnchorDrafts(linkedWorks, video.workAnchors, totalPages),
  );

  useEffect(() => {
    setAnchorDrafts(
      buildInitialAnchorDrafts(linkedWorks, video.workAnchors, totalPages),
    );
  }, [linkedWorks, video.workAnchors, totalPages]);

  useEffect(() => {
    setPartIndexDraft(video.partIndex != null ? String(video.partIndex) : "");
    setPartLabelDraft(video.partLabel ?? "");
  }, [video.partIndex, video.partLabel]);

  const reportValidationError = (message: string) => {
    if (onValidationError) {
      onValidationError(message);
    } else {
      toast.error(message);
    }
  };

  const handlePartPopoverOpenChange = (nextOpen: boolean) => {
    setPartPopoverOpen(nextOpen);
    if (nextOpen) {
      setPartIndexDraft(video.partIndex != null ? String(video.partIndex) : "");
      setPartLabelDraft(video.partLabel ?? "");
    }
  };

  const handleValidateAndSavePart = async (e: FormEvent) => {
    e.preventDefault();
    if (!onSavePart || savingPart) return;

    const rawIndex = partIndexDraft.trim();
    const trimmedLabel = partLabelDraft.trim();

    if (!rawIndex) {
      const result = await onSavePart(video, {
        partIndex: null,
        partLabel: null,
      });
      if (result !== false) setPartPopoverOpen(false);
      return;
    }

    if (!/^\d+$/.test(rawIndex)) {
      reportValidationError("段号需为 1–99 的整数，或留空表示完整版");
      return;
    }

    const parsedIndex = Number(rawIndex);
    if (!Number.isSafeInteger(parsedIndex) || parsedIndex < 1 || parsedIndex > 99) {
      reportValidationError("段号需为 1–99 的整数，或留空表示完整版");
      return;
    }

    if (trimmedLabel.length > 40) {
      reportValidationError("分段备注最多 40 字");
      return;
    }

    const result = await onSavePart(video, {
      partIndex: parsedIndex,
      partLabel: trimmedLabel || null,
    });
    if (result !== false) setPartPopoverOpen(false);
  };

  const handleResetToFullVideo = async () => {
    if (!onSavePart || savingPart) return;
    const result = await onSavePart(video, {
      partIndex: null,
      partLabel: null,
    });
    if (result !== false) setPartPopoverOpen(false);
  };

  const handleAnchorPopoverOpenChange = (nextOpen: boolean) => {
    if (savingAnchors) return;
    setAnchorPopoverOpen(nextOpen);
    if (nextOpen) {
      setAnchorDrafts(
        buildInitialAnchorDrafts(linkedWorks, video.workAnchors, totalPages),
      );
      setFocusedAnchorWorkId(null);
      const firstEditable = linkedWorks.find(
        (link) => video.workAnchors[link.workId]?.level !== 0,
      );
      if (firstEditable) {
        focusAnchorInputToEnd(firstEditable.workId);
      }
    }
  };

  const isSavingAnyAnchor = savingAnchors || savingAnchorWorkId !== null;

  const anchorEntries = linkedWorks.map((link) => {
    const saved = video.workAnchors[link.workId];
    const draft = anchorDrafts[link.workId] ?? {
      input:
        saved?.level === 0
          ? ""
          : formatAnchorInputValue(saved, totalPages),
      excluded: saved?.level === 0,
    };
    const parsed = draft.excluded
      ? null
      : parseSmartAnchorInput(draft.input, {
          currentBvid: video.bvid,
          totalPages,
          existingLevel: saved?.level,
        });
    const nextAnchor: WorkAnchor | null = draft.excluded
      ? { level: 0 }
      : parsed?.ok && parsed.anchor
        ? parsed.anchor
        : null;
    const isChanged =
      nextAnchor !== null && !anchorsEqual(saved, nextAnchor);
    return { link, saved, draft, parsed, nextAnchor, isChanged };
  });

  const hasAnchorError = anchorEntries.some(
    (entry) => !entry.draft.excluded && entry.parsed && !entry.parsed.ok,
  );
  const changedAnchorEntries = anchorEntries.filter(
    (entry) => entry.isChanged && entry.nextAnchor !== null,
  );
  const canSaveAnchors =
    !isSavingAnyAnchor && !hasAnchorError && changedAnchorEntries.length > 0;

  const handleSaveAllAnchors = async () => {
    if (!onSaveAnchor || !canSaveAnchors) return;
    setSavingAnchors(true);
    let allSucceeded = true;
    let currentVideo: StreamVideoDto = {
      ...video,
      workAnchors: { ...video.workAnchors },
    };
    try {
      for (const entry of changedAnchorEntries) {
        if (!entry.nextAnchor) continue;
        const result = await onSaveAnchor(
          currentVideo,
          entry.link.workId,
          entry.link.work.title,
          entry.nextAnchor,
        );
        if (result === false) {
          allSucceeded = false;
          break;
        }
        currentVideo = {
          ...currentVideo,
          workAnchors: {
            ...currentVideo.workAnchors,
            [entry.link.workId]: entry.nextAnchor,
          },
        };
      }
      if (allSucceeded) {
        setAnchorPopoverOpen(false);
      }
    } finally {
      setSavingAnchors(false);
    }
  };

  const isBroken = video.availability === "broken";
  const nextAvailability: VideoAvailability = isBroken ? "active" : "broken";
  const isBusy = syncing || togglingAvailability;
  const anchorTriggerState = getCompactAnchorTriggerState(video, linkedWorks);
  const partDisplayLabel =
    video.partIndex != null ? formatVideoPartLabel(video) : null;
  const partIndexTrimmed = partIndexDraft.trim();

  return (
    <div
      className={cn(
        "flex items-start gap-3 py-2.5 first:pt-0 last:pb-0 min-w-0",
        className,
      )}
    >
      {/* 左侧 16:9 缩略图（不包 <a>，严格保持本行 2 个安全外链） */}
      <div className="w-24 shrink-0 pt-0.5">
        <CoverMedia
          coverUrl={video.coverUrl}
          sizePreset="thumb"
          sizes="96px"
          title={video.title}
          imgClassName={isBroken ? "opacity-55 grayscale" : undefined}
        />
      </div>

      {/* 右侧两行信息与快捷操作 */}
      <div className="min-w-0 flex-1 space-y-1.5">
        {/* 第 1 行：状态小点 + UP 名 + 可选分段胶囊 + 分 P + BV 外链 + ··· 菜单 */}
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
            {partDisplayLabel ? (
              onSavePart ? (
                <button
                  ref={partBadgeRef}
                  type="button"
                  title={`点击修改分段（${partDisplayLabel}）`}
                  onClick={() => handlePartPopoverOpenChange(!partPopoverOpen)}
                  className="inline-flex items-center shrink-0 max-w-[140px] rounded-md border border-line bg-accent-soft/80 px-1.5 py-0 text-[11px] font-medium leading-4 text-accent-soft-text tabular-nums hover:border-line-strong hover:bg-accent-soft transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                >
                  <span className="truncate">{partDisplayLabel}</span>
                </button>
              ) : (
                <span
                  title={partDisplayLabel}
                  className="inline-flex items-center shrink-0 max-w-[140px] rounded-md border border-line bg-accent-soft/80 px-1.5 py-0 text-[11px] font-medium leading-4 text-accent-soft-text tabular-nums"
                >
                  <span className="truncate">{partDisplayLabel}</span>
                </span>
              )
            ) : null}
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
                className="size-7 shrink-0 text-ink-muted hover:text-ink"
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

        {/* 第 2 行：单行截断标题外链 + 分段快捷 Popover + 极简落点摘要/调落点 Popover */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 min-w-0">
          <a
            href={buildBilibiliUrl(video.bvid)}
            target="_blank"
            rel="noopener noreferrer"
            title={video.title}
            className={cn(
              "text-xs truncate min-w-0 flex-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent rounded-[2px]",
              isBroken
                ? "text-ink-muted line-through hover:text-ink-secondary"
                : "text-ink-secondary hover:text-ink",
            )}
          >
            {video.title}
          </a>

          <div className="flex items-center gap-0.5 shrink-0">
            {onSavePart ? (
              <Popover
                open={partPopoverOpen}
                onOpenChange={handlePartPopoverOpenChange}
              >
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    disabled={savingPart}
                    className="inline-flex items-center gap-1 shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                  >
                    {savingPart ? (
                      <Loader2
                        className="size-3 shrink-0 animate-spin"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <ListOrdered
                        className="size-3 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    <span className="font-medium">
                      {video.partIndex != null ? "改分段" : "分段"}
                    </span>
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  sideOffset={6}
                  onInteractOutside={(event) => {
                    const target = event.target as Node | null;
                    if (
                      target &&
                      partBadgeRef.current &&
                      partBadgeRef.current.contains(target)
                    ) {
                      event.preventDefault();
                    }
                  }}
                  className="w-[300px] sm:w-[320px] p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink truncate">
                        设置分段 · {video.bvid}
                      </p>
                      <p className="text-[11px] text-ink-muted truncate tabular-nums">
                        {video.uploaderName} · {video.pages.length || 1}P
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="关闭分段面板"
                      onClick={() => setPartPopoverOpen(false)}
                      className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                    >
                      <X
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => void handleValidateAndSavePart(e)}
                    noValidate
                    className="space-y-3"
                  >
                    <div className="space-y-1">
                      <label
                        htmlFor={`video-part-index-${video.id}`}
                        className="block text-[11px] font-medium text-ink-secondary"
                      >
                        段号（1–99）
                      </label>
                      <Input
                        id={`video-part-index-${video.id}`}
                        type="number"
                        min={1}
                        max={99}
                        step={1}
                        inputMode="numeric"
                        placeholder="留空 = 完整录播（不分段）"
                        value={partIndexDraft}
                        disabled={savingPart}
                        onChange={(e) => setPartIndexDraft(e.target.value)}
                        className="h-7 font-mono tabular-nums text-xs placeholder:font-sans"
                      />
                      <p className="text-[11px] leading-snug text-ink-muted">
                        留空=完整版；支持跳号（如填 1 和 3，将自动提示缺第 2 段）
                      </p>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`video-part-label-${video.id}`}
                          className="block text-[11px] font-medium text-ink-secondary"
                        >
                          分段备注（可选）
                        </label>
                        <span className="text-[10px] font-mono tabular-nums text-ink-muted">
                          {partLabelDraft.trim().length}/40
                        </span>
                      </div>
                      <Input
                        id={`video-part-label-${video.id}`}
                        type="text"
                        maxLength={40}
                        placeholder={
                          partIndexTrimmed
                            ? "如：前半段、断播重连"
                            : "填写段号后可补充备注"
                        }
                        value={partLabelDraft}
                        disabled={savingPart || !partIndexTrimmed}
                        onChange={(e) => setPartLabelDraft(e.target.value)}
                        className="h-7 text-xs"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      {video.partIndex != null ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={savingPart}
                          onClick={() => void handleResetToFullVideo()}
                          className="h-7 px-2 text-xs text-ink-secondary hover:text-ink"
                        >
                          恢复为完整版
                        </Button>
                      ) : (
                        <span />
                      )}

                      <Button
                        type="submit"
                        size="sm"
                        disabled={savingPart}
                        className="h-7 px-2.5 text-xs"
                      >
                        {savingPart ? (
                          <Loader2
                            className="size-3 animate-spin"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : null}
                        保存分段
                      </Button>
                    </div>
                  </form>
                </PopoverContent>
              </Popover>
            ) : null}

            {linkedWorks.length > 0 ? (
              <Popover
                open={anchorPopoverOpen}
                onOpenChange={handleAnchorPopoverOpenChange}
              >
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label={`设置 ${video.bvid} 的跳转时间点`}
                    className={cn(
                      "inline-flex items-center gap-1 shrink-0 rounded-pill px-2 py-0.5 text-[11px] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                      anchorTriggerState.highlighted
                        ? "bg-accent-soft/70 text-accent-soft-text hover:bg-accent-soft font-medium"
                        : "text-ink-muted hover:bg-surface-muted hover:text-ink",
                    )}
                  >
                    <Clock
                      className="size-3 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span
                      className={cn(
                        "max-w-[132px] truncate tabular-nums",
                        anchorTriggerState.mono && "font-mono",
                      )}
                    >
                      {anchorTriggerState.label}
                    </span>
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  sideOffset={6}
                  className="w-[340px] sm:w-[380px] p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink truncate">
                        时间点 · {video.bvid}
                      </p>
                      <p className="text-[11px] text-ink-muted truncate tabular-nums">
                        {video.uploaderName}
                        {partDisplayLabel ? ` · ${partDisplayLabel}` : ""} ·{" "}
                        {totalPages}P
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="关闭时间点面板"
                      onClick={() => handleAnchorPopoverOpenChange(false)}
                      className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                    >
                      <X
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-line">
                    {anchorEntries.map(({ link, draft, parsed }) => {
                      const hasInput = draft.input.trim().length > 0;
                      const isInvalid = Boolean(
                        !draft.excluded && parsed && !parsed.ok,
                      );
                      const canOpenVerify = Boolean(
                        !draft.excluded && parsed?.ok && parsed.anchor,
                      );
                      const activePage =
                        !draft.excluded &&
                        parsed?.ok &&
                        parsed.anchor &&
                        (parsed.anchor.level === 2 || parsed.anchor.level === 3)
                          ? parsed.anchor.page ?? 1
                          : null;

                      const handleSelectPageChip = (pageNum: number) => {
                        const existingSec =
                          parsed?.ok &&
                          parsed.anchor?.level === 3 &&
                          (parsed.anchor.startSec ?? 0) > 0
                            ? parsed.anchor.startSec!
                            : 0;
                        const nextText =
                          existingSec > 0
                            ? `P${pageNum} ${formatSeconds(existingSec)}`
                            : `P${pageNum}`;
                        setAnchorDrafts((prev) => ({
                          ...prev,
                          [link.workId]: {
                            ...draft,
                            input: nextText,
                          },
                        }));
                        focusAnchorInputToEnd(link.workId);
                      };

                      return (
                        <div
                          key={link.workId}
                          className="py-2.5 first:pt-0 last:pb-0 space-y-1.5"
                        >
                          {/* 上行：作品标题 + 轻量「不含」切换 */}
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <span
                              title={link.work.title}
                              className={cn(
                                "text-xs font-medium truncate min-w-0",
                                draft.excluded ? "text-ink-muted" : "text-ink",
                              )}
                            >
                              {link.work.title}
                            </span>
                            <button
                              type="button"
                              disabled={isSavingAnyAnchor}
                              aria-pressed={draft.excluded}
                              onClick={() =>
                                setAnchorDrafts((prev) => ({
                                  ...prev,
                                  [link.workId]: {
                                    ...draft,
                                    excluded: !draft.excluded,
                                  },
                                }))
                              }
                              className={cn(
                                "shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] leading-4 transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                                draft.excluded
                                  ? "border-line-strong bg-surface-muted text-ink font-medium"
                                  : "border-transparent text-ink-muted hover:bg-surface-muted hover:text-ink-secondary",
                              )}
                            >
                              不含
                            </button>
                          </div>

                          {/* 下行（永不换行）：单框智能输入 + 打开 B 站核验 */}
                          <div className="flex items-center gap-1.5">
                            <div className="relative flex-1 min-w-0">
                              <Input
                                ref={(el) => {
                                  anchorInputRefs.current[link.workId] = el;
                                }}
                                type="text"
                                aria-label={`《${link.work.title}》跳转时间点`}
                                placeholder={
                                  draft.excluded
                                    ? "已标记本段不含此作品"
                                    : totalPages > 1
                                      ? "如 P2 14:20，或粘贴链接"
                                      : "如 14:20，或粘贴 B 站链接"
                                }
                                value={draft.input}
                                disabled={isSavingAnyAnchor || draft.excluded}
                                onFocus={() =>
                                  setFocusedAnchorWorkId(link.workId)
                                }
                                onBlur={() =>
                                  setFocusedAnchorWorkId((curr) =>
                                    curr === link.workId ? null : curr,
                                  )
                                }
                                onChange={(e) =>
                                  setAnchorDrafts((prev) => ({
                                    ...prev,
                                    [link.workId]: {
                                      ...draft,
                                      input: e.target.value,
                                    },
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (
                                    e.key === "Enter" &&
                                    !e.nativeEvent.isComposing
                                  ) {
                                    e.preventDefault();
                                    if (canSaveAnchors) {
                                      void handleSaveAllAnchors();
                                    }
                                  }
                                }}
                                className={cn(
                                  "h-8 w-full font-mono tabular-nums text-xs placeholder:font-sans pr-7",
                                  isInvalid &&
                                    "border-status-danger focus-visible:ring-status-danger/30",
                                )}
                              />
                              {!draft.excluded && draft.input.length > 0 ? (
                                <button
                                  type="button"
                                  disabled={isSavingAnyAnchor}
                                  aria-label={`清空《${link.work.title}》时间点`}
                                  onClick={() => {
                                    setAnchorDrafts((prev) => ({
                                      ...prev,
                                      [link.workId]: {
                                        ...draft,
                                        input: "",
                                      },
                                    }));
                                    focusAnchorInputToEnd(link.workId);
                                  }}
                                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                                >
                                  <X
                                    className="size-3"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                </button>
                              ) : null}
                            </div>

                            {canOpenVerify && parsed?.anchor ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                asChild
                                className="size-8 shrink-0 text-ink-secondary hover:text-ink"
                              >
                                <a
                                  href={buildWorkAnchorUrl(
                                    video.bvid,
                                    parsed.anchor,
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="打开 B 站核验"
                                  aria-label={`打开 B 站核验《${link.work.title}》时间点`}
                                >
                                  <ExternalLink
                                    className="size-3.5"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                </a>
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled
                                aria-label="无法打开 B 站核验"
                                className="size-8 shrink-0 text-ink-muted"
                              >
                                <ExternalLink
                                  className="size-3.5"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              </Button>
                            )}
                          </div>

                          {/* 多 P 快捷芯片 */}
                          {video.pages.length > 1 && !draft.excluded ? (
                            <div className="flex flex-wrap items-center gap-1 pt-0.5">
                              {video.pages.slice(0, 12).map((p) => {
                                const isSelected = activePage === p.page;
                                return (
                                  <button
                                    key={p.page}
                                    type="button"
                                    disabled={isSavingAnyAnchor}
                                    title={
                                      p.part
                                        ? `P${p.page} · ${p.part}`
                                        : `P${p.page}`
                                    }
                                    onClick={() => handleSelectPageChip(p.page)}
                                    className={cn(
                                      "rounded border px-1.5 py-0 text-[11px] leading-[18px] font-mono tabular-nums transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                                      isSelected
                                        ? "border-line-accent bg-accent-soft text-accent-soft-text font-medium"
                                        : "border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink",
                                    )}
                                  >
                                    P{p.page}
                                  </button>
                                );
                              })}
                              {video.pages.length > 12 ? (
                                <span className="text-[10px] font-mono tabular-nums text-ink-muted px-1">
                                  +{video.pages.length - 12}
                                </span>
                              ) : null}
                            </div>
                          ) : null}

                          {/* 实时解析回显 */}
                          {!draft.excluded ? (
                            isInvalid && parsed?.error ? (
                              <p className="text-[11px] leading-snug text-status-danger">
                                {parsed.error}
                              </p>
                            ) : parsed?.ok && parsed.warning ? (
                              <p className="text-[11px] leading-snug text-status-warn tabular-nums">
                                {parsed.preview} · {parsed.warning}
                              </p>
                            ) : parsed?.ok && hasInput ? (
                              <p className="text-[11px] leading-snug text-ink-secondary tabular-nums">
                                {parsed.preview}
                              </p>
                            ) : !hasInput &&
                              focusedAnchorWorkId === link.workId ? (
                              <p className="text-[11px] leading-snug text-ink-muted">
                                留空默认从头播放
                              </p>
                            ) : null
                          ) : null}
                        </div>
                      );
                    })}
                  </div>

                  {/* 底部统一 Footer */}
                  <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
                    {changedAnchorEntries.length > 0 ? (
                      <span className="text-[11px] text-ink-secondary tabular-nums truncate">
                        {changedAnchorEntries.length} 项待保存
                      </span>
                    ) : (
                      <span className="text-[11px] text-ink-muted/70 truncate">
                        回车保存
                      </span>
                    )}
                    <Button
                      type="button"
                      variant={canSaveAnchors ? "default" : "outline"}
                      size="sm"
                      disabled={!canSaveAnchors}
                      onClick={() => void handleSaveAllAnchors()}
                      className="h-7 px-3 text-xs shrink-0"
                    >
                      {isSavingAnyAnchor ? (
                        <Loader2
                          className="size-3 animate-spin"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : null}
                      保存
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
