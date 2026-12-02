import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ExternalLink,
  ListOrdered,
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
import { formatVideoPartLabel } from "@/shared/videoSources";
import { CoverMedia } from "@/web/components/CoverMedia";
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
  level: 0 | 1 | 2 | 3 | 4;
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

  let excludedCount = 0;
  const preciseAnchors: WorkAnchor[] = [];
  for (const link of linkedWorks) {
    const anchor = video.workAnchors[link.workId];
    if (!anchor || anchor.level === 4) continue;
    if (anchor.level === 0) {
      excludedCount += 1;
    } else {
      preciseAnchors.push(anchor);
    }
  }

  if (excludedCount === linkedWorks.length) return "不含关联作品";
  if (preciseAnchors.length === 0 && excludedCount === 0) return "默认开头";

  if (preciseAnchors.length === 0 && excludedCount > 0) {
    return `${excludedCount} 项不含`;
  }

  if (preciseAnchors.length > 0 && excludedCount > 0) {
    return `${preciseAnchors.length} 落点 · ${excludedCount} 不含`;
  }

  if (preciseAnchors.length === 1) {
    const a = preciseAnchors[0];
    if (a.level === 1) return "独立稿件";
    if (a.level === 2) return a.page ? `P${a.page} 直达` : "分 P 定位";
    if (a.level === 3) {
      const p = a.page ? `P${a.page} ` : "";
      const t = a.startSec !== undefined ? formatSeconds(a.startSec) : "00:00";
      return `${p}${t}`;
    }
  }
  return `已设 ${preciseAnchors.length} 项落点`;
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
  ) => void;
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
  const [anchorPopoverOpen, setAnchorPopoverOpen] = useState(false);
  const [partPopoverOpen, setPartPopoverOpen] = useState(false);
  const [partIndexDraft, setPartIndexDraft] = useState(
    video.partIndex != null ? String(video.partIndex) : "",
  );
  const [partLabelDraft, setPartLabelDraft] = useState(video.partLabel ?? "");
  const partBadgeRef = useRef<HTMLButtonElement | null>(null);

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
                onOpenChange={setAnchorPopoverOpen}
              >
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                  >
                    <MapPin
                      className="size-3 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="max-w-[128px] truncate tabular-nums">
                      {compactAnchorSummary}
                    </span>
                    <span className="text-ink font-medium">调落点</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  sideOffset={6}
                  className="w-[340px] sm:w-[400px] p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink truncate">
                        调整作品落点 · {video.bvid}
                      </p>
                      <p className="text-[11px] text-ink-muted truncate tabular-nums">
                        {video.uploaderName}
                        {partDisplayLabel ? ` · ${partDisplayLabel}` : ""} ·{" "}
                        {video.pages.length || 1}P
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
                          ? {
                              startSec:
                                parseTimecodeToSeconds(draft.timecode) ?? 0,
                            }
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
                                WORK_ANCHOR_LEVEL_META[saved?.level ?? 4]
                                  .variant
                              }
                              className="shrink-0"
                            >
                              {WORK_ANCHOR_LEVEL_META[saved?.level ?? 4].short}
                            </Badge>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="w-[156px]">
                              <Select
                                value={String(draft.level)}
                                disabled={isSavingThis}
                                onValueChange={(val) => {
                                  const nextLevel = Number(val) as
                                    | 0
                                    | 1
                                    | 2
                                    | 3
                                    | 4;
                                  setAnchorDrafts((prev) => ({
                                    ...prev,
                                    [link.workId]: {
                                      ...draft,
                                      level: nextLevel,
                                    },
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
                                  <SelectItem value="1">
                                    L1 · 独立稿件
                                  </SelectItem>
                                  <SelectItem value="2">
                                    L2 · 分 P 定位
                                  </SelectItem>
                                  <SelectItem value="3">
                                    L3 · 时间空降
                                  </SelectItem>
                                  <SelectItem value="4">
                                    L4 · 原稿开头
                                  </SelectItem>
                                  <SelectItem value="0">
                                    L0 · 本段不含此作品
                                  </SelectItem>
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

                            {draft.level !== 0 ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                asChild
                                className="h-7 px-1.5 text-xs text-ink-secondary hover:text-ink"
                              >
                                <a
                                  href={buildWorkAnchorUrl(
                                    video.bvid,
                                    previewAnchor,
                                  )}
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
                            ) : null}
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
      </div>
    </div>
  );
}
