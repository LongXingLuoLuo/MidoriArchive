import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { siteConfig } from "@/config/site.config";
import {
  buildBilibiliUrl,
  formatSeconds,
  normalizeBvid,
} from "@/shared/bilibili";
import type {
  DanmakusLiveDto,
  StreamDetailDto,
  StreamStatus,
  StreamVideoDto,
  StreamWorkDto,
  WorkAnchor,
  WorkDto,
} from "@/shared/types";
import {
  addStreamVideo,
  batchCreateWorks,
  batchImportDanmakusStreams,
  batchUpdateStreamStatus,
  createStream,
  createWork,
  deleteStream,
  deleteStreamVideo,
  getStreamQuickTags,
  listDanmakusLives,
  listStreamsWithDetail,
  listWorks,
  removeStreamWork,
  syncStreamVideo,
  updateStream,
  updateStreamStatus,
  updateStreamVideo,
  upsertStreamWork,
  type CreateWorkInput,
} from "@/web/api/admin";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Checkbox,
  DatePicker,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
  Skeleton,
  Switch,
  toast,
} from "@/web/components/ui";
import { CoverMedia } from "@/web/components/CoverMedia";
import { cn } from "@/web/lib/utils";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import {
  WorkLookupPicker,
  type SingleStreamProgressInput,
  type WorkLookupPickerSelection,
} from "@/web/pages/admin/WorkLookupPicker";
import {
  STREAM_STATUS_META,
  VIDEO_AVAILABILITY_META,
  WORK_ANCHOR_LEVEL_META,
  buildWorkAnchorUrl,
  extractErrorMessage,
  formatDurationPadded,
  formatDurationVerbosePadded,
  formatWorkAnchorSummary,
  getTodayBeijingDate,
  getWorkCategoryLabel,
  isAbortError,
  parseDurationFields,
  parseTimecodeToSeconds,
  splitDurationSec,
} from "@/web/pages/admin/adminUtils";

const STATUS_TABS: readonly { value: StreamStatus; label: string }[] = [
  { value: "draft", label: "待审草稿" },
  { value: "published", label: "已发布" },
  { value: "archived", label: "已归档" },
];

const MAX_DANMAKUS_BATCH = 50;

const INBOX_GRID_COLS =
  "lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1.05fr)_auto] lg:items-start lg:gap-4";

function getStatusDotClass(status: StreamStatus): string {
  if (status === "published") return "bg-status-ok";
  if (status === "draft") return "bg-status-warn";
  return "bg-ink-muted";
}

function formatCompactWorkProgress(
  episodeEnd: number | null,
  progressNote: string | null,
): string | null {
  const note = progressNote?.trim() || null;
  if (episodeEnd !== null && note) {
    return `EP ${episodeEnd} · ${note}`;
  }
  if (episodeEnd !== null) {
    return `EP ${episodeEnd}`;
  }
  return note;
}

function formatVideoCompactAnchorText(
  video: StreamVideoDto,
  linkedWorks: StreamWorkDto[],
): string {
  if (linkedWorks.length === 0) return "未关联作品";
  const configured = linkedWorks
    .map((link) => video.workAnchors[link.workId])
    .filter((anchor): anchor is WorkAnchor => Boolean(anchor && anchor.level !== 4));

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

interface WorkProgressDraft {
  episodeEnd: string;
  progressNote: string;
}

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

// ============================================================================
// DurationFields (Compact Hours + Minutes dual input)
// ============================================================================

interface DurationFieldsProps {
  idPrefix: string;
  hours: string;
  minutes: string;
  onHoursChange: (value: string) => void;
  onMinutesChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
  size?: "default" | "sm";
}

function DurationFields({
  idPrefix,
  hours,
  minutes,
  onHoursChange,
  onMinutesChange,
  disabled = false,
  error,
  size = "default",
}: DurationFieldsProps) {
  const isInvalid = Boolean(error);

  return (
    <div className="space-y-1">
      <div
        className={cn(
          "flex w-full items-center rounded-md border bg-surface shadow-card transition-[border-color,box-shadow] duration-150 ease-out",
          "focus-within:border-line-strong focus-within:ring-2 focus-within:ring-accent/15",
          size === "sm" ? "h-7" : "h-8",
          isInvalid
            ? "border-status-danger focus-within:border-status-danger focus-within:ring-status-danger/20"
            : "border-line hover:border-line-strong",
          disabled && "bg-surface-muted opacity-55",
        )}
      >
        <input
          id={`${idPrefix}-hours`}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={2}
          disabled={disabled}
          aria-label="直播时长（小时）"
          aria-invalid={isInvalid}
          placeholder="0"
          value={hours}
          onChange={(e) =>
            onHoursChange(e.target.value.replace(/\D/g, "").slice(0, 2))
          }
          className={cn(
            "h-full w-full min-w-0 flex-1 bg-transparent px-2 text-center font-mono tabular-nums text-ink placeholder:text-ink-muted focus:outline-none disabled:cursor-not-allowed",
            size === "sm" ? "text-xs" : "text-base sm:text-[13px]",
          )}
        />
        <span
          aria-hidden="true"
          className="shrink-0 pr-2 text-xs text-ink-muted select-none"
        >
          时
        </span>
        <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-line" />
        <input
          id={`${idPrefix}-minutes`}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={2}
          disabled={disabled}
          aria-label="直播时长（分钟）"
          aria-invalid={isInvalid}
          placeholder="00"
          value={minutes}
          onChange={(e) =>
            onMinutesChange(e.target.value.replace(/\D/g, "").slice(0, 2))
          }
          className={cn(
            "h-full w-full min-w-0 flex-1 bg-transparent px-2 text-center font-mono tabular-nums text-ink placeholder:text-ink-muted focus:outline-none disabled:cursor-not-allowed",
            size === "sm" ? "text-xs" : "text-base sm:text-[13px]",
          )}
        />
        <span
          aria-hidden="true"
          className="shrink-0 pr-2 text-xs text-ink-muted select-none"
        >
          分
        </span>
      </div>
      {error ? <p className="text-xs text-status-danger">{error}</p> : null}
    </div>
  );
}

// ============================================================================
// Compact 2-Line Video Source Row (Right Column in Edit Stream Dialog)
// ============================================================================

interface StreamVideoRowProps {
  streamId: string;
  video: StreamVideoDto;
  linkedWorks: StreamWorkDto[];
  onVideoUpdated: (video: StreamVideoDto) => void;
  onRequestDeleteVideo: (video: StreamVideoDto) => void;
}

function StreamVideoRow({
  streamId,
  video,
  linkedWorks,
  onVideoUpdated,
  onRequestDeleteVideo,
}: StreamVideoRowProps) {
  const [syncing, setSyncing] = useState(false);
  const [togglingAvail, setTogglingAvail] = useState(false);
  const [anchorPopoverOpen, setAnchorPopoverOpen] = useState(false);
  const [savingAnchorWorkId, setSavingAnchorWorkId] = useState<string | null>(
    null,
  );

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

  const handleSync = async () => {
    setSyncing(true);
    try {
      const updated = await syncStreamVideo(streamId, video.id);
      onVideoUpdated(updated);
      toast.success(
        updated.availability === "broken"
          ? `录播 ${updated.bvid} 在 B 站已不可访问，已标记为失效`
          : `已同步刷新录播 ${updated.bvid} 的元信息与分 P`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleAvailability = async () => {
    const next = video.availability === "active" ? "broken" : "active";
    setTogglingAvail(true);
    try {
      const updated = await updateStreamVideo(streamId, video.id, {
        availability: next,
      });
      onVideoUpdated(updated);
      toast.success(
        `已将 ${updated.bvid} 标记为「${VIDEO_AVAILABILITY_META[next].label}」`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setTogglingAvail(false);
    }
  };

  const handleSaveAnchor = async (workId: string, workTitle: string) => {
    const draft = anchorDrafts[workId] ?? anchorToDraft(null);
    let nextAnchor: WorkAnchor = { level: draft.level };

    if (draft.level === 2 || draft.level === 3) {
      const parsedPage = Number(draft.page.trim() || "1");
      if (!Number.isSafeInteger(parsedPage) || parsedPage < 1) {
        toast.error(`《${workTitle}》的落点分 P 需为正整数`);
        return;
      }
      nextAnchor = { ...nextAnchor, page: parsedPage };
    }

    if (draft.level === 3) {
      const parsedSec = parseTimecodeToSeconds(draft.timecode);
      if (parsedSec === null) {
        toast.error(
          `《${workTitle}》的时间点格式无效，请输入 MM:SS、HH:MM:SS 或纯秒数`,
        );
        return;
      }
      nextAnchor = { ...nextAnchor, startSec: parsedSec };
    }

    setSavingAnchorWorkId(workId);
    try {
      const updated = await updateStreamVideo(streamId, video.id, {
        workAnchors: {
          ...video.workAnchors,
          [workId]: nextAnchor,
        },
      });
      onVideoUpdated(updated);
      toast.success(
        `已保存《${workTitle}》落点（${formatWorkAnchorSummary(nextAnchor)}）`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingAnchorWorkId(null);
    }
  };

  const isBroken = video.availability === "broken";
  const isBusy = syncing || togglingAvail;
  const compactAnchorSummary = formatVideoCompactAnchorText(video, linkedWorks);

  return (
    <div className="py-2.5 first:pt-0 last:pb-0 space-y-1 min-w-0">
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
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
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
            <DropdownMenuItem onSelect={() => void handleSync()}>
              <RefreshCw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              同步刷新
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void handleToggleAvailability()}>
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
              onSelect={() => onRequestDeleteVideo(video)}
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
          <Popover
            open={anchorPopoverOpen}
            onOpenChange={setAnchorPopoverOpen}
          >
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
                  <p className="text-[11px] text-ink-muted truncate">
                    {video.uploaderName} · {video.pages.length || 1}P
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="关闭落点面板"
                  onClick={() => setAnchorPopoverOpen(false)}
                  className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                >
                  <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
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
                            void handleSaveAnchor(link.workId, link.work.title)
                          }
                          className="h-7 px-2 text-xs ml-auto"
                        >
                          {isSavingThis ? (
                            <Loader2
                              className="size-3 animate-spin"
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

// ============================================================================
// Dialog 1: Batch Import from Danmakus + Collapsible Manual Fallback
// ============================================================================

interface ManualDraftErrors {
  title?: string;
  streamDate?: string;
  startTime?: string;
  duration?: string;
}

interface DanmakusImportDialogProps {
  open: boolean;
  onClose: () => void;
  onImported: () => Promise<void> | void;
}

function DanmakusImportDialog({
  open,
  onClose,
  onImported,
}: DanmakusImportDialogProps) {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [onlyUnimported, setOnlyUnimported] = useState(false);

  const [lives, setLives] = useState<DanmakusLiveDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedMap, setSelectedMap] = useState<Map<string, DanmakusLiveDto>>(
    () => new Map(),
  );
  const [importing, setImporting] = useState(false);

  const [manualOpen, setManualOpen] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualDate, setManualDate] = useState(() => getTodayBeijingDate());
  const [manualStartTime, setManualStartTime] = useState("");
  const [manualHours, setManualHours] = useState("");
  const [manualMinutes, setManualMinutes] = useState("");
  const [manualErrors, setManualErrors] = useState<ManualDraftErrors>({});
  const [creatingManual, setCreatingManual] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const fetchLives = useCallback(async (queryText: string, refresh = false) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setLoadError(null);
    try {
      const items = await listDanmakusLives(
        {
          q: queryText || undefined,
          limit: MAX_DANMAKUS_BATCH,
          refresh: refresh || undefined,
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setLives(items);
      }
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      return;
    }

    setSearchInput("");
    setDebouncedQuery("");
    setOnlyUnimported(false);
    setLives([]);
    setLoadError(null);
    setSelectedMap(new Map());
    setImporting(false);

    setManualOpen(false);
    setManualTitle("");
    setManualDate(getTodayBeijingDate());
    setManualStartTime("");
    setManualHours("");
    setManualMinutes("");
    setManualErrors({});
    setCreatingManual(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [open, searchInput]);

  useEffect(() => {
    if (!open) return;
    void fetchLives(debouncedQuery, false);
    return () => {
      abortRef.current?.abort();
    };
  }, [open, debouncedQuery, fetchLives]);

  const visibleLives = useMemo(
    () =>
      onlyUnimported
        ? lives.filter((item) => item.existingStreamId === null)
        : lives,
    [lives, onlyUnimported],
  );

  const selectableVisibleLives = useMemo(
    () => visibleLives.filter((item) => item.existingStreamId === null),
    [visibleLives],
  );

  const allVisibleSelected =
    selectableVisibleLives.length > 0 &&
    selectableVisibleLives.every((item) => selectedMap.has(item.liveId));

  const toggleLive = (live: DanmakusLiveDto) => {
    if (live.existingStreamId !== null) return;
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(live.liveId)) {
        next.delete(live.liveId);
      } else {
        if (next.size >= MAX_DANMAKUS_BATCH) {
          toast.error(`单次最多导入 ${MAX_DANMAKUS_BATCH} 场`);
          return prev;
        }
        next.set(live.liveId, live);
      }
      return next;
    });
  };

  const toggleAllVisible = () => {
    if (selectableVisibleLives.length === 0) return;
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (allVisibleSelected) {
        for (const item of selectableVisibleLives) {
          next.delete(item.liveId);
        }
      } else {
        for (const item of selectableVisibleLives) {
          if (next.size >= MAX_DANMAKUS_BATCH) break;
          next.set(item.liveId, item);
        }
      }
      return next;
    });
  };

  const handleBatchImport = async () => {
    const selectedItems = Array.from(selectedMap.values());
    if (selectedItems.length === 0) return;

    setImporting(true);
    try {
      const res = await batchImportDanmakusStreams(
        selectedItems.map((live) => ({
          externalLiveId: live.liveId,
          title: live.title.trim() || `${live.streamDate} 直播`,
          streamDate: live.streamDate,
          startTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(live.startTime)
            ? live.startTime
            : null,
          durationSec:
            Number.isFinite(live.durationSec) && live.durationSec >= 0
              ? Math.round(live.durationSec)
              : null,
        })),
      );
      const createdCount = res.created.length;
      const skippedCount = res.skippedLiveIds.length;

      if (createdCount > 0 && skippedCount > 0) {
        toast.success(
          `已导入 ${createdCount} 场待审草稿（跳过 ${skippedCount} 场已存在）`,
        );
      } else if (createdCount > 0) {
        toast.success(`已导入 ${createdCount} 场待审草稿`);
      } else {
        toast.success(`选中场次均已在档案库中（跳过 ${skippedCount} 场）`);
      }

      onClose();
      await onImported();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  const handleCreateManual = async (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: ManualDraftErrors = {};

    const trimmedTitle = manualTitle.trim();
    if (!trimmedTitle) {
      nextErrors.title = "请填写场次标题";
    }
    if (!manualDate) {
      nextErrors.streamDate = "请选择开播日期";
    }

    const trimmedTime = manualStartTime.trim();
    if (trimmedTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmedTime)) {
      nextErrors.startTime = "请使用 HH:MM 格式";
    }

    const parsedDuration = parseDurationFields(manualHours, manualMinutes);
    if (!parsedDuration.ok) {
      nextErrors.duration = parsedDuration.error;
    }

    if (Object.keys(nextErrors).length > 0) {
      setManualErrors(nextErrors);
      return;
    }

    setManualErrors({});
    setCreatingManual(true);
    try {
      const created = await createStream({
        title: trimmedTitle,
        streamDate: manualDate,
        startTime: trimmedTime || null,
        durationSec: parsedDuration.ok ? parsedDuration.durationSec : null,
        quickTags: [],
        status: "draft",
      });
      toast.success(`已创建骨架草稿「${created.title}」`);
      onClose();
      await onImported();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setCreatingManual(false);
    }
  };

  const selectedCount = selectedMap.size;
  const isBusy = importing || creatingManual;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isBusy) onClose();
      }}
    >
      <DialogContent size="lg" closeLabel="关闭导入弹窗">
        <DialogHeader>
          <DialogTitle>
            {manualOpen ? "手动创建场次草稿" : "从 Danmakus 导入场次"}
          </DialogTitle>
          <DialogDescription>
            {manualOpen
              ? "手动填写直播标题与开播时间，创建一条待审骨架草稿。"
              : "勾选近期或历史直播记录一键建档为待审草稿，已入库场次自动去重。"}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {manualOpen ? (
            <div className="space-y-4">
              <div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setManualOpen(false)}
                  className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer transition-colors disabled:opacity-50"
                >
                  <ArrowLeft
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>
                    返回 Danmakus 列表
                    {selectedCount > 0 ? `（已选 ${selectedCount} 场）` : ""}
                  </span>
                </button>
              </div>

              <form
                id="manual-create-stream-form"
                onSubmit={handleCreateManual}
                noValidate
                className="space-y-3.5"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-draft-title"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    场次标题 *
                  </label>
                  <Input
                    id="manual-draft-title"
                    autoFocus
                    aria-invalid={Boolean(manualErrors.title)}
                    value={manualTitle}
                    disabled={isBusy}
                    onChange={(e) => {
                      setManualTitle(e.target.value);
                      if (manualErrors.title) {
                        setManualErrors((prev) => ({
                          ...prev,
                          title: undefined,
                        }));
                      }
                    }}
                    placeholder="输入直播场次标题"
                    className="font-medium"
                  />
                  {manualErrors.title ? (
                    <p className="text-xs text-status-danger">
                      {manualErrors.title}
                    </p>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                  <div className="sm:col-span-5 space-y-1.5">
                    <label
                      htmlFor="manual-draft-date"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      开播日期 *
                    </label>
                    <DatePicker
                      id="manual-draft-date"
                      disabled={isBusy}
                      aria-invalid={Boolean(manualErrors.streamDate)}
                      value={manualDate}
                      onChange={(nextDate) => {
                        setManualDate(nextDate);
                        if (manualErrors.streamDate) {
                          setManualErrors((prev) => ({
                            ...prev,
                            streamDate: undefined,
                          }));
                        }
                      }}
                      className="font-mono"
                    />
                    {manualErrors.streamDate ? (
                      <p className="text-xs text-status-danger">
                        {manualErrors.streamDate}
                      </p>
                    ) : null}
                  </div>

                  <div className="sm:col-span-3 space-y-1.5">
                    <label
                      htmlFor="manual-draft-time"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      开播时刻
                    </label>
                    <Input
                      id="manual-draft-time"
                      placeholder="19:00"
                      disabled={isBusy}
                      aria-invalid={Boolean(manualErrors.startTime)}
                      value={manualStartTime}
                      onChange={(e) => {
                        setManualStartTime(e.target.value);
                        if (manualErrors.startTime) {
                          setManualErrors((prev) => ({
                            ...prev,
                            startTime: undefined,
                          }));
                        }
                      }}
                      className="font-mono tabular-nums"
                    />
                    {manualErrors.startTime ? (
                      <p className="text-xs text-status-danger">
                        {manualErrors.startTime}
                      </p>
                    ) : null}
                  </div>

                  <div className="sm:col-span-4 space-y-1.5">
                    <label
                      htmlFor="manual-draft-dur-hours"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      直播时长
                    </label>
                    <DurationFields
                      idPrefix="manual-draft-dur"
                      hours={manualHours}
                      minutes={manualMinutes}
                      disabled={isBusy}
                      error={manualErrors.duration}
                      onHoursChange={(val) => {
                        setManualHours(val);
                        if (manualErrors.duration) {
                          setManualErrors((prev) => ({
                            ...prev,
                            duration: undefined,
                          }));
                        }
                      }}
                      onMinutesChange={(val) => {
                        setManualMinutes(val);
                        if (manualErrors.duration) {
                          setManualErrors((prev) => ({
                            ...prev,
                            duration: undefined,
                          }));
                        }
                      }}
                    />
                  </div>
                </div>
              </form>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    autoFocus
                    aria-label="按标题或日期搜索 Danmakus 场次"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setDebouncedQuery(searchInput.trim());
                      }
                    }}
                    placeholder="搜标题或历史日期（如 2024-06）..."
                    className="pl-8 pr-7"
                  />
                  {searchInput ? (
                    <button
                      type="button"
                      aria-label="清空搜索词"
                      onClick={() => {
                        setSearchInput("");
                        setDebouncedQuery("");
                      }}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded-md text-ink-muted hover:text-ink cursor-pointer"
                    >
                      <X
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  ) : null}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                    <Switch
                      checked={onlyUnimported}
                      onCheckedChange={setOnlyUnimported}
                      aria-label="只看未入库场次"
                    />
                    <span>只看未入库</span>
                  </label>

                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="强制刷新 Danmakus 场次列表"
                    disabled={loading || isBusy}
                    onClick={() => void fetchLives(searchInput.trim(), true)}
                  >
                    <RefreshCw
                      className={cn("size-3.5", loading && "animate-spin")}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </Button>
                </div>
              </div>

              <div className="rounded-md border border-line bg-surface overflow-hidden">
                {!loading && !loadError && selectableVisibleLives.length > 0 ? (
                  <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-muted/45 px-3 py-2">
                    <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none tabular-nums">
                      <Checkbox
                        checked={allVisibleSelected}
                        disabled={isBusy}
                        onCheckedChange={toggleAllVisible}
                      />
                      <span>
                        全选当前未入库（{selectableVisibleLives.length} 场）
                      </span>
                    </label>
                    <span className="text-xs font-mono tabular-nums text-ink-muted">
                      共 {visibleLives.length} 条
                    </span>
                  </div>
                ) : null}

                <div className="max-h-72 overflow-y-auto divide-y divide-line">
                  {loading ? (
                    <div className="p-3 space-y-2.5">
                      {Array.from({ length: 5 }).map((_, idx) => (
                        <div
                          key={idx}
                          className="flex items-center gap-3 py-1"
                        >
                          <Skeleton className="size-4 rounded-[4px] shrink-0" />
                          <Skeleton className="h-4 w-36 shrink-0" />
                          <Skeleton className="h-4 flex-1" />
                        </div>
                      ))}
                    </div>
                  ) : loadError ? (
                    <div className="px-4 py-8 text-center space-y-2.5">
                      <AlertCircle
                        className="mx-auto size-5 text-status-danger"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <p className="text-xs text-ink-secondary">{loadError}</p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void fetchLives(searchInput.trim(), true)}
                      >
                        重试
                      </Button>
                    </div>
                  ) : visibleLives.length === 0 ? (
                    <div className="px-4 py-8 text-center">
                      <p className="text-xs text-ink-muted">
                        {onlyUnimported && lives.length > 0
                          ? "当前列表中的 Danmakus 场次均已入库。"
                          : "暂无匹配的 Danmakus 直播记录。"}
                      </p>
                    </div>
                  ) : (
                    visibleLives.map((live) => {
                      const isImported = live.existingStreamId !== null;
                      const isChecked = selectedMap.has(live.liveId);
                      const durPadded = formatDurationPadded(live.durationSec);

                      return (
                        <div
                          key={live.liveId}
                          role="checkbox"
                          aria-checked={isChecked}
                          aria-disabled={isImported}
                          tabIndex={isImported ? -1 : 0}
                          onClick={() => {
                            if (!isImported && !isBusy) toggleLive(live);
                          }}
                          onKeyDown={(e) => {
                            if (
                              !isImported &&
                              !isBusy &&
                              (e.key === " " || e.key === "Enter")
                            ) {
                              e.preventDefault();
                              toggleLive(live);
                            }
                          }}
                          className={cn(
                            "flex items-center gap-3 px-3 py-2 transition-colors duration-150 min-w-0",
                            "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                            isImported
                              ? "cursor-not-allowed bg-surface-muted/35 opacity-60"
                              : isChecked
                                ? "cursor-pointer bg-accent-soft/75"
                                : "cursor-pointer hover:bg-surface-muted/50",
                          )}
                        >
                          <Checkbox
                            checked={isChecked}
                            disabled={isImported || isBusy}
                            tabIndex={-1}
                            aria-hidden="true"
                            onClick={(e) => e.stopPropagation()}
                            onCheckedChange={() => {
                              if (!isImported && !isBusy) toggleLive(live);
                            }}
                          />

                          <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2.5">
                            <span className="shrink-0 font-mono tabular-nums text-xs text-ink-secondary">
                              {live.streamDate} {live.startTime}
                              {durPadded ? ` · ${durPadded}` : ""}
                            </span>
                            <span className="truncate text-[13px] font-medium text-ink">
                              {live.title}
                            </span>
                          </div>

                          {isImported ? (
                            <Badge variant="default" className="shrink-0">
                              已入库
                            </Badge>
                          ) : null}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="border-t border-line pt-3">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setManualOpen(true)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer transition-colors disabled:opacity-50"
                >
                  <ChevronRight
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>Danmakus 未收录？手动创建一场</span>
                </button>
              </div>
            </>
          )}
        </DialogBody>

        {manualOpen ? (
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              disabled={isBusy}
              onClick={onClose}
            >
              取消
            </Button>
            <Button
              type="submit"
              size="sm"
              form="manual-create-stream-form"
              disabled={isBusy}
            >
              {creatingManual ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              创建骨架草稿
            </Button>
          </DialogFooter>
        ) : (
          <DialogFooter className="justify-between">
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-ink-secondary">
              <span>已选 {selectedCount} 场</span>
              {selectedCount > 0 ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setSelectedMap(new Map())}
                  className="text-ink-muted hover:text-ink underline-offset-2 hover:underline cursor-pointer disabled:opacity-50"
                >
                  清空
                </button>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={isBusy}
                onClick={onClose}
              >
                取消
              </Button>
              <Button
                size="sm"
                disabled={selectedCount === 0 || isBusy}
                onClick={() => void handleBatchImport()}
              >
                {importing ? (
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : null}
                导入选中场次（{selectedCount}）
              </Button>
            </div>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// Dialog 2: Notion-Style Wide 2-Column Edit Stream Dialog
// ============================================================================

interface EditStreamDialogProps {
  stream: StreamDetailDto | null;
  quickTagOptions: string[];
  allWorks: WorkDto[];
  onClose: () => void;
  onStreamReplaced: (updated: StreamDetailDto) => void;
  onStreamStatusChanged: (
    updated: StreamDetailDto,
    closeAfter: boolean,
  ) => void;
  onRequestDeleteStream: (stream: StreamDetailDto) => void;
  onRequestDeleteVideo: (streamId: string, video: StreamVideoDto) => void;
  onOpenExternalWorkPicker: (
    stream: StreamDetailDto,
    initialQuery?: string,
  ) => void;
}

function EditStreamDialog({
  stream,
  quickTagOptions,
  allWorks,
  onClose,
  onStreamReplaced,
  onStreamStatusChanged,
  onRequestDeleteStream,
  onRequestDeleteVideo,
  onOpenExternalWorkPicker,
}: EditStreamDialogProps) {
  // 标题静默输入
  const [title, setTitle] = useState("");
  const [savingTitle, setSavingTitle] = useState(false);

  // 时间编辑 Popover
  const [timePopoverOpen, setTimePopoverOpen] = useState(false);
  const [streamDate, setStreamDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [durationHours, setDurationHours] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("");
  const [timeErrors, setTimeErrors] = useState<{
    streamDate?: string;
    startTime?: string;
    duration?: string;
  }>({});
  const [savingTime, setSavingTime] = useState(false);

  // 快捷标签
  const [togglingTag, setTogglingTag] = useState<string | null>(null);

  // 左栏 · 关联作品静默编辑 & 统一搜索栏
  const [workDrafts, setWorkDrafts] = useState<
    Record<string, WorkProgressDraft>
  >({});
  const [busyWorkId, setBusyWorkId] = useState<string | null>(null);
  const [workSearchInput, setWorkSearchInput] = useState("");
  const [workSearchFocused, setWorkSearchFocused] = useState(false);
  const [linkingWorkId, setLinkingWorkId] = useState<string | null>(null);

  // 右栏 · 补挂 BV Popover
  const [bvidPopoverOpen, setBvidPopoverOpen] = useState(false);
  const [bvidInput, setBvidInput] = useState("");
  const [bvidError, setBvidError] = useState<string | null>(null);
  const [addingVideo, setAddingVideo] = useState(false);

  // 状态流转
  const [statusBusy, setStatusBusy] = useState<StreamStatus | null>(null);

  const prevStreamIdRef = useRef<string | null>(null);
  const savingWorkIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!stream) {
      prevStreamIdRef.current = null;
      return;
    }

    const isSwitchedStream = prevStreamIdRef.current !== stream.id;
    prevStreamIdRef.current = stream.id;

    const split = splitDurationSec(stream.durationSec);
    setTitle(stream.title);
    setStreamDate(stream.streamDate);
    setStartTime(stream.startTime ?? "");
    setDurationHours(split.hours);
    setDurationMinutes(split.minutes);
    setTimeErrors({});

    if (isSwitchedStream) {
      setTimePopoverOpen(false);
      setWorkSearchInput("");
      setWorkSearchFocused(false);
      setBvidPopoverOpen(false);
      setBvidInput("");
      setBvidError(null);
    }
  }, [stream]);

  useEffect(() => {
    if (!stream) return;
    setWorkDrafts(
      Object.fromEntries(
        stream.works.map((w) => [
          w.workId,
          {
            episodeEnd: w.episodeEnd !== null ? String(w.episodeEnd) : "",
            progressNote: w.progressNote ?? "",
          },
        ]),
      ),
    );
  }, [stream]);

  const mergedTagOptions = useMemo(() => {
    const set = new Set<string>(quickTagOptions);
    if (stream) {
      for (const tag of stream.quickTags) set.add(tag);
    }
    return Array.from(set);
  }, [quickTagOptions, stream]);

  const linkedWorkIds = useMemo(
    () => new Set(stream?.works.map((w) => w.workId) ?? []),
    [stream],
  );

  const trimmedWorkQuery = workSearchInput.trim();

  const localWorkSuggestions = useMemo(() => {
    const q = trimmedWorkQuery.toLowerCase();
    if (!q) return [];
    return allWorks
      .filter((w) => {
        if (linkedWorkIds.has(w.id)) return false;
        return (
          w.title.toLowerCase().includes(q) ||
          w.aliases.some((a) => a.toLowerCase().includes(q)) ||
          w.slug.toLowerCase().includes(q)
        );
      })
      .slice(0, 6);
  }, [allWorks, linkedWorkIds, trimmedWorkQuery]);

  // 静默标题保存（回车或失焦触发）
  const commitTitle = async () => {
    if (!stream || savingTitle) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setTitle(stream.title);
      toast.error("场次标题不能为空");
      return;
    }
    if (trimmed === stream.title) return;

    setSavingTitle(true);
    try {
      const updated = await updateStream(stream.id, { title: trimmed });
      onStreamReplaced(updated);
      toast.success("已保存场次标题");
    } catch (err) {
      setTitle(stream.title);
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingTitle(false);
    }
  };

  // Popover 内保存时间与时长
  const handleSaveTime = async (e: FormEvent) => {
    e.preventDefault();
    if (!stream) return;

    const errors: {
      streamDate?: string;
      startTime?: string;
      duration?: string;
    } = {};

    if (!streamDate) errors.streamDate = "请选择开播日期";

    const trimmedTime = startTime.trim();
    if (trimmedTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmedTime)) {
      errors.startTime = "请使用 HH:MM 格式";
    }

    const parsedDur = parseDurationFields(durationHours, durationMinutes);
    if (!parsedDur.ok) {
      errors.duration = parsedDur.error;
    }

    if (Object.keys(errors).length > 0) {
      setTimeErrors(errors);
      return;
    }

    setTimeErrors({});
    setSavingTime(true);
    try {
      const updated = await updateStream(stream.id, {
        streamDate,
        startTime: trimmedTime || null,
        durationSec: parsedDur.ok ? parsedDur.durationSec : null,
      });
      onStreamReplaced(updated);
      setTimePopoverOpen(false);
      toast.success("已更新开播时间与时长");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingTime(false);
    }
  };

  const handleToggleQuickTag = async (tag: string) => {
    if (!stream) return;
    const exists = stream.quickTags.includes(tag);
    const nextTags = exists
      ? stream.quickTags.filter((item) => item !== tag)
      : [...stream.quickTags, tag];
    setTogglingTag(tag);
    try {
      const updated = await updateStream(stream.id, { quickTags: nextTags });
      onStreamReplaced(updated);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setTogglingTag(null);
    }
  };

  const handleQuickLinkWork = async (work: WorkDto) => {
    if (!stream) return;
    setLinkingWorkId(work.id);
    try {
      const link = await upsertStreamWork(stream.id, work.id, {});
      onStreamReplaced({
        ...stream,
        works: [...stream.works, link],
      });
      setWorkSearchInput("");
      setWorkSearchFocused(false);
      toast.success(`已关联《${work.title}》`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setLinkingWorkId(null);
    }
  };

  // 静默进度保存（集数或备注回车 / 失焦触发）
  const commitWorkProgress = async (link: StreamWorkDto) => {
    if (!stream || savingWorkIdsRef.current.has(link.workId)) return;
    const draft = workDrafts[link.workId] ?? {
      episodeEnd: "",
      progressNote: "",
    };

    const savedEpStr = link.episodeEnd !== null ? String(link.episodeEnd) : "";
    const savedNoteStr = link.progressNote ?? "";
    if (
      draft.episodeEnd.trim() === savedEpStr &&
      draft.progressNote.trim() === savedNoteStr
    ) {
      return;
    }

    let episodeEnd: number | null = null;
    if (draft.episodeEnd.trim()) {
      const parsed = Number(draft.episodeEnd.trim());
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        toast.error(`《${link.work.title}》集数需为正整数`);
        setWorkDrafts((prev) => ({
          ...prev,
          [link.workId]: {
            episodeEnd: savedEpStr,
            progressNote: draft.progressNote,
          },
        }));
        return;
      }
      episodeEnd = parsed;
    }

    savingWorkIdsRef.current.add(link.workId);
    setBusyWorkId(link.workId);
    try {
      const updated = await upsertStreamWork(stream.id, link.workId, {
        episodeEnd,
        progressNote: draft.progressNote.trim() || null,
        syncCurrentEpisode: true,
      });
      onStreamReplaced({
        ...stream,
        works: stream.works.map((w) =>
          w.workId === link.workId ? updated : w,
        ),
      });
      toast.success(`已更新《${link.work.title}》进度`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      savingWorkIdsRef.current.delete(link.workId);
      setBusyWorkId(null);
    }
  };

  const handleRemoveWork = async (link: StreamWorkDto) => {
    if (!stream) return;
    setBusyWorkId(link.workId);
    try {
      await removeStreamWork(stream.id, link.workId);
      onStreamReplaced({
        ...stream,
        works: stream.works.filter((w) => w.workId !== link.workId),
      });
      toast.success(`已移除《${link.work.title}》关联`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setBusyWorkId(null);
    }
  };

  const handleAddVideo = async (e: FormEvent) => {
    e.preventDefault();
    if (!stream) return;
    const bvid = normalizeBvid(bvidInput);
    if (!bvid) {
      setBvidError("请输入有效的 BV 号（如 BV1xx411c7mD）或 B 站视频链接");
      return;
    }
    setBvidError(null);
    setAddingVideo(true);
    try {
      const created = await addStreamVideo(stream.id, { bvid });
      onStreamReplaced({
        ...stream,
        videos: [created, ...stream.videos],
      });
      setBvidInput("");
      setBvidPopoverOpen(false);
      toast.success(`已补挂录播 ${created.bvid}（${created.uploaderName}）`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setAddingVideo(false);
    }
  };

  const handleChangeStatus = async (
    nextStatus: StreamStatus,
    closeAfter = false,
  ) => {
    if (!stream || stream.status === nextStatus) return;
    setStatusBusy(nextStatus);
    try {
      const updated = await updateStreamStatus(stream.id, nextStatus);
      onStreamStatusChanged(updated, closeAfter);
      toast.success(
        `已将「${updated.title}」切换为「${STREAM_STATUS_META[nextStatus].label}」`,
      );
      if (closeAfter) {
        onClose();
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setStatusBusy(null);
    }
  };

  const statusMeta = stream ? STREAM_STATUS_META[stream.status] : null;
  const compactDuration = stream
    ? formatDurationPadded(stream.durationSec)
    : null;
  const showWorkResults = Boolean(trimmedWorkQuery || workSearchFocused);

  return (
    <Dialog
      open={Boolean(stream)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !savingTitle && !savingTime && !addingVideo && !statusBusy) {
          onClose();
        }
      }}
    >
      <DialogContent size="3xl" closeLabel="关闭编辑场次弹窗">
        {stream && statusMeta ? (
          <>
            <DialogTitle className="sr-only">
              编辑场次：{stream.title}
            </DialogTitle>
            <DialogDescription className="sr-only">
              编辑场次标题、状态、开播时间、关联作品与录播源。
            </DialogDescription>

            {/* 顶部 Header：静默大字标题 + 紧凑属性栏 */}
            <div className="shrink-0 border-b border-line bg-surface px-5 pt-4 pb-3.5 pr-12 sm:px-6 sm:pt-5 sm:pb-4 sm:pr-14 space-y-2">
              <div className="flex items-center gap-2 min-w-0">
                <input
                  type="text"
                  aria-label="场次标题"
                  value={title}
                  disabled={savingTitle}
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={() => void commitTitle()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    } else if (e.key === "Escape") {
                      setTitle(stream.title);
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="输入场次标题..."
                  className={cn(
                    "w-full min-w-0 rounded-md border border-transparent bg-transparent px-1.5 -mx-1.5 py-0.5",
                    "text-lg sm:text-xl font-semibold tracking-tight text-ink placeholder:text-ink-muted",
                    "transition-[background-color,border-color] duration-150",
                    "hover:bg-surface-muted/70 focus:bg-surface focus:border-line-strong focus:outline-none",
                  )}
                />
                {savingTitle ? (
                  <Loader2
                    className="size-3.5 shrink-0 animate-spin text-ink-muted"
                    aria-hidden="true"
                  />
                ) : null}
              </div>

              {/* 紧凑属性栏：状态胶囊切换 + 只读时间属性(点击弹 Popover) + 可选 AI 依据 */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={Boolean(statusBusy)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-muted/60 px-2 py-0.5 text-xs font-medium text-ink hover:bg-surface-muted transition-colors cursor-pointer disabled:opacity-55"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-1.5 rounded-full shrink-0",
                          getStatusDotClass(stream.status),
                        )}
                      />
                      <span>{statusMeta.label}</span>
                      {statusBusy ? (
                        <Loader2
                          className="size-3 animate-spin text-ink-muted"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className="size-3 text-ink-muted"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-36">
                    {STATUS_TABS.map((tab) => (
                      <DropdownMenuItem
                        key={tab.value}
                        onSelect={() => void handleChangeStatus(tab.value, false)}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 rounded-full shrink-0",
                            getStatusDotClass(tab.value),
                          )}
                        />
                        <span className="flex-1">{tab.label}</span>
                        {stream.status === tab.value ? (
                          <Check
                            className="size-3.5 text-ink"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                        ) : null}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>

                <span aria-hidden="true" className="text-line-strong">
                  /
                </span>

                <Popover
                  open={timePopoverOpen}
                  onOpenChange={(nextOpen) => {
                    setTimePopoverOpen(nextOpen);
                    if (nextOpen && stream) {
                      const split = splitDurationSec(stream.durationSec);
                      setStreamDate(stream.streamDate);
                      setStartTime(stream.startTime ?? "");
                      setDurationHours(split.hours);
                      setDurationMinutes(split.minutes);
                      setTimeErrors({});
                    }
                  }}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="group inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono tabular-nums text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer"
                      title="点击修改开播时间与时长"
                    >
                      <span>{stream.streamDate}</span>
                      {stream.startTime ? (
                        <>
                          <span aria-hidden="true" className="text-ink-muted">
                            ·
                          </span>
                          <span>{stream.startTime}</span>
                        </>
                      ) : null}
                      {compactDuration ? (
                        <>
                          <span aria-hidden="true" className="text-ink-muted">
                            ·
                          </span>
                          <span>{compactDuration}</span>
                        </>
                      ) : null}
                      {stream.externalLiveId ? (
                        <span className="inline-flex items-center gap-1 rounded bg-surface-muted px-1.5 py-0 font-sans text-[11px] text-ink-muted">
                          <Radio
                            className="size-2.5"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          Danmakus
                        </span>
                      ) : null}
                      <Pencil
                        className="size-3 text-ink-muted opacity-0 group-hover:opacity-100 transition-opacity"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    sideOffset={6}
                    className="w-80 p-3.5"
                  >
                    <form
                      onSubmit={handleSaveTime}
                      noValidate
                      className="space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-ink">
                          修改开播时间与时长
                        </span>
                        <button
                          type="button"
                          aria-label="关闭时间编辑"
                          onClick={() => setTimePopoverOpen(false)}
                          className="inline-flex size-5 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                        >
                          <X
                            className="size-3.5"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </button>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="edit-stream-date"
                          className="block text-[11px] font-medium text-ink-secondary"
                        >
                          开播日期
                        </label>
                        <DatePicker
                          id="edit-stream-date"
                          modal={false}
                          size="sm"
                          value={streamDate}
                          aria-invalid={Boolean(timeErrors.streamDate)}
                          onChange={(nextDate) => {
                            setStreamDate(nextDate);
                            if (timeErrors.streamDate) {
                              setTimeErrors((prev) => ({
                                ...prev,
                                streamDate: undefined,
                              }));
                            }
                          }}
                          className="font-mono"
                        />
                        {timeErrors.streamDate ? (
                          <p className="text-[11px] text-status-danger">
                            {timeErrors.streamDate}
                          </p>
                        ) : null}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <label
                            htmlFor="edit-stream-time"
                            className="block text-[11px] font-medium text-ink-secondary"
                          >
                            开播时刻
                          </label>
                          <Input
                            id="edit-stream-time"
                            placeholder="19:00"
                            aria-invalid={Boolean(timeErrors.startTime)}
                            value={startTime}
                            onChange={(e) => {
                              setStartTime(e.target.value);
                              if (timeErrors.startTime) {
                                setTimeErrors((prev) => ({
                                  ...prev,
                                  startTime: undefined,
                                }));
                              }
                            }}
                            className="h-7 font-mono tabular-nums text-xs"
                          />
                          {timeErrors.startTime ? (
                            <p className="text-[11px] text-status-danger">
                              {timeErrors.startTime}
                            </p>
                          ) : null}
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor="edit-stream-dur-hours"
                            className="block text-[11px] font-medium text-ink-secondary"
                          >
                            直播时长
                          </label>
                          <DurationFields
                            idPrefix="edit-stream-dur"
                            size="sm"
                            hours={durationHours}
                            minutes={durationMinutes}
                            error={timeErrors.duration}
                            onHoursChange={(val) => {
                              setDurationHours(val);
                              if (timeErrors.duration) {
                                setTimeErrors((prev) => ({
                                  ...prev,
                                  duration: undefined,
                                }));
                              }
                            }}
                            onMinutesChange={(val) => {
                              setDurationMinutes(val);
                              if (timeErrors.duration) {
                                setTimeErrors((prev) => ({
                                  ...prev,
                                  duration: undefined,
                                }));
                              }
                            }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-1.5 pt-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={savingTime}
                          onClick={() => setTimePopoverOpen(false)}
                        >
                          取消
                        </Button>
                        <Button type="submit" size="sm" disabled={savingTime}>
                          {savingTime ? (
                            <Loader2
                              className="size-3 animate-spin"
                              aria-hidden="true"
                            />
                          ) : null}
                          保存时间
                        </Button>
                      </div>
                    </form>
                  </PopoverContent>
                </Popover>

                {stream.aiDraftJson ? (
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer"
                      >
                        <Sparkles
                          className="size-3"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>AI 依据</span>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-96 p-3 space-y-2">
                      <p className="text-xs font-semibold text-ink">
                        AI 草稿解析依据
                      </p>
                      <pre className="rounded-md bg-surface-muted p-2.5 text-[11px] font-mono text-ink-secondary overflow-x-auto max-h-52 whitespace-pre-wrap break-all">
                        {stream.aiDraftJson}
                      </pre>
                    </PopoverContent>
                  </Popover>
                ) : null}
              </div>
            </div>

            {/* 主体左右双栏（1px 细竖线分割，各自独立滚动） */}
            <div className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
              {/* 左栏 · 关联作品与快捷标签 */}
              <div className="min-w-0 p-5 sm:p-6 space-y-5 lg:overflow-y-auto">
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                      关联作品
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-ink-muted">
                      {stream.works.length}
                    </span>
                  </div>

                  {stream.works.length > 0 ? (
                    <div className="divide-y divide-line/70">
                      {stream.works.map((link) => {
                        const draft = workDrafts[link.workId] ?? {
                          episodeEnd: "",
                          progressNote: "",
                        };
                        const isBusy = busyWorkId === link.workId;

                        return (
                          <div
                            key={link.workId}
                            className="group py-2 first:pt-0 last:pb-0 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between min-w-0"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <CoverMedia
                                coverUrl={link.work.coverUrl}
                                posterUrl={link.work.posterUrl}
                                title={link.work.title}
                                className="w-11 shrink-0 rounded-[4px]"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span
                                    title={link.work.title}
                                    className="text-[13px] font-medium text-ink truncate"
                                  >
                                    {link.work.title}
                                  </span>
                                  <Badge className="shrink-0">
                                    {getWorkCategoryLabel(link.work.category)}
                                  </Badge>
                                </div>
                                <p className="text-[11px] font-mono tabular-nums text-ink-muted">
                                  总进度 {link.work.currentEpisode ?? 0}
                                  {link.work.totalEpisodes !== null
                                    ? ` / ${link.work.totalEpisodes}`
                                    : ""}
                                </p>
                              </div>
                            </div>

                            {/* 右侧静默内联输入：集数 + 简短备注（回车或失焦自动保存） */}
                            <div className="flex items-center gap-1 shrink-0 pl-13 sm:pl-0">
                              <div className="inline-flex items-center gap-0.5 text-xs text-ink-muted">
                                <span>第</span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  aria-label={`《${link.work.title}》本场看到第几集`}
                                  placeholder="—"
                                  value={draft.episodeEnd}
                                  disabled={isBusy}
                                  onChange={(e) =>
                                    setWorkDrafts((prev) => ({
                                      ...prev,
                                      [link.workId]: {
                                        ...draft,
                                        episodeEnd: e.target.value.replace(
                                          /\D/g,
                                          "",
                                        ),
                                      },
                                    }))
                                  }
                                  onBlur={() => void commitWorkProgress(link)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  className="h-6 w-10 rounded border border-transparent bg-transparent px-1 text-center font-mono tabular-nums text-xs text-ink placeholder:text-ink-muted/60 hover:bg-surface-muted focus:border-line-strong focus:bg-surface focus:outline-none transition-colors"
                                />
                                <span>集</span>
                              </div>

                              <input
                                type="text"
                                aria-label={`《${link.work.title}》本场简短备注`}
                                placeholder="备注..."
                                value={draft.progressNote}
                                disabled={isBusy}
                                onChange={(e) =>
                                  setWorkDrafts((prev) => ({
                                    ...prev,
                                    [link.workId]: {
                                      ...draft,
                                      progressNote: e.target.value,
                                    },
                                  }))
                                }
                                onBlur={() => void commitWorkProgress(link)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="h-6 w-24 sm:w-28 rounded border border-transparent bg-transparent px-1.5 text-xs text-ink-secondary placeholder:text-ink-muted/60 hover:bg-surface-muted focus:border-line-strong focus:bg-surface focus:text-ink focus:outline-none transition-colors"
                              />

                              <button
                                type="button"
                                disabled={isBusy}
                                aria-label={`移除关联作品《${link.work.title}》`}
                                title="移除关联"
                                onClick={() => void handleRemoveWork(link)}
                                className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:bg-status-danger-soft hover:text-status-danger transition-all cursor-pointer disabled:opacity-40"
                              >
                                {isBusy ? (
                                  <Loader2
                                    className="size-3 animate-spin"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <X
                                    className="size-3.5"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-ink-muted py-1">
                      暂未关联作品，可在下方搜索库内作品或直接去外部库检索新建。
                    </p>
                  )}

                  {/* 统一作品搜索栏（库内即时匹配 + 底部常驻外部库检索新建入口） */}
                  <div className="space-y-1.5 pt-1">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        aria-label="搜索库内或外部作品"
                        value={workSearchInput}
                        onFocus={() => setWorkSearchFocused(true)}
                        onBlur={() => {
                          window.setTimeout(
                            () => setWorkSearchFocused(false),
                            150,
                          );
                        }}
                        onChange={(e) => setWorkSearchInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            setWorkSearchInput("");
                            setWorkSearchFocused(false);
                          }
                        }}
                        placeholder="搜索作品关联（支持库内匹配或去外部库新建）..."
                        className="flex h-8 w-full rounded-md border border-transparent bg-surface-muted/75 pl-8 pr-7 text-base sm:text-[13px] text-ink placeholder:text-ink-muted transition-[background-color,border-color] duration-150 hover:bg-surface-muted focus:border-line-strong focus:bg-surface focus:outline-none"
                      />
                      {workSearchInput ? (
                        <button
                          type="button"
                          aria-label="清空作品搜索"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setWorkSearchInput("")}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded-md text-ink-muted hover:text-ink cursor-pointer"
                        >
                          <X
                            className="size-3"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </button>
                      ) : null}
                    </div>

                    {showWorkResults ? (
                      <div className="rounded-md border border-line bg-surface shadow-popover overflow-hidden">
                        {trimmedWorkQuery && localWorkSuggestions.length > 0 ? (
                          <div className="p-1 divide-y divide-line/50">
                            {localWorkSuggestions.map((work) => (
                              <button
                                key={work.id}
                                type="button"
                                disabled={linkingWorkId === work.id}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => void handleQuickLinkWork(work)}
                                className="w-full text-left px-2 py-1.5 rounded-[4px] hover:bg-surface-muted flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors"
                              >
                                <span className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-medium text-ink truncate">
                                    {work.title}
                                  </span>
                                  <Badge>
                                    {getWorkCategoryLabel(work.category)}
                                  </Badge>
                                </span>
                                <span className="text-ink-secondary shrink-0 inline-flex items-center gap-1">
                                  {linkingWorkId === work.id ? (
                                    <Loader2 className="size-3 animate-spin" />
                                  ) : (
                                    <Plus className="size-3" strokeWidth={2} />
                                  )}
                                  关联
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : trimmedWorkQuery ? (
                          <p className="px-3 py-2 text-xs text-ink-muted">
                            库内未找到「{trimmedWorkQuery}」
                          </p>
                        ) : null}

                        {/* 常驻底行：自动携带当前输入词跳转外部库检索 */}
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() =>
                            onOpenExternalWorkPicker(
                              stream,
                              trimmedWorkQuery || undefined,
                            )
                          }
                          className="w-full flex items-center justify-between gap-2 border-t border-line bg-surface-muted/45 px-3 py-2 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer"
                        >
                          <span className="truncate">
                            {trimmedWorkQuery
                              ? `没找到？用「${trimmedWorkQuery}」去外部库检索新建`
                              : "没找到？去外部库检索新建"}
                          </span>
                          <ArrowRight
                            className="size-3.5 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </section>

                {/* 快捷标签行 */}
                <section className="border-t border-line pt-4 space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    快捷标签
                  </h3>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {mergedTagOptions.map((tag) => {
                      const active = stream.quickTags.includes(tag);
                      const busy = togglingTag === tag;
                      return (
                        <button
                          key={tag}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleQuickTag(tag)}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium cursor-pointer transition-colors duration-150",
                            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                            active
                              ? "border-accent bg-accent text-accent-ink"
                              : "border-transparent bg-surface-muted/70 text-ink-secondary hover:bg-surface-muted hover:text-ink",
                          )}
                        >
                          {active ? (
                            <Check
                              className="size-3"
                              strokeWidth={2.25}
                              aria-hidden="true"
                            />
                          ) : null}
                          <span>{tag}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* 右栏 · 录播源（独立紧凑列） */}
              <div className="min-w-0 p-5 sm:p-6 space-y-3 border-t border-line lg:border-t-0 lg:border-l lg:overflow-y-auto">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                      录播源
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-ink-muted">
                      ({stream.videos.length})
                    </span>
                    {stream.clips.length > 0 ? (
                      <span className="text-[11px] font-mono tabular-nums text-ink-muted">
                        · 切片 {stream.clips.length}
                      </span>
                    ) : null}
                  </div>

                  <Popover
                    open={bvidPopoverOpen}
                    onOpenChange={(nextOpen) => {
                      setBvidPopoverOpen(nextOpen);
                      if (!nextOpen) setBvidError(null);
                    }}
                  >
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs text-ink-secondary hover:text-ink"
                      >
                        <Plus
                          className="size-3"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                        补挂 BV
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="end"
                      sideOffset={6}
                      className="w-72 p-3"
                    >
                      <form
                        onSubmit={handleAddVideo}
                        noValidate
                        className="space-y-2.5"
                      >
                        <p className="text-xs font-semibold text-ink">
                          补挂 B 站录播源
                        </p>
                        <Input
                          autoFocus
                          aria-label="贴入 BV 号或 B 站视频链接补挂录播"
                          aria-invalid={Boolean(bvidError)}
                          value={bvidInput}
                          onChange={(e) => {
                            setBvidInput(e.target.value);
                            if (bvidError) setBvidError(null);
                          }}
                          placeholder="贴入 BV 号或视频链接..."
                          className="h-8 font-mono text-xs"
                        />
                        {bvidError ? (
                          <p className="text-[11px] text-status-danger">
                            {bvidError}
                          </p>
                        ) : null}
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={addingVideo}
                            onClick={() => setBvidPopoverOpen(false)}
                          >
                            取消
                          </Button>
                          <Button
                            type="submit"
                            size="sm"
                            disabled={addingVideo || !bvidInput.trim()}
                          >
                            {addingVideo ? (
                              <Loader2
                                className="size-3 animate-spin"
                                aria-hidden="true"
                              />
                            ) : null}
                            确认挂载
                          </Button>
                        </div>
                      </form>
                    </PopoverContent>
                  </Popover>
                </div>

                {stream.videos.length === 0 ? (
                  <p className="text-xs text-ink-muted py-2">
                    本场暂无录播源，可点击右上角「+ 补挂 BV」添加。
                  </p>
                ) : (
                  <div className="divide-y divide-line">
                    {stream.videos.map((video) => (
                      <StreamVideoRow
                        key={video.id}
                        streamId={stream.id}
                        video={video}
                        linkedWorks={stream.works}
                        onVideoUpdated={(updatedVideo) =>
                          onStreamReplaced({
                            ...stream,
                            videos: stream.videos.map((v) =>
                              v.id === updatedVideo.id ? updatedVideo : v,
                            ),
                          })
                        }
                        onRequestDeleteVideo={(target) =>
                          onRequestDeleteVideo(stream.id, target)
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            <DialogFooter className="justify-between">
              <Button
                variant="ghost"
                size="sm"
                disabled={Boolean(statusBusy)}
                onClick={() => onRequestDeleteStream(stream)}
                className="text-status-danger hover:bg-status-danger-soft hover:text-status-danger"
              >
                <Trash2
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                删除场次
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={Boolean(statusBusy)}
                  onClick={onClose}
                >
                  关闭
                </Button>

                {stream.status === "draft" ? (
                  <Button
                    size="sm"
                    disabled={Boolean(statusBusy)}
                    onClick={() => void handleChangeStatus("published", true)}
                  >
                    {statusBusy === "published" ? (
                      <Loader2
                        className="size-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Check
                        className="size-3.5"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    )}
                    确认发布
                  </Button>
                ) : null}

                {stream.status === "published" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={Boolean(statusBusy)}
                    onClick={() => void handleChangeStatus("draft", false)}
                  >
                    {statusBusy === "draft" ? (
                      <Loader2
                        className="size-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <RotateCcw
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    退回草稿
                  </Button>
                ) : null}

                {stream.status === "archived" ? (
                  <Button
                    size="sm"
                    disabled={Boolean(statusBusy)}
                    onClick={() => void handleChangeStatus("published", true)}
                  >
                    {statusBusy === "published" ? (
                      <Loader2
                        className="size-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Check
                        className="size-3.5"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    )}
                    恢复发布
                  </Button>
                ) : null}
              </div>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// Notion Database Row (Main Inbox Table)
// ============================================================================

interface StreamSummaryRowProps {
  stream: StreamDetailDto;
  selected: boolean;
  statusBusy: boolean;
  onToggleSelect: (id: string) => void;
  onEdit: (stream: StreamDetailDto) => void;
  onChangeStatus: (stream: StreamDetailDto, nextStatus: StreamStatus) => void;
  onRequestDelete: (stream: StreamDetailDto) => void;
}

function StreamSummaryRow({
  stream,
  selected,
  statusBusy,
  onToggleSelect,
  onEdit,
  onChangeStatus,
  onRequestDelete,
}: StreamSummaryRowProps) {
  const durationVerbose = formatDurationVerbosePadded(stream.durationSec);
  const sortedVideos = useMemo(
    () =>
      [...stream.videos].sort(
        (a, b) =>
          VIDEO_AVAILABILITY_META[a.availability].order -
          VIDEO_AVAILABILITY_META[b.availability].order,
      ),
    [stream.videos],
  );
  const visibleVideos = sortedVideos.slice(0, 3);
  const extraVideoCount = Math.max(0, sortedVideos.length - visibleVideos.length);

  return (
    <div
      className={cn(
        "px-2 py-3 flex flex-col gap-2.5 transition-colors duration-150 min-w-0",
        INBOX_GRID_COLS,
        selected ? "bg-accent-soft/65" : "hover:bg-surface-muted/50",
      )}
    >
      {/* 第 1 列 · 场次 */}
      <div className="flex items-start gap-3 min-w-0">
        <div className="pt-0.5 shrink-0">
          <Checkbox
            checked={selected}
            onCheckedChange={() => onToggleSelect(stream.id)}
            aria-label={`选择场次 ${stream.title}`}
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <button
            type="button"
            title={stream.title}
            onClick={() => onEdit(stream)}
            className="block max-w-full text-left text-[13px] font-medium leading-snug text-ink hover:underline underline-offset-4 line-clamp-2 lg:truncate cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent rounded-[2px]"
          >
            {stream.title}
          </button>

          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-muted min-w-0">
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <CalendarIcon
                className="size-3 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>
                {stream.streamDate}
                {stream.startTime ? ` ${stream.startTime}` : ""}
              </span>
            </span>

            {durationVerbose ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{durationVerbose}</span>
              </>
            ) : null}
          </div>

          {stream.quickTags.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              {stream.quickTags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center rounded bg-surface-muted px-1.5 py-0.5 text-[11px] leading-3.5 font-medium text-ink-secondary"
                >
                  {tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {/* 第 2 列 · 关联作品 */}
      <div className="pl-7 lg:pl-0 min-w-0">
        {stream.works.length > 0 ? (
          <ul className="space-y-1 min-w-0">
            {stream.works.map((link) => {
              const progressText = formatCompactWorkProgress(
                link.episodeEnd,
                link.progressNote,
              );
              return (
                <li
                  key={link.workId}
                  className="flex items-center justify-between gap-2 min-w-0 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <span className="inline-flex shrink-0 items-center rounded bg-surface-muted px-1.5 py-0.5 text-[11px] leading-3.5 text-ink-muted">
                      {getWorkCategoryLabel(link.work.category)}
                    </span>
                    <span
                      title={link.work.title}
                      className="font-medium text-ink truncate min-w-0"
                    >
                      {link.work.title}
                    </span>
                  </div>
                  {progressText ? (
                    <span
                      title={progressText}
                      className="shrink-0 max-w-[110px] truncate font-mono tabular-nums text-[11px] text-ink-muted"
                    >
                      {progressText}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <span className="block text-xs text-ink-muted/75 lg:pt-0.5">—</span>
        )}
      </div>

      {/* 第 3 列 · 关联录播 */}
      <div className="pl-7 lg:pl-0 min-w-0">
        {visibleVideos.length > 0 ? (
          <div className="space-y-1 min-w-0">
            <ul className="space-y-1 min-w-0">
              {visibleVideos.map((video) => {
                const isBroken = video.availability === "broken";
                return (
                  <li
                    key={video.id}
                    title={video.title}
                    className="flex items-center gap-1.5 min-w-0 text-xs"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-1.5 rounded-full shrink-0",
                        isBroken ? "bg-status-danger" : "bg-status-ok",
                      )}
                    />
                    <span
                      className={cn(
                        "truncate min-w-0",
                        isBroken ? "text-ink-muted line-through" : "text-ink-secondary",
                      )}
                    >
                      {video.uploaderName}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums text-[11px] text-ink-muted">
                      {video.pages.length || 1}P
                    </span>
                    <a
                      href={buildBilibiliUrl(video.bvid)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={video.title}
                      className={cn(
                        "shrink-0 font-mono text-[11px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent rounded-[2px]",
                        isBroken
                          ? "text-ink-muted line-through"
                          : "text-ink-secondary hover:text-ink",
                      )}
                    >
                      {video.bvid}
                    </a>
                  </li>
                );
              })}
            </ul>
            {extraVideoCount > 0 ? (
              <p className="text-[11px] font-mono tabular-nums text-ink-muted">
                +{extraVideoCount} 条录播
              </p>
            ) : null}
          </div>
        ) : (
          <span className="block text-xs text-ink-muted/75 lg:pt-0.5">—</span>
        )}
      </div>

      {/* 第 4 列 · 操作 */}
      <div className="flex items-center justify-end gap-1 shrink-0 pl-7 lg:pl-0 lg:w-[156px]">
        <Button
          variant="ghost"
          size="sm"
          disabled={statusBusy}
          onClick={() => onEdit(stream)}
          className="text-ink-secondary hover:text-ink"
        >
          <Pencil
            className="size-3"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          编辑
        </Button>

        {stream.status === "draft" ? (
          <Button
            size="sm"
            disabled={statusBusy}
            onClick={() => onChangeStatus(stream, "published")}
          >
            {statusBusy ? (
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="size-3" strokeWidth={2} aria-hidden="true" />
            )}
            发布
          </Button>
        ) : null}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              disabled={statusBusy}
              aria-label={`场次「${stream.title}」更多操作`}
              className="size-7 text-ink-muted hover:text-ink"
            >
              <MoreHorizontal
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {stream.status === "archived" ? (
              <DropdownMenuItem
                onSelect={() => onChangeStatus(stream, "published")}
              >
                <Check
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                恢复发布
              </DropdownMenuItem>
            ) : null}
            {stream.status !== "draft" ? (
              <DropdownMenuItem
                onSelect={() => onChangeStatus(stream, "draft")}
              >
                <RotateCcw
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                退回草稿
              </DropdownMenuItem>
            ) : null}
            {stream.status !== "archived" ? (
              <DropdownMenuItem
                onSelect={() => onChangeStatus(stream, "archived")}
              >
                <Archive
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                归档隐藏
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => onRequestDelete(stream)}
            >
              <Trash2
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              删除场次
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

// ============================================================================
// Main InboxManager (Frameless Notion Database)
// ============================================================================

export function InboxManager() {
  const [statusTab, setStatusTab] = useState<StreamStatus>("draft");
  const [quickTagFilter, setQuickTagFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const [streams, setStreams] = useState<StreamDetailDto[]>([]);
  const [quickTagOptions, setQuickTagOptions] = useState<string[]>([
    ...siteConfig.defaultStreamQuickTags,
  ]);
  const [allWorks, setAllWorks] = useState<WorkDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchBusyStatus, setBatchBusyStatus] = useState<StreamStatus | null>(
    null,
  );
  const [rowBusyStreamId, setRowBusyStreamId] = useState<string | null>(null);

  // 弹窗 ①：从 Danmakus 导入场次
  const [importOpen, setImportOpen] = useState(false);

  // 弹窗 ②：编辑场次（保留独立副本以支持在弹窗内切换状态不意外闪关）
  const [editingStream, setEditingStream] = useState<StreamDetailDto | null>(
    null,
  );

  // 弹窗 ③：外部库检索新建并关联作品（支持携带搜索关键词）
  const [pickerState, setPickerState] = useState<{
    stream: StreamDetailDto;
    initialQuery?: string;
  } | null>(null);
  const [pickerSubmitting, setPickerSubmitting] = useState(false);

  // 删除确认 AlertDialog
  const [deleteStreamTarget, setDeleteStreamTarget] =
    useState<StreamDetailDto | null>(null);
  const [deleteVideoTarget, setDeleteVideoTarget] = useState<{
    streamId: string;
    video: StreamVideoDto;
  } | null>(null);
  const [deletingAction, setDeletingAction] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadAuxData = useCallback(async () => {
    try {
      const [tagsRes, worksRes] = await Promise.all([
        getStreamQuickTags(),
        listWorks(),
      ]);
      setQuickTagOptions(tagsRes.config);
      setAllWorks(worksRes);
    } catch {
      // 辅助数据失败不阻塞主列表
    }
  }, []);

  const loadStreams = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setLoadError(null);
    try {
      const items = await listStreamsWithDetail(
        {
          status: statusTab,
          q: debouncedQuery,
          quickTag: quickTagFilter,
        },
        controller.signal,
      );
      setStreams(items);
      setSelectedIds(new Set());
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [statusTab, debouncedQuery, quickTagFilter]);

  useEffect(() => {
    void loadAuxData();
  }, [loadAuxData]);

  useEffect(() => {
    void loadStreams();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadStreams]);

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setQuickTagFilter("");
  };

  const allSelected =
    streams.length > 0 && selectedIds.size === streams.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(streams.map((s) => s.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleStreamReplaced = useCallback((updated: StreamDetailDto) => {
    setStreams((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item)),
    );
    setEditingStream((prev) => (prev?.id === updated.id ? updated : prev));
  }, []);

  const handleStreamStatusChanged = useCallback(
    (updated: StreamDetailDto, closeAfter = true) => {
      if (updated.status !== statusTab) {
        setStreams((prev) => prev.filter((item) => item.id !== updated.id));
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(updated.id);
          return next;
        });
      } else {
        setStreams((prev) => {
          const exists = prev.some((item) => item.id === updated.id);
          if (exists) {
            return prev.map((item) =>
              item.id === updated.id ? updated : item,
            );
          }
          return [updated, ...prev];
        });
      }

      if (closeAfter) {
        setEditingStream((prev) => (prev?.id === updated.id ? null : prev));
      } else {
        setEditingStream((prev) => (prev?.id === updated.id ? updated : prev));
      }
    },
    [statusTab],
  );

  const handleRowChangeStatus = async (
    target: StreamDetailDto,
    nextStatus: StreamStatus,
  ) => {
    setRowBusyStreamId(target.id);
    try {
      const updated = await updateStreamStatus(target.id, nextStatus);
      handleStreamStatusChanged(updated, true);
      toast.success(
        `已将「${updated.title}」切换为「${STREAM_STATUS_META[nextStatus].label}」`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setRowBusyStreamId(null);
    }
  };

  const handleBatchStatus = async (nextStatus: StreamStatus) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBatchBusyStatus(nextStatus);
    try {
      await batchUpdateStreamStatus(ids, nextStatus);
      toast.success(
        `已批量将 ${ids.length} 场直播切换为「${STREAM_STATUS_META[nextStatus].label}」`,
      );
      await loadStreams();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setBatchBusyStatus(null);
    }
  };

  const handleConfirmDelete = async () => {
    setDeletingAction(true);
    try {
      if (deleteStreamTarget) {
        const target = deleteStreamTarget;
        await deleteStream(target.id);
        setStreams((prev) => prev.filter((item) => item.id !== target.id));
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(target.id);
          return next;
        });
        setEditingStream((prev) => (prev?.id === target.id ? null : prev));
        setDeleteStreamTarget(null);
        toast.success(`已删除场次「${target.title}」`);
      } else if (deleteVideoTarget) {
        const { streamId, video } = deleteVideoTarget;
        await deleteStreamVideo(streamId, video.id);
        setStreams((prev) =>
          prev.map((s) =>
            s.id === streamId
              ? { ...s, videos: s.videos.filter((v) => v.id !== video.id) }
              : s,
          ),
        );
        setEditingStream((prev) =>
          prev?.id === streamId
            ? { ...prev, videos: prev.videos.filter((v) => v.id !== video.id) }
            : prev,
        );
        setDeleteVideoTarget(null);
        toast.success(`已移除录播 ${video.bvid}`);
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setDeletingAction(false);
    }
  };

  const handleConfirmExternalWorks = async (
    selection: WorkLookupPickerSelection,
  ) => {
    if (!pickerState) return;
    const { stream: targetStream } = pickerState;
    setPickerSubmitting(true);
    try {
      const workIds = [...selection.existingWorkIds];
      if (selection.newItems.length > 0) {
        const res = await batchCreateWorks(selection.newItems);
        for (const w of [...res.created, ...res.existing]) {
          if (!workIds.includes(w.id)) workIds.push(w.id);
        }
      }

      const newlyLinked: StreamWorkDto[] = [];
      for (const workId of workIds) {
        const isSingle = workIds.length === 1;
        const link = await upsertStreamWork(targetStream.id, workId, {
          episodeEnd: isSingle
            ? (selection.singleStreamProgress?.episodeEnd ?? null)
            : null,
          progressNote: isSingle
            ? (selection.singleStreamProgress?.progressNote ?? null)
            : null,
          syncCurrentEpisode: true,
        });
        newlyLinked.push(link);
      }

      const mergeWorks = (s: StreamDetailDto): StreamDetailDto => {
        if (s.id !== targetStream.id) return s;
        const map = new Map(s.works.map((w) => [w.workId, w]));
        for (const link of newlyLinked) map.set(link.workId, link);
        return { ...s, works: Array.from(map.values()) };
      };

      setStreams((prev) => prev.map(mergeWorks));
      setEditingStream((prev) => (prev ? mergeWorks(prev) : prev));
      toast.success(
        `已为「${targetStream.title}」关联 ${newlyLinked.length} 部作品`,
      );
      setPickerState(null);
      void loadAuxData();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setPickerSubmitting(false);
    }
  };

  const handleManualCreateAndLink = async (
    input: CreateWorkInput,
    streamProgress?: SingleStreamProgressInput,
  ) => {
    if (!pickerState) return;
    const { stream: targetStream } = pickerState;
    setPickerSubmitting(true);
    try {
      const created = await createWork(input);
      const link = await upsertStreamWork(targetStream.id, created.id, {
        episodeEnd: streamProgress?.episodeEnd ?? null,
        progressNote: streamProgress?.progressNote ?? null,
        syncCurrentEpisode: true,
      });
      const appendWork = (s: StreamDetailDto): StreamDetailDto =>
        s.id === targetStream.id ? { ...s, works: [...s.works, link] } : s;

      setStreams((prev) => prev.map(appendWork));
      setEditingStream((prev) => (prev ? appendWork(prev) : prev));
      toast.success(`已创建《${created.title}》并关联本场`);
      setPickerState(null);
      void loadAuxData();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setPickerSubmitting(false);
    }
  };

  const handleImportedDrafts = useCallback(async () => {
    if (statusTab !== "draft") {
      setStatusTab("draft");
    } else {
      await loadStreams();
    }
  }, [statusTab, loadStreams]);

  const hasFilters = Boolean(searchInput.trim() || quickTagFilter);

  return (
    <div className="space-y-4 min-w-0">
      {/* 顶部第一行：大字标题 + 简洁下划线视图切换 + 深炭主按钮 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-line pb-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:gap-6 min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-ink">
            审核收件箱
          </h1>

          <div
            role="tablist"
            aria-label="按审核状态切换场次"
            className="flex items-center gap-4 -mb-3 sm:-mb-[13px]"
          >
            {STATUS_TABS.map((tab) => {
              const active = statusTab === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusTab(tab.value)}
                  className={cn(
                    "relative pb-3 text-[13px] whitespace-nowrap cursor-pointer transition-colors duration-150",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    active
                      ? "text-ink font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-accent"
                      : "text-ink-muted hover:text-ink font-normal",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <Button
          onClick={() => setImportOpen(true)}
          className="shrink-0 self-start sm:self-auto"
        >
          <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
          从 Danmakus 导入
        </Button>
      </div>

      {/* 第二行：无厚边框极简工具条（浅灰底搜索 + 轻量快捷标签筛选） */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md min-w-0">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="搜索场次标题、关联作品或快捷标签"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setDebouncedQuery(searchInput.trim());
              }
            }}
            placeholder="搜索场次标题、作品名或标签..."
            className="flex h-8 w-full rounded-md border border-transparent bg-surface-muted/75 pl-8 pr-7 text-base sm:text-[13px] text-ink placeholder:text-ink-muted transition-[background-color,border-color] duration-150 hover:bg-surface-muted focus:border-line-strong focus:bg-surface focus:outline-none"
          />
          {searchInput ? (
            <button
              type="button"
              aria-label="清空搜索词"
              onClick={() => {
                setSearchInput("");
                setDebouncedQuery("");
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded-md text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="w-36">
            <Select
              value={quickTagFilter || "all"}
              onValueChange={(val) =>
                setQuickTagFilter(val === "all" ? "" : val)
              }
            >
              <SelectTrigger
                aria-label="按快捷标签筛选"
                className="border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部标签</SelectItem>
                {quickTagOptions.map((tag) => (
                  <SelectItem key={tag} value={tag}>
                    {tag}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {hasFilters ? (
            <Button variant="ghost" size="sm" onClick={handleResetFilters}>
              清空筛选
            </Button>
          ) : null}
        </div>
      </div>

      {/* 去套盒 4 列对齐数据库表（纯 1px border-line 分割） */}
      <section className="min-w-0 border-t border-line">
        {loading ? (
          <>
            <div
              className={cn(
                "px-2 py-2 border-b border-line flex items-center justify-between gap-2 min-h-[38px]",
                INBOX_GRID_COLS,
                "lg:items-center",
              )}
            >
              <div className="flex items-center gap-3">
                <Skeleton className="size-4 rounded-[4px] shrink-0" />
                <Skeleton className="h-3.5 w-20" />
              </div>
              <span className="hidden lg:block text-xs font-medium text-ink-muted">
                关联作品
              </span>
              <span className="hidden lg:block text-xs font-medium text-ink-muted">
                关联录播
              </span>
              <span className="hidden lg:block lg:w-[156px] text-right text-xs font-medium text-ink-muted">
                操作
              </span>
            </div>
            <div className="divide-y divide-line">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className={cn(
                    "px-2 py-3 flex flex-col gap-2.5 min-w-0",
                    INBOX_GRID_COLS,
                  )}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <Skeleton className="size-4 mt-0.5 rounded-[4px] shrink-0" />
                    <div className="flex-1 space-y-1.5 min-w-0">
                      <Skeleton className="h-4 w-3/4 max-w-[220px]" />
                      <Skeleton className="h-3.5 w-40" />
                    </div>
                  </div>
                  <div className="pl-7 lg:pl-0 space-y-1.5">
                    <Skeleton className="h-4 w-4/5 max-w-[200px]" />
                  </div>
                  <div className="pl-7 lg:pl-0 space-y-1.5">
                    <Skeleton className="h-4 w-4/5 max-w-[180px]" />
                  </div>
                  <div className="flex items-center justify-end gap-1.5 pl-7 lg:pl-0 lg:w-[156px]">
                    <Skeleton className="h-7 w-14" />
                    <Skeleton className="h-7 w-14" />
                    <Skeleton className="size-7" />
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : loadError ? (
          <div className="py-12 text-center space-y-3">
            <AlertCircle
              className="mx-auto size-5 text-status-danger"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-[13px] text-ink-secondary">{loadError}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadStreams()}
            >
              <RefreshCw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              重试
            </Button>
          </div>
        ) : streams.length === 0 ? (
          <div className="py-14 text-center space-y-3">
            <p className="text-[13px] text-ink-secondary">
              {hasFilters
                ? `「${STREAM_STATUS_META[statusTab].label}」下暂无匹配当前筛选条件的场次。`
                : `当前「${STREAM_STATUS_META[statusTab].label}」列表为空。`}
            </p>
            <div>
              {hasFilters ? (
                <Button variant="outline" size="sm" onClick={handleResetFilters}>
                  清空筛选
                </Button>
              ) : (
                <Button size="sm" onClick={() => setImportOpen(true)}>
                  <Plus
                    className="size-3.5"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  从 Danmakus 导入
                </Button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div
              className={cn(
                "px-2 py-2 border-b border-line flex flex-wrap items-center justify-between gap-2 min-h-[38px]",
                INBOX_GRID_COLS,
                "lg:items-center",
              )}
            >
              <label className="inline-flex items-center gap-3 text-xs font-medium text-ink-muted cursor-pointer select-none tabular-nums min-w-0">
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={toggleSelectAll}
                />
                <span className="truncate">
                  {selectedIds.size > 0 ? (
                    <span className="text-ink">
                      已选 {selectedIds.size} / {streams.length} 场
                    </span>
                  ) : (
                    <>
                      <span className="hidden lg:inline">
                        场次（{streams.length}）
                      </span>
                      <span className="lg:hidden">共 {streams.length} 场</span>
                    </>
                  )}
                </span>
              </label>

              {selectedIds.size > 0 ? (
                <div className="flex flex-wrap items-center justify-end gap-1.5 lg:col-span-3">
                  {statusTab !== "published" ? (
                    <Button
                      size="sm"
                      disabled={Boolean(batchBusyStatus)}
                      onClick={() => void handleBatchStatus("published")}
                    >
                      {batchBusyStatus === "published" ? (
                        <Loader2
                          className="size-3 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Check
                          className="size-3"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      )}
                      批量发布（{selectedIds.size}）
                    </Button>
                  ) : null}
                  {statusTab !== "archived" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={Boolean(batchBusyStatus)}
                      onClick={() => void handleBatchStatus("archived")}
                    >
                      {batchBusyStatus === "archived" ? (
                        <Loader2
                          className="size-3 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Archive
                          className="size-3"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                      批量归档（{selectedIds.size}）
                    </Button>
                  ) : null}
                  {statusTab !== "draft" ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={Boolean(batchBusyStatus)}
                      onClick={() => void handleBatchStatus("draft")}
                    >
                      {batchBusyStatus === "draft" ? (
                        <Loader2
                          className="size-3 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <RotateCcw
                          className="size-3"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                      批量退回草稿
                    </Button>
                  ) : null}
                </div>
              ) : (
                <>
                  <span className="hidden lg:block text-xs font-medium text-ink-muted">
                    关联作品
                  </span>
                  <span className="hidden lg:block text-xs font-medium text-ink-muted">
                    关联录播
                  </span>
                  <span className="hidden lg:block lg:w-[156px] text-right text-xs font-medium text-ink-muted">
                    操作
                  </span>
                </>
              )}
            </div>

            <div className="divide-y divide-line border-b border-line">
              {streams.map((stream) => (
                <StreamSummaryRow
                  key={stream.id}
                  stream={stream}
                  selected={selectedIds.has(stream.id)}
                  statusBusy={rowBusyStreamId === stream.id}
                  onToggleSelect={toggleSelectOne}
                  onEdit={(target) => setEditingStream(target)}
                  onChangeStatus={(target, nextStatus) =>
                    void handleRowChangeStatus(target, nextStatus)
                  }
                  onRequestDelete={setDeleteStreamTarget}
                />
              ))}
            </div>
          </>
        )}
      </section>

      {/* ==================== 弹窗 ①：从 Danmakus 导入场次 ==================== */}
      <DanmakusImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={handleImportedDrafts}
      />

      {/* ==================== 弹窗 ②：编辑场次（Notion 宽幅双栏） ==================== */}
      <EditStreamDialog
        stream={editingStream}
        quickTagOptions={quickTagOptions}
        allWorks={allWorks}
        onClose={() => setEditingStream(null)}
        onStreamReplaced={handleStreamReplaced}
        onStreamStatusChanged={handleStreamStatusChanged}
        onRequestDeleteStream={setDeleteStreamTarget}
        onRequestDeleteVideo={(streamId, video) =>
          setDeleteVideoTarget({ streamId, video })
        }
        onOpenExternalWorkPicker={(target, initialQuery) =>
          setPickerState({ stream: target, initialQuery })
        }
      />

      {/* ==================== 弹窗 ③：外部库检索新建并关联作品 ==================== */}
      <AdminModal
        open={Boolean(pickerState)}
        onClose={() => {
          if (!pickerSubmitting) setPickerState(null);
        }}
        title={
          pickerState
            ? `关联作品 · ${pickerState.stream.title}`
            : "外部库检索新建并关联作品"
        }
        subtitle="检索 Bangumi / TMDB / Steam 目录勾选作品，一键入库并关联至本场。"
        size="lg"
      >
        {pickerState ? (
          <WorkLookupPicker
            mode="stream"
            initialQuery={pickerState.initialQuery}
            linkedWorkIds={
              new Set(pickerState.stream.works.map((w) => w.workId))
            }
            submitting={pickerSubmitting}
            onConfirmSelection={handleConfirmExternalWorks}
            onManualCreate={handleManualCreateAndLink}
            onCancel={() => setPickerState(null)}
          />
        ) : null}
      </AdminModal>

      {/* ==================== 删除确认 AlertDialog ==================== */}
      <AlertDialog
        open={Boolean(deleteStreamTarget || deleteVideoTarget)}
        onOpenChange={(open) => {
          if (!open && !deletingAction) {
            setDeleteStreamTarget(null);
            setDeleteVideoTarget(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteStreamTarget ? "确认删除直播场次？" : "确认删除录播源？"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteStreamTarget
                ? `即将永久删除场次「${deleteStreamTarget.title}」（${deleteStreamTarget.streamDate}）及其挂载的 ${deleteStreamTarget.videos.length} 条录播与作品关联记录（作品档案本身保留）。此操作不可撤销。`
                : `即将从本场移除录播源 ${deleteVideoTarget?.video.bvid}（UP：${deleteVideoTarget?.video.uploaderName}）及其落点配置。此操作不可撤销。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingAction}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deletingAction}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
            >
              {deletingAction ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
