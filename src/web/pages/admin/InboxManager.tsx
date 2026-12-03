import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  ListOrdered,
  Loader2,
  Pencil,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { siteConfig } from "@/config/site.config";
import {
  getIngestJobStatusMeta,
  getUnresolvedWorkReasonLabel,
  parseIngestJobSummary,
  parseStreamAiDraft,
} from "@/shared/ingest";
import {
  isGameCategory,
  type AdminStreamStatusCounts,
  type ClaimedIngestVideoDto,
  type ClipDto,
  type DanmakusLiveDto,
  type IngestJobDto,
  type StreamDetailDto,
  type StreamSummaryDto,
  type StreamStatus,
  type StreamVideoDto,
  type StreamWorkDto,
  type VideoAvailability,
  type WorkAnchor,
  type WorkDto,
} from "@/shared/types";
import {
  formatMissingPartsSummary,
  formatVideoPartLabel,
  getVideoUploaderGroupKey,
  groupStreamVideos,
} from "@/shared/videoSources";
import {
  addStreamVideo,
  batchCreateWorks,
  batchImportDanmakusStreams,
  batchUpdateStreamStatus,
  createAdminClip,
  createStream,
  createWork,
  deleteAdminClip,
  deleteStream,
  deleteStreamVideo,
  deleteWork,
  getStream,
  getStreamQuickTags,
  listDanmakusLives,
  listIngestJobs,
  listStreams,
  listStreamsWithDetailAndCounts,
  listWorks,
  removeStreamWork,
  saveStreamQuickTags,
  syncStreamVideo,
  updateAdminClip,
  updateStream,
  updateStreamStatus,
  updateStreamVideo,
  upsertStreamWork,
  type CreateWorkInput,
} from "@/web/api/admin";
import {
  AdminConfirmDialog,
  AdminPageHeader,
  AdminStateView,
  InboxClipRow,
  InboxStreamRow,
  InboxVideoRow,
  type InboxStreamQuickAction,
} from "@/web/components/admin";
import {
  Badge,
  Button,
  Checkbox,
  DatePicker,
  DateRangePicker,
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
  Textarea,
  toast,
  type DateRangeValue,
} from "@/web/components/ui";
import { CoverMedia } from "@/web/components/CoverMedia";
import { cn } from "@/web/lib/utils";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { IngestStatusDialog } from "@/web/pages/admin/IngestStatusDialog";
import { WorkRebindSourceModal } from "@/web/pages/admin/WorkRebindSourceModal";
import {
  WorkLookupPicker,
  type SingleStreamProgressInput,
  type WorkLookupPickerSelection,
} from "@/web/pages/admin/WorkLookupPicker";
import {
  STREAM_STATUS_META,
  VIDEO_AVAILABILITY_META,
  extractBvidsFromText,
  extractErrorMessage,
  formatDurationPadded,
  formatStreamWorkProgress,
  formatWorkAnchorSummary,
  getTodayBeijingDate,
  getWorkCategoryLabel,
  inferEpisodeEndFromRange,
  isAbortError,
  parseDurationFields,
  splitDurationSec,
} from "@/web/pages/admin/adminUtils";

const STATUS_TABS: readonly { value: StreamStatus; label: string }[] = [
  { value: "draft", label: "待审草稿" },
  { value: "published", label: "已发布" },
  { value: "archived", label: "已归档" },
];

const MAX_DANMAKUS_BATCH = 50;

function getStatusDotClass(status: StreamStatus): string {
  if (status === "published") return "bg-status-ok";
  if (status === "draft") return "bg-status-warn";
  return "bg-ink-muted";
}

interface WorkProgressDraft {
  progressNote: string;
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

const EMPTY_DATE_RANGE: DateRangeValue = { from: "", to: "" };

function DanmakusImportDialog({
  open,
  onClose,
  onImported,
}: DanmakusImportDialogProps) {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [dateRange, setDateRange] = useState<DateRangeValue>(EMPTY_DATE_RANGE);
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

  const fetchLives = useCallback(
    async (
      queryText: string,
      range: DateRangeValue,
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setLoadError(null);
      try {
        const items = await listDanmakusLives(
          {
            q: queryText || undefined,
            dateFrom: range.from || undefined,
            dateTo: range.to || undefined,
            limit: MAX_DANMAKUS_BATCH,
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
    },
    [],
  );

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      return;
    }

    setSearchInput("");
    setDebouncedQuery("");
    setDateRange(EMPTY_DATE_RANGE);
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

  const dateFrom = dateRange.from;
  const dateTo = dateRange.to;

  useEffect(() => {
    if (!open) return;
    void fetchLives(debouncedQuery, { from: dateFrom, to: dateTo });
    return () => {
      abortRef.current?.abort();
    };
  }, [open, debouncedQuery, dateFrom, dateTo, fetchLives]);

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
  const hasDateFilter = Boolean(dateFrom || dateTo);
  const hasSearchQuery = Boolean(searchInput.trim());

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
            {manualOpen ? "手动创建场次草稿" : "从直播记录导入场次"}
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
                    返回直播记录列表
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
              <div className="space-y-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    autoFocus
                    aria-label="按标题或日期搜索直播记录"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setDebouncedQuery(searchInput.trim());
                      }
                    }}
                    placeholder="搜标题或历史日期..."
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

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <DateRangePicker
                    size="sm"
                    align="start"
                    value={dateRange}
                    onChange={setDateRange}
                    disabled={isBusy}
                  />

                  <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                    <Switch
                      checked={onlyUnimported}
                      onCheckedChange={setOnlyUnimported}
                      aria-label="只看未入库场次"
                    />
                    <span>只看未入库</span>
                  </label>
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
                    <AdminStateView
                      variant="error"
                      message={loadError}
                      onRetry={() =>
                        void fetchLives(searchInput.trim(), dateRange)
                      }
                      className="py-8"
                    />
                  ) : visibleLives.length === 0 ? (
                    <AdminStateView
                      variant="empty"
                      message={
                        onlyUnimported && lives.length > 0
                          ? "当前列表中的直播记录均已入库。"
                          : hasDateFilter
                            ? "所选日期范围内暂无匹配的直播记录。"
                            : "暂无匹配的直播记录。"
                      }
                      action={
                        onlyUnimported && lives.length > 0 ? undefined : hasDateFilter ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setDateRange(EMPTY_DATE_RANGE);
                              if (hasSearchQuery) {
                                setSearchInput("");
                                setDebouncedQuery("");
                              }
                            }}
                          >
                            {hasSearchQuery ? "清空筛选条件" : "清空日期筛选"}
                          </Button>
                        ) : undefined
                      }
                      className="py-8"
                    />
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
                  <span>直播记录未收录？手动创建一场</span>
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

const CLIP_WORK_NONE = "__none__";

const IS_MAC_PLATFORM =
  typeof navigator !== "undefined" &&
  /mac/i.test(navigator.platform || navigator.userAgent);

function getWorkSuggestionSubInfo(work: WorkDto): {
  text: string;
  mono: boolean;
  compact: boolean;
} | null {
  if (isGameCategory(work.category)) {
    if (work.status === "recurring") {
      return { text: "常驻", mono: false, compact: true };
    }
    const summary = work.progressSummary?.trim();
    return summary ? { text: summary, mono: false, compact: false } : null;
  }
  if (work.currentEpisode !== null) {
    return {
      text: `EP${work.currentEpisode}${work.totalEpisodes ? `/${work.totalEpisodes}` : ""}`,
      mono: true,
      compact: true,
    };
  }
  return null;
}

interface EditStreamDialogProps {
  stream: StreamDetailDto | null;
  initialFocus?: InboxStreamQuickAction | null;
  initialBvid?: string | null;
  quickTagOptions: string[];
  allWorks: WorkDto[];
  currentIndex: number;
  totalCount: number;
  onNavigate: (delta: -1 | 1) => void;
  onQuickTagOptionsChange: (nextOptions: string[]) => void;
  onClose: () => void;
  onStreamReplaced: (updated: StreamDetailDto) => void;
  onStreamStatusChanged: (
    updated: StreamDetailDto,
    prevStatus: StreamStatus,
    closeAfter: boolean,
  ) => void;
  onPublishAndAdvance: (
    updated: StreamDetailDto,
    prevStatus: StreamStatus,
  ) => void;
  onRequestDeleteStream: (stream: StreamDetailDto) => void;
  onRequestDeleteVideo: (streamId: string, video: StreamVideoDto) => void;
  onRequestDeleteClip: (streamId: string, clip: ClipDto) => void;
  onRequestRebindWork: (work: WorkDto) => void;
  onRequestDeleteWork: (work: WorkDto) => void;
  onOpenExternalWorkPicker: (
    stream: StreamDetailDto,
    initialQuery?: string,
  ) => void;
}

function EditStreamDialog({
  stream,
  initialFocus = null,
  initialBvid = null,
  quickTagOptions,
  allWorks,
  currentIndex,
  totalCount,
  onNavigate,
  onQuickTagOptionsChange,
  onClose,
  onStreamReplaced,
  onStreamStatusChanged,
  onPublishAndAdvance,
  onRequestDeleteStream,
  onRequestDeleteVideo,
  onRequestDeleteClip,
  onRequestRebindWork,
  onRequestDeleteWork,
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

  // 快捷标签（含行内新增）
  const [togglingTag, setTogglingTag] = useState<string | null>(null);
  const [newTagInput, setNewTagInput] = useState("");
  const [addingTag, setAddingTag] = useState(false);

  // 左栏 · 关联作品静默编辑 & 统一搜索栏
  const [workDrafts, setWorkDrafts] = useState<
    Record<string, WorkProgressDraft>
  >({});
  const [busyWorkId, setBusyWorkId] = useState<string | null>(null);
  const [workSearchInput, setWorkSearchInput] = useState("");
  const [workSearchFocused, setWorkSearchFocused] = useState(false);
  const [activeWorkSuggestionIndex, setActiveWorkSuggestionIndex] = useState(0);
  const [linkingWorkId, setLinkingWorkId] = useState<string | null>(null);

  // 右栏 · 局部 Tab 切换（录播源 / 相关切片）、补挂录播表单 & 录播行忙碌状态
  const [rightTab, setRightTab] = useState<"videos" | "clips">("videos");
  const [bvidInput, setBvidInput] = useState("");
  const [partIndexInput, setPartIndexInput] = useState("");
  const [partBarExpanded, setPartBarExpanded] = useState(false);
  const [bvidError, setBvidError] = useState<string | null>(null);
  const [addingVideo, setAddingVideo] = useState(false);
  const [syncingVideoIds, setSyncingVideoIds] = useState<
    Record<string, boolean>
  >({});
  const [togglingVideoIds, setTogglingVideoIds] = useState<
    Record<string, boolean>
  >({});
  const [savingPartVideoIds, setSavingPartVideoIds] = useState<
    Record<string, boolean>
  >({});
  const [savingAnchorByVideo, setSavingAnchorByVideo] = useState<
    Record<string, string | null>
  >({});
  const [autoAssigningUploaderKey, setAutoAssigningUploaderKey] = useState<
    string | null
  >(null);

  // 右栏 · 相关切片添加与管理
  const [clipBvidInput, setClipBvidInput] = useState("");
  const [clipBvidError, setClipBvidError] = useState<string | null>(null);
  const [clipWorkId, setClipWorkId] = useState<string>(CLIP_WORK_NONE);
  const [addingClip, setAddingClip] = useState(false);
  const [busyClipIds, setBusyClipIds] = useState<Record<string, boolean>>({});

  // 状态流转
  const [statusBusy, setStatusBusy] = useState<StreamStatus | null>(null);

  const prevStreamIdRef = useRef<string | null>(null);
  const prevWorkCountRef = useRef<number>(0);
  const savingWorkIdsRef = useRef<Set<string>>(new Set());
  const publishActionRef = useRef<() => void>(() => {});
  const workSearchBlurTimerRef = useRef<number | null>(null);
  const workSearchInputRef = useRef<HTMLInputElement | null>(null);
  const bvidTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const clipTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    return () => {
      if (workSearchBlurTimerRef.current !== null) {
        window.clearTimeout(workSearchBlurTimerRef.current);
      }
    };
  }, []);

  const focusQuickTarget = useCallback((target: InboxStreamQuickAction) => {
    window.requestAnimationFrame(() => {
      if (target === "works") {
        workSearchInputRef.current?.focus();
      } else if (target === "videos") {
        bvidTextareaRef.current?.focus();
      } else if (target === "clips") {
        clipTextareaRef.current?.focus();
      }
    });
  }, []);

  useEffect(() => {
    if (!stream) {
      prevStreamIdRef.current = null;
      prevWorkCountRef.current = 0;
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
      setNewTagInput("");
      setWorkSearchInput("");
      setWorkSearchFocused(false);
      setActiveWorkSuggestionIndex(0);
      setRightTab(
        initialBvid
          ? "videos"
          : initialFocus === "clips"
            ? "clips"
            : "videos",
      );
      setBvidInput(initialBvid ?? "");
      setPartIndexInput("");
      setPartBarExpanded(false);
      setBvidError(null);
      setSyncingVideoIds({});
      setTogglingVideoIds({});
      setSavingPartVideoIds({});
      setSavingAnchorByVideo({});
      setAutoAssigningUploaderKey(null);
      setClipBvidInput("");
      setClipBvidError(null);
      setBusyClipIds({});
      setClipWorkId(
        stream.works.length === 1 ? stream.works[0].workId : CLIP_WORK_NONE,
      );
      if (initialBvid) {
        focusQuickTarget("videos");
      } else if (initialFocus) {
        focusQuickTarget(initialFocus);
      }
    } else {
      const prevCount = prevWorkCountRef.current;
      setClipWorkId((current) => {
        if (
          current !== CLIP_WORK_NONE &&
          !stream.works.some((w) => w.workId === current)
        ) {
          return stream.works.length === 1
            ? stream.works[0].workId
            : CLIP_WORK_NONE;
        }
        if (prevCount === 0 && stream.works.length === 1) {
          return stream.works[0].workId;
        }
        return current;
      });
    }
    prevWorkCountRef.current = stream.works.length;
  }, [stream, initialFocus, initialBvid, focusQuickTarget]);

  const aiDraft = useMemo(
    () => parseStreamAiDraft(stream?.aiDraftJson),
    [stream?.aiDraftJson],
  );

  const autoCreatedWorkIdSet = useMemo(
    () => new Set(aiDraft?.autoCreatedWorkIds ?? []),
    [aiDraft],
  );

  const formattedAiDraftJson = useMemo(() => {
    if (!stream?.aiDraftJson) return null;
    try {
      return JSON.stringify(JSON.parse(stream.aiDraftJson), null, 2);
    } catch {
      return stream.aiDraftJson;
    }
  }, [stream?.aiDraftJson]);

  useEffect(() => {
    if (!stream) return;
    setWorkDrafts(
      Object.fromEntries(
        stream.works.map((w) => [
          w.workId,
          {
            progressNote: isGameCategory(w.work.category)
              ? (w.progressNote?.trim() ?? "")
              : w.progressNote?.trim()
                ? w.progressNote
                : w.episodeEnd !== null
                  ? `EP${w.episodeEnd}`
                  : "",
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

  const recentWorkSuggestionsMeta = useMemo(() => {
    const unlinked = allWorks.filter((w) => !linkedWorkIds.has(w.id));
    const active = unlinked
      .filter((w) => w.status === "in_progress" || w.status === "recurring")
      .sort((a, b) => {
        const rankA = a.status === "in_progress" ? 0 : 1;
        const rankB = b.status === "in_progress" ? 0 : 1;
        if (rankA !== rankB) return rankA - rankB;
        return b.updatedAt.localeCompare(a.updatedAt);
      })
      .slice(0, 8);
    if (active.length > 0) {
      return { items: active, label: "正在追更 / 游玩中" };
    }
    const recent = [...unlinked]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 6);
    return { items: recent, label: "最近更新" };
  }, [allWorks, linkedWorkIds]);

  const recentWorkSuggestions = recentWorkSuggestionsMeta.items;
  const displayedWorkSuggestions = trimmedWorkQuery
    ? localWorkSuggestions
    : recentWorkSuggestions;
  const showWorkResults = Boolean(trimmedWorkQuery || workSearchFocused);
  const safeWorkSuggestionIndex =
    displayedWorkSuggestions.length > 0
      ? Math.min(activeWorkSuggestionIndex, displayedWorkSuggestions.length - 1)
      : -1;

  useEffect(() => {
    setActiveWorkSuggestionIndex(0);
  }, [trimmedWorkQuery]);

  useEffect(() => {
    setActiveWorkSuggestionIndex((prev) => {
      if (displayedWorkSuggestions.length === 0) return 0;
      return Math.min(prev, displayedWorkSuggestions.length - 1);
    });
  }, [displayedWorkSuggestions.length]);

  useEffect(() => {
    if (!showWorkResults || safeWorkSuggestionIndex < 0) return;
    const target = displayedWorkSuggestions[safeWorkSuggestionIndex];
    if (!target) return;
    document
      .getElementById(`edit-stream-work-option-${target.id}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [showWorkResults, safeWorkSuggestionIndex, displayedWorkSuggestions]);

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

  const handleAddCustomTag = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!stream || addingTag) return;

    const trimmed = newTagInput.trim();
    if (!trimmed) return;
    if (trimmed.length > 100) {
      toast.error("标签长度不能超过 100 字");
      return;
    }

    const needsStreamUpdate = !stream.quickTags.includes(trimmed);
    const needsLibraryUpdate = !quickTagOptions.includes(trimmed);

    if (!needsStreamUpdate && !needsLibraryUpdate) {
      setNewTagInput("");
      toast.success(`标签「${trimmed}」已在本场中`);
      return;
    }

    setAddingTag(true);
    try {
      if (needsStreamUpdate) {
        const updated = await updateStream(stream.id, {
          quickTags: [...stream.quickTags, trimmed],
        });
        onStreamReplaced(updated);
      }
      if (needsLibraryUpdate) {
        const saved = await saveStreamQuickTags([...quickTagOptions, trimmed]);
        onQuickTagOptionsChange(saved.config);
      }
      setNewTagInput("");
      if (needsLibraryUpdate) {
        toast.success(`已添加标签「${trimmed}」并加入常用库`);
      } else {
        toast.success(`已添加标签「${trimmed}」`);
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setAddingTag(false);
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

  // 静默进度保存（回车 / 失焦 / 一键递增触发）
  const commitWorkProgress = async (
    link: StreamWorkDto,
    overrideProgressNote?: string,
  ) => {
    if (!stream || savingWorkIdsRef.current.has(link.workId)) return;
    const draft = workDrafts[link.workId] ?? {
      progressNote: "",
    };
    const isGame = isGameCategory(link.work.category);

    const savedNoteStr = isGame
      ? (link.progressNote?.trim() ?? "")
      : (formatStreamWorkProgress(link.episodeEnd, link.progressNote) ?? "");
    const rawProgressNote =
      overrideProgressNote !== undefined
        ? overrideProgressNote
        : draft.progressNote;
    const trimmed = rawProgressNote.trim();
    if (trimmed === savedNoteStr) {
      return;
    }

    savingWorkIdsRef.current.add(link.workId);
    setBusyWorkId(link.workId);
    try {
      const updated = await upsertStreamWork(stream.id, link.workId, {
        episodeEnd: isGame ? null : inferEpisodeEndFromRange(trimmed),
        progressNote: trimmed || null,
        syncCurrentEpisode: !isGame,
      });
      onStreamReplaced({
        ...stream,
        works: stream.works.map((w) =>
          w.workId === link.workId ? updated : w,
        ),
      });
      toast.success(
        isGame
          ? `已更新《${link.work.title}》本场备注`
          : `已更新《${link.work.title}》进度`,
      );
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

  const replaceVideoInStream = (updatedVideo: StreamVideoDto) => {
    if (!stream) return;
    onStreamReplaced({
      ...stream,
      videos: stream.videos.map((v) =>
        v.id === updatedVideo.id ? updatedVideo : v,
      ),
    });
  };

  const handleSyncVideo = async (video: StreamVideoDto) => {
    if (!stream) return;
    setSyncingVideoIds((prev) => ({ ...prev, [video.id]: true }));
    try {
      const updated = await syncStreamVideo(stream.id, video.id);
      replaceVideoInStream(updated);
      toast.success(
        updated.availability === "broken"
          ? `录播 ${updated.bvid} 在 B 站已不可访问，已标记为失效`
          : `已同步刷新录播 ${updated.bvid} 的元信息与分 P`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSyncingVideoIds((prev) => {
        const next = { ...prev };
        delete next[video.id];
        return next;
      });
    }
  };

  const handleToggleVideoAvailability = async (
    video: StreamVideoDto,
    nextAvailability: VideoAvailability,
  ) => {
    if (!stream) return;
    setTogglingVideoIds((prev) => ({ ...prev, [video.id]: true }));
    try {
      const updated = await updateStreamVideo(stream.id, video.id, {
        availability: nextAvailability,
      });
      replaceVideoInStream(updated);
      toast.success(
        `已将 ${updated.bvid} 标记为「${VIDEO_AVAILABILITY_META[nextAvailability].label}」`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setTogglingVideoIds((prev) => {
        const next = { ...prev };
        delete next[video.id];
        return next;
      });
    }
  };

  const handleSaveVideoAnchor = async (
    video: StreamVideoDto,
    workId: string,
    workTitle: string,
    nextAnchor: WorkAnchor,
  ) => {
    if (!stream) return;
    setSavingAnchorByVideo((prev) => ({ ...prev, [video.id]: workId }));
    try {
      const updated = await updateStreamVideo(stream.id, video.id, {
        workAnchors: {
          ...video.workAnchors,
          [workId]: nextAnchor,
        },
      });
      replaceVideoInStream(updated);
      toast.success(
        `已保存《${workTitle}》落点（${formatWorkAnchorSummary(nextAnchor)}）`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingAnchorByVideo((prev) => {
        const next = { ...prev };
        delete next[video.id];
        return next;
      });
    }
  };

  const handleSaveVideoPart = async (
    video: StreamVideoDto,
    input: { partIndex: number | null; partLabel: string | null },
  ): Promise<boolean> => {
    if (!stream) return false;
    setSavingPartVideoIds((prev) => ({ ...prev, [video.id]: true }));
    try {
      const updated = await updateStreamVideo(stream.id, video.id, {
        partIndex: input.partIndex,
        partLabel: input.partLabel,
      });
      replaceVideoInStream(updated);
      const partText = formatVideoPartLabel(updated);
      toast.success(
        partText
          ? `已将 ${updated.bvid} 设为「${partText}」`
          : `已将 ${updated.bvid} 恢复为完整录播`,
      );
      return true;
    } catch (err) {
      toast.error(extractErrorMessage(err));
      return false;
    } finally {
      setSavingPartVideoIds((prev) => {
        const next = { ...prev };
        delete next[video.id];
        return next;
      });
    }
  };

  const handleAutoAssignParts = async (uploaderGroup: {
    key: string;
    uploaderName: string;
    videos: StreamVideoDto[];
    hasExistingParts: boolean;
  }) => {
    if (!stream || autoAssigningUploaderKey) return;
    const ordered = [...uploaderGroup.videos].sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    );
    const maxExisting = ordered.reduce(
      (max, v) => (v.partIndex != null && v.partIndex > max ? v.partIndex : max),
      0,
    );
    const targets = ordered.filter((v) => v.partIndex == null);
    if (targets.length === 0) return;

    if (maxExisting + targets.length > 99) {
      toast.error("分段编号超过上限（最多 99 段），请手动调整");
      return;
    }

    setAutoAssigningUploaderKey(uploaderGroup.key);
    let currentVideos = [...stream.videos];
    let updatedCount = 0;
    let firstError: string | null = null;
    try {
      for (let idx = 0; idx < targets.length; idx += 1) {
        const target = targets[idx];
        const nextPartIndex = maxExisting + idx + 1;
        try {
          const updated = await updateStreamVideo(stream.id, target.id, {
            partIndex: nextPartIndex,
          });
          currentVideos = currentVideos.map((v) =>
            v.id === updated.id ? updated : v,
          );
          onStreamReplaced({ ...stream, videos: currentVideos });
          updatedCount += 1;
        } catch (err) {
          if (!firstError) firstError = extractErrorMessage(err);
        }
      }

      if (updatedCount > 0 && !firstError) {
        toast.success(
          `已为「${uploaderGroup.uploaderName}」的 ${updatedCount} 条录播按顺序编段`,
        );
      } else if (updatedCount > 0 && firstError) {
        toast.error(
          `已编段 ${updatedCount} 条，其余失败：${firstError}`,
        );
      } else if (firstError) {
        toast.error(`编段失败：${firstError}`);
      }
    } finally {
      setAutoAssigningUploaderKey(null);
    }
  };

  const handlePrefillMissingPart = (partIndex: number) => {
    setPartIndexInput(String(partIndex));
    setBvidError(null);
    window.requestAnimationFrame(() => {
      bvidTextareaRef.current?.focus();
    });
  };

  const handleAddVideo = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!stream || addingVideo) return;

    const bvids = extractBvidsFromText(bvidInput);
    if (bvids.length === 0) {
      setBvidError("请输入有效的 BV 号（如 BV1xx411c7mD）或 B 站视频链接");
      return;
    }

    const rawPart = partIndexInput.trim();
    let startPart: number | null = null;
    if (rawPart) {
      if (!/^\d+$/.test(rawPart)) {
        setBvidError("起始段号需为 1–99 的整数，或留空");
        return;
      }
      const parsed = Number(rawPart);
      if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 99) {
        setBvidError("起始段号需为 1–99 的整数，或留空");
        return;
      }
      startPart = parsed;
    }

    if (bvids.length >= 2) {
      const basePart = startPart ?? 1;
      if (basePart + bvids.length - 1 > 99) {
        setBvidError(
          `从第 ${basePart} 段起批量添加 ${bvids.length} 条将超过 99 段上限`,
        );
        return;
      }
    }

    setBvidError(null);
    setAddingVideo(true);
    try {
      if (bvids.length === 1) {
        const created = await addStreamVideo(
          stream.id,
          startPart !== null
            ? { bvid: bvids[0], partIndex: startPart }
            : { bvid: bvids[0] },
        );
        const uploaderKey = getVideoUploaderGroupKey(created);
        const hasSameUploader = stream.videos.some(
          (v) => getVideoUploaderGroupKey(v) === uploaderKey,
        );
        onStreamReplaced({
          ...stream,
          videos: [created, ...stream.videos],
        });
        setBvidInput("");
        setPartIndexInput("");
        setPartBarExpanded(false);
        if (startPart !== null) {
          toast.success(
            `已补挂第 ${created.partIndex} 段录播 ${created.bvid}（${created.uploaderName}）`,
          );
        } else if (hasSameUploader) {
          toast.success(
            `已补挂录播 ${created.bvid}（${created.uploaderName}），同 UP 主已有其他录播，可在下方设为分段`,
          );
        } else {
          toast.success(`已补挂录播 ${created.bvid}（${created.uploaderName}）`);
        }
        return;
      }

      const basePart = startPart ?? 1;
      let currentVideos = [...stream.videos];
      const succeeded: StreamVideoDto[] = [];
      const failed: Array<{ bvid: string; error: string }> = [];

      for (let idx = 0; idx < bvids.length; idx += 1) {
        const bvid = bvids[idx];
        const partIndex = basePart + idx;
        try {
          const created = await addStreamVideo(stream.id, { bvid, partIndex });
          succeeded.push(created);
          currentVideos = [created, ...currentVideos];
          onStreamReplaced({
            ...stream,
            videos: currentVideos,
          });
        } catch (err) {
          failed.push({ bvid, error: extractErrorMessage(err) });
        }
      }

      if (failed.length === 0) {
        setBvidInput("");
        setPartIndexInput("");
        setPartBarExpanded(false);
        toast.success(
          `已批量补挂 ${succeeded.length} 段录播（第 ${basePart}–${basePart + succeeded.length - 1} 段）`,
        );
      } else if (succeeded.length > 0) {
        setBvidInput(failed.map((item) => item.bvid).join("\n"));
        setPartIndexInput("");
        setPartBarExpanded(false);
        toast.error(
          `成功 ${succeeded.length} 条，失败 ${failed.length} 条（${failed[0].bvid}：${failed[0].error}），失败 BV 已保留在输入框`,
        );
      } else {
        toast.error(
          `批量添加失败（${failed.length} 条）：${failed[0].error}`,
        );
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setAddingVideo(false);
    }
  };

  const parsedBvids = useMemo(
    () => extractBvidsFromText(bvidInput),
    [bvidInput],
  );

  const videoGroups = useMemo(
    () => groupStreamVideos(stream?.videos ?? []),
    [stream?.videos],
  );

  const missingGroups = useMemo(
    () => videoGroups.filter((group) => group.missingPartIndexes.length > 0),
    [videoGroups],
  );

  const unnumberedMultiUploaders = useMemo(() => {
    if (!stream) return [];
    const byUploader = new Map<string, StreamVideoDto[]>();
    for (const video of stream.videos) {
      const key = getVideoUploaderGroupKey(video);
      const list = byUploader.get(key) ?? [];
      list.push(video);
      byUploader.set(key, list);
    }
    const result: Array<{
      key: string;
      uploaderName: string;
      videos: StreamVideoDto[];
      hasExistingParts: boolean;
    }> = [];
    for (const [key, videos] of byUploader) {
      if (videos.length >= 2 && videos.some((v) => v.partIndex == null)) {
        result.push({
          key,
          uploaderName: videos[0].uploaderName,
          videos,
          hasExistingParts: videos.some((v) => v.partIndex != null),
        });
      }
    }
    return result;
  }, [stream]);

  const workTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const link of stream?.works ?? []) {
      map.set(link.workId, link.work.title);
    }
    return map;
  }, [stream]);

  const effectiveClipWorkId = useMemo(() => {
    if (!stream || stream.works.length === 0) return CLIP_WORK_NONE;
    if (
      clipWorkId !== CLIP_WORK_NONE &&
      stream.works.some((w) => w.workId === clipWorkId)
    ) {
      return clipWorkId;
    }
    return CLIP_WORK_NONE;
  }, [stream, clipWorkId]);

  const refreshStreamDetail = async (
    streamId: string,
    fallback: StreamDetailDto,
  ) => {
    try {
      const refreshed = await getStream(streamId);
      onStreamReplaced(refreshed);
    } catch {
      onStreamReplaced(fallback);
    }
  };

  const parsedClipBvids = useMemo(
    () => extractBvidsFromText(clipBvidInput),
    [clipBvidInput],
  );

  const handleAddClip = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!stream || addingClip) return;

    const bvids = extractBvidsFromText(clipBvidInput);
    if (bvids.length === 0) {
      setClipBvidError("请输入有效的 BV 号（如 BV1xx411c7mD）或 B 站视频链接");
      return;
    }

    const selectedWorkId =
      effectiveClipWorkId !== CLIP_WORK_NONE ? effectiveClipWorkId : null;

    setClipBvidError(null);
    setAddingClip(true);
    try {
      let currentClips = [...stream.clips];
      let createdCount = 0;
      let mergedCount = 0;
      const failed: Array<{ bvid: string; error: string }> = [];

      for (const bvid of bvids) {
        try {
          const { item, merged } = await createAdminClip({
            bvid,
            streamId: stream.id,
            workId: selectedWorkId,
          });
          if (merged) mergedCount += 1;
          else createdCount += 1;
          currentClips = currentClips.some((c) => c.id === item.id)
            ? currentClips.map((c) => (c.id === item.id ? item : c))
            : [item, ...currentClips];
        } catch (err) {
          failed.push({ bvid, error: extractErrorMessage(err) });
        }
      }

      const succeededCount = createdCount + mergedCount;
      if (succeededCount > 0) {
        await refreshStreamDetail(stream.id, {
          ...stream,
          clips: currentClips,
        });
      }

      if (failed.length === 0) {
        setClipBvidInput("");
        if (bvids.length === 1) {
          toast.success(mergedCount > 0 ? "已合并关联该切片" : "已添加切片");
        } else if (mergedCount > 0 && createdCount > 0) {
          toast.success(
            `已批量处理 ${succeededCount} 条切片（新增 ${createdCount}，合并 ${mergedCount}）`,
          );
        } else if (mergedCount > 0) {
          toast.success(`已批量合并关联 ${mergedCount} 条切片`);
        } else {
          toast.success(`已批量添加 ${createdCount} 条切片`);
        }
      } else if (succeededCount > 0) {
        setClipBvidInput(failed.map((item) => item.bvid).join("\n"));
        toast.error(
          `成功 ${succeededCount} 条，失败 ${failed.length} 条（${failed[0].bvid}：${failed[0].error}），失败 BV 已保留在输入框`,
        );
      } else {
        toast.error(
          bvids.length === 1
            ? failed[0].error
            : `批量添加失败（${failed.length} 条）：${failed[0].error}`,
        );
      }
    } finally {
      setAddingClip(false);
    }
  };

  const handleUpdateClipWork = async (
    clip: ClipDto,
    nextWorkId: string | null,
  ) => {
    if (!stream || busyClipIds[clip.id] || clip.workId === nextWorkId) return;
    setBusyClipIds((prev) => ({ ...prev, [clip.id]: true }));
    try {
      const updated = await updateAdminClip(clip.id, { workId: nextWorkId });
      await refreshStreamDetail(stream.id, {
        ...stream,
        clips: stream.clips.map((c) => (c.id === updated.id ? updated : c)),
      });
      const workTitle = nextWorkId ? workTitleById.get(nextWorkId) : null;
      toast.success(
        workTitle ? `已将切片归属至《${workTitle}》` : "已取消切片作品绑定",
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setBusyClipIds((prev) => {
        const next = { ...prev };
        delete next[clip.id];
        return next;
      });
    }
  };

  const handleToggleClipAvailability = async (
    clip: ClipDto,
    nextAvailability: VideoAvailability,
  ) => {
    if (
      !stream ||
      busyClipIds[clip.id] ||
      clip.availability === nextAvailability
    ) {
      return;
    }
    setBusyClipIds((prev) => ({ ...prev, [clip.id]: true }));
    try {
      const updated = await updateAdminClip(clip.id, {
        availability: nextAvailability,
      });
      await refreshStreamDetail(stream.id, {
        ...stream,
        clips: stream.clips.map((c) => (c.id === updated.id ? updated : c)),
      });
      toast.success(
        nextAvailability === "active"
          ? "已将切片恢复为可用"
          : "已将切片标记为已失效",
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setBusyClipIds((prev) => {
        const next = { ...prev };
        delete next[clip.id];
        return next;
      });
    }
  };

  const handleChangeStatus = async (
    nextStatus: StreamStatus,
    closeAfter = false,
  ) => {
    if (!stream || stream.status === nextStatus) return;
    const prevStatus = stream.status;
    setStatusBusy(nextStatus);
    try {
      const updated = await updateStreamStatus(stream.id, nextStatus);
      onStreamStatusChanged(updated, prevStatus, closeAfter);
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

  const handlePublishDraftInQueue = async () => {
    if (!stream || stream.status !== "draft") return;
    const prevStatus = stream.status;
    setStatusBusy("published");
    try {
      const updated = await updateStreamStatus(stream.id, "published");
      onPublishAndAdvance(updated, prevStatus);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setStatusBusy(null);
    }
  };

  const dialogBusy = Boolean(
    savingTitle ||
      savingTime ||
      addingVideo ||
      autoAssigningUploaderKey ||
      addingClip ||
      addingTag ||
      statusBusy,
  );
  const canNavigate = currentIndex >= 0 && totalCount > 1;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < totalCount - 1;
  const isDraftQueueMode =
    Boolean(stream) && stream?.status === "draft" && currentIndex >= 0;
  const hasOtherDraftsInQueue = isDraftQueueMode && totalCount > 1;

  publishActionRef.current = () => {
    if (isDraftQueueMode) {
      void handlePublishDraftInQueue();
    } else {
      void handleChangeStatus("published", true);
    }
  };

  useEffect(() => {
    if (!stream) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (dialogBusy || e.defaultPrevented || e.isComposing) return;

      if (canNavigate && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (e.key === "ArrowLeft" && hasPrev) {
          e.preventDefault();
          onNavigate(-1);
        } else if (e.key === "ArrowRight" && hasNext) {
          e.preventDefault();
          onNavigate(1);
        }
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key === "Enter" &&
        stream.status === "draft" &&
        !timePopoverOpen &&
        !workSearchFocused &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        publishActionRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    stream,
    canNavigate,
    dialogBusy,
    hasPrev,
    hasNext,
    onNavigate,
    timePopoverOpen,
    workSearchFocused,
  ]);

  const statusMeta = stream ? STREAM_STATUS_META[stream.status] : null;
  const compactDuration = stream
    ? formatDurationPadded(stream.durationSec)
    : null;
  const trimmedNewTag = newTagInput.trim();
  const normalizedNewTag = trimmedNewTag.toLowerCase();
  const isExactStreamTag = Boolean(
    trimmedNewTag && stream?.quickTags.includes(trimmedNewTag),
  );
  const isExactLibraryTagOnly = Boolean(
    trimmedNewTag &&
      !isExactStreamTag &&
      quickTagOptions.includes(trimmedNewTag),
  );
  const parsedStartPart = /^\d+$/.test(partIndexInput.trim())
    ? Number(partIndexInput.trim())
    : null;
  const validStartPart =
    parsedStartPart !== null && parsedStartPart >= 1 && parsedStartPart <= 99
      ? parsedStartPart
      : null;
  const batchStartPart = validStartPart ?? 1;
  const isMultilineBvidInput =
    bvidInput.includes("\n") || parsedBvids.length >= 2;
  const showPartControlBar =
    partBarExpanded || parsedBvids.length >= 2 || Boolean(partIndexInput);
  const isMultilineClipInput =
    clipBvidInput.includes("\n") || parsedClipBvids.length >= 2;

  return (
    <Dialog
      open={Boolean(stream)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !dialogBusy) {
          onClose();
        }
      }}
    >
      <DialogContent
        size="4xl"
        closeLabel="关闭编辑场次弹窗"
        className="lg:h-[min(88vh,780px)]"
        onOpenAutoFocus={(event) => {
          const target = initialBvid ? "videos" : initialFocus;
          if (!target) return;
          event.preventDefault();
          focusQuickTarget(target);
        }}
      >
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
                          直播记录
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

                {formattedAiDraftJson ? (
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
                        <span>AI 原始数据</span>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-96 p-3 space-y-2">
                      <p className="text-xs font-semibold text-ink">
                        AI 原始数据
                      </p>
                      <pre className="rounded-md bg-surface-muted p-2.5 text-[11px] font-mono text-ink-secondary overflow-x-auto max-h-56 whitespace-pre-wrap break-all">
                        {formattedAiDraftJson}
                      </pre>
                    </PopoverContent>
                  </Popover>
                ) : null}
              </div>
            </div>

            {/* 主体左右双栏（1px 细竖线分割，各自独立滚动） */}
            <div className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:min-h-[360px]">
              {/* 左栏 · AI 摘要、关联作品与快捷标签 */}
              <div className="min-w-0 p-5 sm:p-6 space-y-5 lg:overflow-y-auto">
                {aiDraft?.summary ? (
                  <div className="rounded-md bg-surface-muted/55 px-3 py-2 flex items-start gap-2 min-w-0">
                    <Sparkles
                      className="size-3.5 text-ink-muted mt-0.5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-[11px] font-medium text-ink-muted">
                        AI 摘要
                      </p>
                      <p className="text-xs text-ink-secondary leading-relaxed break-words">
                        {aiDraft.summary}
                      </p>
                    </div>
                  </div>
                ) : null}

                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                      关联作品
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-ink-muted">
                      {stream.works.length}
                    </span>
                  </div>

                  {/* 统一作品搜索栏（置顶 + 浮层下拉，避免挤压下方已关联作品与快捷标签） */}
                  <div className="relative">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <input
                        ref={workSearchInputRef}
                        type="search"
                        role="combobox"
                        aria-label="搜索库内或外部作品"
                        aria-expanded={showWorkResults}
                        aria-controls="edit-stream-work-suggestions"
                        aria-autocomplete="list"
                        aria-activedescendant={
                          showWorkResults && safeWorkSuggestionIndex >= 0
                            ? `edit-stream-work-option-${displayedWorkSuggestions[safeWorkSuggestionIndex].id}`
                            : undefined
                        }
                        value={workSearchInput}
                        onFocus={() => {
                          if (workSearchBlurTimerRef.current !== null) {
                            window.clearTimeout(workSearchBlurTimerRef.current);
                            workSearchBlurTimerRef.current = null;
                          }
                          setWorkSearchFocused(true);
                        }}
                        onBlur={() => {
                          if (workSearchBlurTimerRef.current !== null) {
                            window.clearTimeout(workSearchBlurTimerRef.current);
                          }
                          workSearchBlurTimerRef.current = window.setTimeout(
                            () => {
                              workSearchBlurTimerRef.current = null;
                              setWorkSearchFocused(false);
                            },
                            150,
                          );
                        }}
                        onChange={(e) => setWorkSearchInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing) return;
                          if (e.key === "ArrowDown") {
                            if (displayedWorkSuggestions.length > 0) {
                              e.preventDefault();
                              if (!workSearchFocused) {
                                setWorkSearchFocused(true);
                                setActiveWorkSuggestionIndex(0);
                              } else {
                                setActiveWorkSuggestionIndex(
                                  (prev) =>
                                    (prev + 1) %
                                    displayedWorkSuggestions.length,
                                );
                              }
                            }
                            return;
                          }
                          if (e.key === "ArrowUp") {
                            if (displayedWorkSuggestions.length > 0) {
                              e.preventDefault();
                              if (!workSearchFocused) {
                                setWorkSearchFocused(true);
                                setActiveWorkSuggestionIndex(
                                  displayedWorkSuggestions.length - 1,
                                );
                              } else {
                                setActiveWorkSuggestionIndex(
                                  (prev) =>
                                    (prev - 1 + displayedWorkSuggestions.length) %
                                    displayedWorkSuggestions.length,
                                );
                              }
                            }
                            return;
                          }
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (!showWorkResults) {
                              setWorkSearchFocused(true);
                              return;
                            }
                            if (displayedWorkSuggestions.length > 0) {
                              const target =
                                safeWorkSuggestionIndex >= 0
                                  ? displayedWorkSuggestions[
                                      safeWorkSuggestionIndex
                                    ]
                                  : undefined;
                              if (target && !linkingWorkId) {
                                void handleQuickLinkWork(target);
                              }
                            } else if (trimmedWorkQuery) {
                              onOpenExternalWorkPicker(stream, trimmedWorkQuery);
                            }
                            return;
                          }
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
                      <div className="absolute inset-x-0 top-full mt-1.5 z-20 max-h-64 overflow-y-auto rounded-md border border-line bg-surface shadow-popover">
                        {displayedWorkSuggestions.length > 0 ? (
                          <div>
                            {!trimmedWorkQuery ? (
                              <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-ink-muted select-none">
                                {recentWorkSuggestionsMeta.label}
                              </div>
                            ) : null}
                            <div
                              id="edit-stream-work-suggestions"
                              role="listbox"
                              aria-label={
                                trimmedWorkQuery
                                  ? "库内匹配作品"
                                  : recentWorkSuggestionsMeta.label
                              }
                              className="p-1 divide-y divide-line/50"
                            >
                              {displayedWorkSuggestions.map((work, idx) => {
                                const isActive =
                                  idx === safeWorkSuggestionIndex;
                                const subInfo = getWorkSuggestionSubInfo(work);
                                return (
                                  <button
                                    key={work.id}
                                    id={`edit-stream-work-option-${work.id}`}
                                    type="button"
                                    role="option"
                                    aria-selected={isActive}
                                    disabled={linkingWorkId === work.id}
                                    onMouseEnter={() =>
                                      setActiveWorkSuggestionIndex(idx)
                                    }
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() =>
                                      void handleQuickLinkWork(work)
                                    }
                                    className={cn(
                                      "w-full text-left px-2 py-1.5 rounded-[4px] flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors whitespace-nowrap",
                                      isActive
                                        ? "bg-surface-muted"
                                        : "hover:bg-surface-muted",
                                    )}
                                  >
                                    <span className="flex items-center gap-1.5 min-w-0 flex-1">
                                      <span className="font-medium text-ink truncate">
                                        {work.title}
                                      </span>
                                      <Badge className="shrink-0">
                                        {getWorkCategoryLabel(work.category)}
                                      </Badge>
                                      {subInfo ? (
                                        <span
                                          className={cn(
                                            "text-[11px] text-ink-muted truncate",
                                            subInfo.mono &&
                                              "font-mono tabular-nums",
                                            subInfo.compact
                                              ? "shrink-0"
                                              : "min-w-0 max-w-[38%]",
                                          )}
                                        >
                                          {subInfo.text}
                                        </span>
                                      ) : null}
                                    </span>
                                    <span className="text-ink-secondary shrink-0 inline-flex items-center gap-1">
                                      {linkingWorkId === work.id ? (
                                        <Loader2 className="size-3 animate-spin" />
                                      ) : (
                                        <Plus
                                          className="size-3"
                                          strokeWidth={2}
                                        />
                                      )}
                                      关联
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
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
                          className={cn(
                            "w-full flex items-center justify-between gap-2 bg-surface-muted/45 px-3 py-2 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer",
                            (displayedWorkSuggestions.length > 0 ||
                              Boolean(trimmedWorkQuery)) &&
                              "border-t border-line",
                          )}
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

                  {/* 未高置信命中的待确认新作品候选词 */}
                  {aiDraft && aiDraft.unresolvedNewWorks.length > 0 ? (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-ink-muted">
                        待确认新作品（点击带入搜索）
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {aiDraft.unresolvedNewWorks.map((item) => {
                          const reasonLabel = getUnresolvedWorkReasonLabel(
                            item.reason,
                          );
                          const candidatePreview = item.topCandidates
                            .slice(0, 3)
                            .map((c) => c.title)
                            .join(" / ");
                          const tooltipText =
                            [
                              reasonLabel ? `原因：${reasonLabel}` : null,
                              candidatePreview
                                ? `候选：${candidatePreview}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join("；") ||
                            `点击带入搜索「${item.queryTitle}」`;

                          return (
                            <span
                              key={item.queryTitle}
                              className="inline-flex items-center max-w-full rounded-md border border-dashed border-line-strong/80 bg-surface-muted/45 text-xs overflow-hidden"
                            >
                              <button
                                type="button"
                                title={tooltipText}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  if (workSearchBlurTimerRef.current !== null) {
                                    window.clearTimeout(
                                      workSearchBlurTimerRef.current,
                                    );
                                    workSearchBlurTimerRef.current = null;
                                  }
                                  setWorkSearchInput(item.queryTitle);
                                  setWorkSearchFocused(true);
                                  window.requestAnimationFrame(() => {
                                    workSearchInputRef.current?.focus();
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 min-w-0 text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                              >
                                <Sparkles
                                  className="size-3 shrink-0 text-ink-muted"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                <span className="truncate max-w-[180px] font-medium">
                                  {item.queryTitle}
                                </span>
                                {item.category ? (
                                  <span className="shrink-0 text-[10px] text-ink-muted">
                                    {getWorkCategoryLabel(item.category)}
                                  </span>
                                ) : null}
                              </button>
                              <span
                                aria-hidden="true"
                                className="h-3.5 w-px bg-line-strong/60 shrink-0"
                              />
                              <button
                                type="button"
                                aria-label={`用「${item.queryTitle}」去外部库检索`}
                                title={`用「${item.queryTitle}」去外部库检索`}
                                onClick={() =>
                                  onOpenExternalWorkPicker(
                                    stream,
                                    item.queryTitle,
                                  )
                                }
                                className="inline-flex items-center justify-center px-1.5 py-0.5 text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                              >
                                <ArrowUpRight
                                  className="size-3"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {stream.works.length > 0 ? (
                    <div className="divide-y divide-line/70">
                      {stream.works.map((link) => {
                        const draft = workDrafts[link.workId] ?? {
                          progressNote: "",
                        };
                        const isBusy = busyWorkId === link.workId;
                        const isGame = isGameCategory(link.work.category);
                        const isAutoCreated = autoCreatedWorkIdSet.has(
                          link.workId,
                        );
                        const nextEpisode = (link.work.currentEpisode ?? 0) + 1;
                        const canSuggestNextEp =
                          !isGame &&
                          (link.work.totalEpisodes === null ||
                            nextEpisode <= link.work.totalEpisodes);
                        const progressPlaceholder = isGame
                          ? "本场阶段/备注，如：序章～虎先锋"
                          : canSuggestNextEp &&
                              link.work.currentEpisode !== null &&
                              link.work.currentEpisode > 0
                            ? `如 EP${nextEpisode} 或 EP${nextEpisode}-${nextEpisode + 1}`
                            : "本场范围（如 EP1-2、第一章）";

                        return (
                          <div
                            key={link.workId}
                            className="group py-2 first:pt-0 last:pb-0 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between min-w-0"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <CoverMedia
                                sizePreset="thumb"
                                sizes="44px"
                                coverUrl={link.work.coverUrl}
                                posterUrl={link.work.posterUrl}
                                title={link.work.title}
                                className="w-11 shrink-0 rounded-[4px]"
                              />
                              <div className="min-w-0 flex-1 space-y-0.5">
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
                                  {isAutoCreated ? (
                                    <span
                                      title="由自动采集新建，请核对或换源/删除"
                                      className="shrink-0 rounded bg-accent-soft px-1.5 py-0 text-[10px] font-medium leading-4 text-accent-soft-text"
                                    >
                                      AI 新建
                                    </span>
                                  ) : null}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                                  {isGame ? (
                                    link.work.progressSummary ? (
                                      <span
                                        title={link.work.progressSummary}
                                        className="text-[11px] text-ink-muted truncate"
                                      >
                                        {link.work.progressSummary}
                                      </span>
                                    ) : null
                                  ) : (
                                    <span className="text-[11px] font-mono tabular-nums text-ink-muted shrink-0">
                                      总进度 {link.work.currentEpisode ?? 0}
                                      {link.work.totalEpisodes !== null
                                        ? ` / ${link.work.totalEpisodes}`
                                        : ""}
                                    </span>
                                  )}
                                  {isAutoCreated ? (
                                    <span className="inline-flex items-center gap-1.5 shrink-0 text-xs">
                                      {!isGame || link.work.progressSummary ? (
                                        <span
                                          aria-hidden="true"
                                          className="text-line-strong"
                                        >
                                          ·
                                        </span>
                                      ) : null}
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          onRequestRebindWork(link.work)
                                        }
                                        className="text-ink-muted hover:text-ink underline-offset-2 hover:underline transition-colors cursor-pointer disabled:opacity-40"
                                      >
                                        换源
                                      </button>
                                      <span
                                        aria-hidden="true"
                                        className="text-line-strong"
                                      >
                                        ·
                                      </span>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          onRequestDeleteWork(link.work)
                                        }
                                        className="text-ink-muted hover:text-status-danger underline-offset-2 hover:underline transition-colors cursor-pointer disabled:opacity-40"
                                      >
                                        删除误建
                                      </button>
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>

                            {/* 右侧静默内联输入（回车或失焦自动保存） */}
                            <div className="flex items-center gap-1 shrink-0 pl-13 sm:pl-0">
                              {!isGame &&
                              canSuggestNextEp &&
                              !draft.progressNote.trim() ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  title={`一键填入 EP${nextEpisode}`}
                                  aria-label={`一键填入《${link.work.title}》进度 EP${nextEpisode}`}
                                  onClick={() => {
                                    const nextValue = `EP${nextEpisode}`;
                                    setWorkDrafts((prev) => ({
                                      ...prev,
                                      [link.workId]: {
                                        ...draft,
                                        progressNote: nextValue,
                                      },
                                    }));
                                    void commitWorkProgress(link, nextValue);
                                  }}
                                  className="h-6 px-1.5 rounded border border-line bg-surface-muted/60 text-[11px] font-mono tabular-nums text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                                >
                                  +EP{nextEpisode}
                                </button>
                              ) : null}

                              <input
                                type="text"
                                aria-label={
                                  isGame
                                    ? `《${link.work.title}》本场阶段/备注`
                                    : `《${link.work.title}》本场范围`
                                }
                                placeholder={progressPlaceholder}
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
                                className={cn(
                                  "h-6 rounded border border-transparent bg-transparent px-1.5 text-xs text-ink-secondary placeholder:text-ink-muted/60 hover:bg-surface-muted focus:border-line-strong focus:bg-surface focus:text-ink focus:outline-none transition-colors",
                                  isGame ? "w-36 sm:w-44" : "w-24 sm:w-28",
                                )}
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
                      暂未关联作品，可在上方搜索库内作品或直接去外部库检索新建。
                    </p>
                  )}
                </section>

                {/* 快捷标签行（支持随时行内创建并自动加入常用快捷标签库） */}
                <section className="border-t border-line pt-4 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                      快捷标签
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-ink-muted">
                      {stream.quickTags.length}
                    </span>
                  </div>
                  <form
                    onSubmit={(e) => void handleAddCustomTag(e)}
                    className="flex items-center gap-1.5 w-full"
                  >
                    <input
                      type="text"
                      maxLength={100}
                      aria-label="输入新快捷标签"
                      value={newTagInput}
                      disabled={addingTag}
                      onChange={(e) => setNewTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === "Enter") {
                          e.preventDefault();
                          if (!isExactStreamTag) {
                            void handleAddCustomTag();
                          }
                        }
                      }}
                      placeholder="+ 输入新标签，回车添加"
                      className="flex h-8 min-w-0 flex-1 rounded-md border border-dashed border-line-strong/80 bg-transparent px-2.5 text-base sm:text-[13px] text-ink placeholder:text-ink-muted transition-colors duration-150 hover:border-line-strong hover:bg-surface-muted/40 focus:border-solid focus:border-line-strong focus:bg-surface focus:outline-none disabled:opacity-55"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      size="sm"
                      disabled={
                        addingTag || !trimmedNewTag || isExactStreamTag
                      }
                      className="h-8 px-2.5 text-xs shrink-0"
                    >
                      {addingTag ? (
                        <Loader2
                          className="size-3 animate-spin"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : isExactStreamTag || isExactLibraryTagOnly ? (
                        <Check
                          className="size-3"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      ) : (
                        <Plus
                          className="size-3"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      )}
                      {isExactStreamTag
                        ? "已在场"
                        : isExactLibraryTagOnly
                          ? "勾选"
                          : "添加"}
                    </Button>
                  </form>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {mergedTagOptions.map((tag) => {
                      const active = stream.quickTags.includes(tag);
                      const busy = togglingTag === tag;
                      const isMatch =
                        Boolean(trimmedNewTag) &&
                        tag.toLowerCase().includes(normalizedNewTag);
                      const isDimmed = Boolean(trimmedNewTag) && !isMatch;
                      return (
                        <button
                          key={tag}
                          type="button"
                          disabled={busy || addingTag}
                          onClick={() => void handleToggleQuickTag(tag)}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium cursor-pointer transition-all duration-150",
                            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                            active
                              ? cn(
                                  "border-accent bg-accent text-accent-ink",
                                  isMatch &&
                                    "ring-1 ring-accent ring-offset-1 ring-offset-surface",
                                )
                              : isMatch
                                ? "border-accent/60 bg-surface-muted text-ink ring-1 ring-accent/40"
                                : "border-transparent bg-surface-muted/70 text-ink-secondary hover:bg-surface-muted hover:text-ink",
                            isDimmed && "opacity-45",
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

              {/* 右栏 · 顶部固定 Tab 栏 + 录播源 / 相关切片独立面板 */}
              <div className="min-w-0 border-t border-line lg:border-t-0 lg:border-l lg:flex lg:flex-col lg:min-h-0 lg:overflow-hidden">
                {/* 顶部固定下划线 Tab 栏 */}
                <div
                  role="tablist"
                  aria-label="切换录播源与相关切片"
                  className="shrink-0 flex items-center gap-4 border-b border-line px-5 pt-3.5 sm:px-6"
                >
                  <button
                    id="edit-stream-tab-videos"
                    type="button"
                    role="tab"
                    aria-selected={rightTab === "videos"}
                    aria-controls="edit-stream-panel-videos"
                    onClick={() => setRightTab("videos")}
                    className={cn(
                      "relative pb-2.5 text-[13px] whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      rightTab === "videos"
                        ? "text-ink font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-accent"
                        : "text-ink-muted hover:text-ink font-normal",
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span>录播源</span>
                      <span className="text-[11px] font-mono tabular-nums text-ink-muted font-normal">
                        {stream.videos.length}
                      </span>
                      {missingGroups.length > 0 ? (
                        <span
                          title="存在缺段录播"
                          aria-label="存在缺段录播"
                          className="size-1.5 rounded-full bg-status-warn shrink-0"
                        />
                      ) : null}
                    </span>
                  </button>

                  <button
                    id="edit-stream-tab-clips"
                    type="button"
                    role="tab"
                    aria-selected={rightTab === "clips"}
                    aria-controls="edit-stream-panel-clips"
                    onClick={() => {
                      setRightTab("clips");
                      setBvidError(null);
                    }}
                    className={cn(
                      "relative pb-2.5 text-[13px] whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      rightTab === "clips"
                        ? "text-ink font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-accent"
                        : "text-ink-muted hover:text-ink font-normal",
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span>相关切片</span>
                      <span className="text-[11px] font-mono tabular-nums text-ink-muted font-normal">
                        {stream.clips.length}
                      </span>
                    </span>
                  </button>
                </div>

                {/* 面板 ①：录播源（顶部表单固定 + 下方列表独立滚动） */}
                {rightTab === "videos" ? (
                  <div
                    id="edit-stream-panel-videos"
                    role="tabpanel"
                    aria-labelledby="edit-stream-tab-videos"
                    className="min-w-0 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col lg:overflow-hidden"
                  >
                    <form
                      onSubmit={(e) => void handleAddVideo(e)}
                      noValidate
                      className="shrink-0 space-y-1.5 border-b border-line px-5 py-3.5 sm:px-6"
                    >
                      <div className="flex items-start gap-1.5 min-w-0">
                        <Textarea
                          ref={bvidTextareaRef}
                          rows={isMultilineBvidInput ? 2 : 1}
                          aria-label="粘贴 1 个或多个 BV 号或 B 站链接"
                          aria-invalid={Boolean(bvidError)}
                          value={bvidInput}
                          disabled={addingVideo}
                          onChange={(e) => {
                            setBvidInput(e.target.value);
                            if (bvidError) setBvidError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing) return;
                            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                              e.preventDefault();
                              void handleAddVideo();
                              return;
                            }
                            if (
                              !e.shiftKey &&
                              !e.metaKey &&
                              !e.ctrlKey &&
                              e.key === "Enter" &&
                              !bvidInput.includes("\n") &&
                              parsedBvids.length <= 1
                            ) {
                              e.preventDefault();
                              void handleAddVideo();
                            }
                          }}
                          placeholder="贴 B 站录播链接或 BV 号（支持粘贴多个）"
                          className={cn(
                            "flex-1 min-w-0 font-mono placeholder:font-sans resize-none",
                            isMultilineBvidInput
                              ? "min-h-[54px] max-h-28 px-2.5 py-1.5 text-xs leading-relaxed overflow-y-auto"
                              : "h-8 min-h-8 px-2.5 py-1.5 text-base sm:text-[13px] leading-[18px] overflow-hidden",
                          )}
                        />

                        <button
                          type="button"
                          disabled={addingVideo}
                          aria-expanded={showPartControlBar}
                          title="按分段号添加录播"
                          onClick={() => {
                            if (showPartControlBar && parsedBvids.length < 2) {
                              setPartBarExpanded(false);
                              if (partIndexInput) {
                                setPartIndexInput("");
                              }
                            } else {
                              setPartBarExpanded((prev) => !prev);
                            }
                          }}
                          className={cn(
                            "inline-flex items-center gap-1 h-8 px-2 rounded-md border text-xs font-medium shrink-0 transition-colors duration-150 cursor-pointer disabled:opacity-50",
                            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                            showPartControlBar || Boolean(partIndexInput)
                              ? "border-accent/60 bg-surface-muted text-ink"
                              : "border-line bg-surface text-ink-secondary hover:bg-surface-muted hover:text-ink",
                          )}
                        >
                          <Layers
                            className="size-3.5 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>分段</span>
                        </button>

                        <Button
                          type="submit"
                          size="sm"
                          disabled={addingVideo || !bvidInput.trim()}
                          className="shrink-0 h-8 px-3"
                        >
                          {addingVideo ? (
                            <Loader2
                              className="size-3.5 animate-spin"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          ) : null}
                          {parsedBvids.length >= 2
                            ? `批量添加（${parsedBvids.length}）`
                            : "添加"}
                        </Button>
                      </div>

                      {showPartControlBar ? (
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <label
                            htmlFor="edit-stream-part-index"
                            className="shrink-0 text-[11px] text-ink-muted select-none"
                          >
                            {parsedBvids.length >= 2 ? "起始段号" : "段号"}
                          </label>
                          <div className="relative inline-flex items-center shrink-0">
                            <Input
                              id="edit-stream-part-index"
                              type="number"
                              min={1}
                              max={99}
                              step={1}
                              inputMode="numeric"
                              value={partIndexInput}
                              disabled={addingVideo}
                              onChange={(e) => {
                                setPartIndexInput(e.target.value);
                                if (bvidError) setBvidError(null);
                              }}
                              placeholder={
                                parsedBvids.length >= 2 ? "1" : "选填"
                              }
                              className="h-7 w-14 px-1.5 text-center font-mono tabular-nums text-xs placeholder:font-sans"
                            />
                            {partIndexInput ? (
                              <button
                                type="button"
                                aria-label="清除段号"
                                disabled={addingVideo}
                                onClick={() => setPartIndexInput("")}
                                className="ml-0.5 inline-flex size-5 items-center justify-center rounded text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                              >
                                <X
                                  className="size-3"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              </button>
                            ) : null}
                          </div>
                          <span className="text-[11px] text-ink-muted truncate tabular-nums">
                            {parsedBvids.length >= 2
                              ? `识别 ${parsedBvids.length} 个 BV · 第 ${batchStartPart}–${batchStartPart + parsedBvids.length - 1} 段`
                              : validStartPart !== null
                                ? `按第 ${validStartPart} 段添加`
                                : "留空=完整版"}
                          </span>
                        </div>
                      ) : null}

                      {bvidError ? (
                        <p className="text-[11px] text-status-danger">
                          {bvidError}
                        </p>
                      ) : null}
                    </form>

                    <div className="min-w-0 lg:flex-1 lg:min-h-0 lg:overflow-y-auto">
                      {stream.videos.length === 0 ? (
                        <p className="px-5 py-4 sm:px-6 text-xs text-ink-muted">
                          本场暂无录播源，可粘贴 1 个或多个 B 站链接 / BV 号添加。
                        </p>
                      ) : (
                        <div>
                          {/* 缺段即时提醒横幅 */}
                          {missingGroups.length > 0 ? (
                            <div
                              role="status"
                              className="border-b border-status-warn-border bg-status-warn-soft/75 px-5 py-2 sm:px-6 space-y-1"
                            >
                              {missingGroups.map((group) => (
                                <p
                                  key={group.id}
                                  className="flex items-start gap-1.5 text-[11px] leading-snug text-status-warn"
                                >
                                  <AlertTriangle
                                    className="size-3.5 shrink-0 mt-0.5"
                                    strokeWidth={1.9}
                                    aria-hidden="true"
                                  />
                                  <span>
                                    <span className="font-medium">
                                      {group.uploaderName}
                                    </span>
                                    ：检测到
                                    {formatMissingPartsSummary(
                                      group.missingPartIndexes,
                                    )}
                                    （中间留空，前台将提示缺失）
                                  </span>
                                </p>
                              ))}
                            </div>
                          ) : null}

                          {/* 同 UP 主多条录播含未编段号：一键顺延/按顺序编段 */}
                          {unnumberedMultiUploaders.length > 0 ? (
                            <div className="divide-y divide-line border-b border-line bg-surface-muted/40">
                              {unnumberedMultiUploaders.map((item) => {
                                const isAssigning =
                                  autoAssigningUploaderKey === item.key;
                                return (
                                  <div
                                    key={item.key}
                                    className="flex items-center justify-between gap-2 px-5 py-2 sm:px-6"
                                  >
                                    <span className="flex items-center gap-1.5 text-[11px] text-ink-secondary min-w-0">
                                      <ListOrdered
                                        className="size-3.5 shrink-0 text-ink-muted"
                                        strokeWidth={1.75}
                                        aria-hidden="true"
                                      />
                                      <span className="truncate">
                                        「{item.uploaderName}」有{" "}
                                        {item.videos.length} 条录播含未编段号
                                      </span>
                                    </span>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      disabled={
                                        Boolean(autoAssigningUploaderKey) ||
                                        addingVideo
                                      }
                                      onClick={() =>
                                        void handleAutoAssignParts(item)
                                      }
                                      className="h-6 px-2 text-[11px] shrink-0"
                                    >
                                      {isAssigning ? (
                                        <Loader2
                                          className="size-3 animate-spin"
                                          aria-hidden="true"
                                        />
                                      ) : null}
                                      {item.hasExistingParts
                                        ? "按顺序补全段号"
                                        : "按当前顺序编为分段"}
                                    </Button>
                                  </div>
                                );
                              })}
                            </div>
                          ) : null}

                          {/* 按源组分段预览 */}
                          <div className="divide-y divide-line">
                            {videoGroups.map((group) => {
                              if (group.kind === "single") {
                                const video = group.videos[0];
                                return (
                                  <InboxVideoRow
                                    key={video.id}
                                    video={video}
                                    linkedWorks={stream.works}
                                    className="px-5 sm:px-6 py-2.5 first:pt-2.5 last:pb-2.5 transition-colors duration-150 hover:bg-surface-elevated/65"
                                    syncing={Boolean(syncingVideoIds[video.id])}
                                    togglingAvailability={Boolean(
                                      togglingVideoIds[video.id],
                                    )}
                                    savingPart={Boolean(
                                      savingPartVideoIds[video.id],
                                    )}
                                    savingAnchorWorkId={
                                      savingAnchorByVideo[video.id] ?? null
                                    }
                                    onSync={(target) =>
                                      void handleSyncVideo(target)
                                    }
                                    onToggleAvailability={(
                                      target,
                                      nextAvailability,
                                    ) =>
                                      void handleToggleVideoAvailability(
                                        target,
                                        nextAvailability,
                                      )
                                    }
                                    onSavePart={(target, input) =>
                                      handleSaveVideoPart(target, input)
                                    }
                                    onSaveAnchor={(
                                      target,
                                      workId,
                                      workTitle,
                                      nextAnchor,
                                    ) =>
                                      void handleSaveVideoAnchor(
                                        target,
                                        workId,
                                        workTitle,
                                        nextAnchor,
                                      )
                                    }
                                    onRequestDelete={(target) =>
                                      onRequestDeleteVideo(stream.id, target)
                                    }
                                  />
                                );
                              }

                              const groupMissingText =
                                formatMissingPartsSummary(
                                  group.missingPartIndexes,
                                );

                              return (
                                <div key={group.id} className="min-w-0">
                                  <div className="flex items-center justify-between gap-2 bg-surface-muted/45 px-5 py-1.5 sm:px-6 border-b border-line/70">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <Layers
                                        className="size-3 shrink-0 text-ink-muted"
                                        strokeWidth={1.75}
                                        aria-hidden="true"
                                      />
                                      <span
                                        title={group.uploaderName}
                                        className="text-xs font-medium text-ink truncate"
                                      >
                                        {group.uploaderName}
                                      </span>
                                      <span className="shrink-0 text-[11px] font-mono tabular-nums text-ink-muted">
                                        分段 · {group.videos.length}/
                                        {group.declaredPartCount} 段
                                      </span>
                                    </div>
                                    {groupMissingText ? (
                                      <Badge
                                        variant="warn"
                                        className="shrink-0"
                                      >
                                        {groupMissingText}
                                      </Badge>
                                    ) : null}
                                  </div>

                                  <div className="divide-y divide-line/70">
                                    {group.slots.map((slot) => {
                                      if (slot.kind === "video") {
                                        const video = slot.video;
                                        return (
                                          <InboxVideoRow
                                            key={video.id}
                                            video={video}
                                            linkedWorks={stream.works}
                                            className="px-5 sm:px-6 py-2.5 first:pt-2.5 last:pb-2.5 transition-colors duration-150 hover:bg-surface-elevated/65"
                                            syncing={Boolean(
                                              syncingVideoIds[video.id],
                                            )}
                                            togglingAvailability={Boolean(
                                              togglingVideoIds[video.id],
                                            )}
                                            savingPart={Boolean(
                                              savingPartVideoIds[video.id],
                                            )}
                                            savingAnchorWorkId={
                                              savingAnchorByVideo[video.id] ??
                                              null
                                            }
                                            onSync={(target) =>
                                              void handleSyncVideo(target)
                                            }
                                            onToggleAvailability={(
                                              target,
                                              nextAvailability,
                                            ) =>
                                              void handleToggleVideoAvailability(
                                                target,
                                                nextAvailability,
                                              )
                                            }
                                            onSavePart={(target, input) =>
                                              handleSaveVideoPart(target, input)
                                            }
                                            onSaveAnchor={(
                                              target,
                                              workId,
                                              workTitle,
                                              nextAnchor,
                                            ) =>
                                              void handleSaveVideoAnchor(
                                                target,
                                                workId,
                                                workTitle,
                                                nextAnchor,
                                              )
                                            }
                                            onRequestDelete={(target) =>
                                              onRequestDeleteVideo(
                                                stream.id,
                                                target,
                                              )
                                            }
                                          />
                                        );
                                      }

                                      const targetPart =
                                        slot.kind === "missing"
                                          ? slot.partIndex
                                          : slot.fromPart;
                                      const slotLabel =
                                        slot.kind === "missing"
                                          ? `第 ${slot.partIndex} 段 · 暂缺录播`
                                          : `第 ${slot.fromPart}–${slot.toPart} 段 · 暂缺录播`;

                                      return (
                                        <button
                                          key={
                                            slot.kind === "missing"
                                              ? `missing-${slot.partIndex}`
                                              : `missing-range-${slot.fromPart}-${slot.toPart}`
                                          }
                                          type="button"
                                          onClick={() =>
                                            handlePrefillMissingPart(targetPart)
                                          }
                                          className="w-full flex items-center justify-between gap-2 px-5 py-2 sm:px-6 bg-status-warn-soft/35 hover:bg-status-warn-soft/75 transition-colors text-left cursor-pointer group"
                                        >
                                          <span className="inline-flex items-center gap-1.5 text-xs text-status-warn min-w-0">
                                            <span
                                              aria-hidden="true"
                                              className="size-1.5 rounded-full bg-status-warn/80 shrink-0"
                                            />
                                            <span className="truncate tabular-nums">
                                              {slotLabel}
                                            </span>
                                          </span>
                                          <span className="inline-flex items-center gap-1 shrink-0 text-[11px] font-medium text-status-warn group-hover:underline underline-offset-2">
                                            <Plus
                                              className="size-3"
                                              strokeWidth={2}
                                              aria-hidden="true"
                                            />
                                            补录第 {targetPart} 段
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  /* 面板 ②：相关切片（顶部批量输入表单与录播源拉齐 + 下方 InboxClipRow 列表独立滚动） */
                  <div
                    id="edit-stream-panel-clips"
                    role="tabpanel"
                    aria-labelledby="edit-stream-tab-clips"
                    className="min-w-0 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col lg:overflow-hidden"
                  >
                    <form
                      onSubmit={(e) => void handleAddClip(e)}
                      noValidate
                      className="shrink-0 space-y-1.5 border-b border-line px-5 py-3.5 sm:px-6"
                    >
                      <div className="flex items-start gap-1.5 min-w-0">
                        <Textarea
                          ref={clipTextareaRef}
                          rows={isMultilineClipInput ? 2 : 1}
                          aria-label="粘贴 1 个或多个切片 BV 号或 B 站链接"
                          aria-invalid={Boolean(clipBvidError)}
                          value={clipBvidInput}
                          disabled={addingClip}
                          onChange={(e) => {
                            setClipBvidInput(e.target.value);
                            if (clipBvidError) setClipBvidError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing) return;
                            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                              e.preventDefault();
                              void handleAddClip();
                              return;
                            }
                            if (
                              !e.shiftKey &&
                              !e.metaKey &&
                              !e.ctrlKey &&
                              e.key === "Enter" &&
                              !clipBvidInput.includes("\n") &&
                              parsedClipBvids.length <= 1
                            ) {
                              e.preventDefault();
                              void handleAddClip();
                            }
                          }}
                          placeholder="贴 B 站切片链接或 BV 号（支持粘贴多个）"
                          className={cn(
                            "flex-1 min-w-0 font-mono placeholder:font-sans resize-none",
                            isMultilineClipInput
                              ? "min-h-[54px] max-h-28 px-2.5 py-1.5 text-xs leading-relaxed overflow-y-auto"
                              : "h-8 min-h-8 px-2.5 py-1.5 text-base sm:text-[13px] leading-[18px] overflow-hidden",
                          )}
                        />

                        <Button
                          type="submit"
                          size="sm"
                          disabled={addingClip || !clipBvidInput.trim()}
                          className="shrink-0 h-8 px-3"
                        >
                          {addingClip ? (
                            <Loader2
                              className="size-3.5 animate-spin"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          ) : null}
                          {parsedClipBvids.length >= 2
                            ? `批量添加（${parsedClipBvids.length}）`
                            : "添加"}
                        </Button>
                      </div>

                      {stream.works.length > 0 || parsedClipBvids.length >= 2 ? (
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          {stream.works.length > 0 ? (
                            <div className="flex items-center gap-1.5 min-w-0 flex-1 max-w-[260px]">
                              <span className="text-[11px] text-ink-muted shrink-0 select-none">
                                归属作品
                              </span>
                              <div className="min-w-0 flex-1">
                                <Select
                                  value={effectiveClipWorkId}
                                  disabled={addingClip}
                                  onValueChange={setClipWorkId}
                                >
                                  <SelectTrigger
                                    aria-label="选择切片归属作品"
                                    className="h-7 border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted text-xs"
                                  >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value={CLIP_WORK_NONE}>
                                      仅关联本场（不绑作品）
                                    </SelectItem>
                                    {stream.works.map((link) => (
                                      <SelectItem
                                        key={link.workId}
                                        value={link.workId}
                                      >
                                        {link.work.title}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            </div>
                          ) : null}

                          {parsedClipBvids.length >= 2 ? (
                            <span className="text-[11px] font-mono tabular-nums text-ink-muted truncate">
                              识别 {parsedClipBvids.length} 个 BV
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      {clipBvidError ? (
                        <p className="text-[11px] text-status-danger">
                          {clipBvidError}
                        </p>
                      ) : null}
                    </form>

                    <div className="min-w-0 lg:flex-1 lg:min-h-0 lg:overflow-y-auto">
                      {stream.clips.length === 0 ? (
                        <p className="px-5 py-4 sm:px-6 text-xs text-ink-muted">
                          暂无相关切片，可粘贴 1 个或多个 B 站链接 / BV 号添加。
                        </p>
                      ) : (
                        <div className="divide-y divide-line">
                          {stream.clips.map((clip) => (
                            <InboxClipRow
                              key={clip.id}
                              clip={clip}
                              linkedWorks={stream.works}
                              busy={Boolean(busyClipIds[clip.id])}
                              className="px-5 sm:px-6 py-2.5 first:pt-2.5 last:pb-2.5 transition-colors duration-150 hover:bg-surface-elevated/65"
                              onUpdateWork={(target, nextWorkId) =>
                                void handleUpdateClipWork(target, nextWorkId)
                              }
                              onToggleAvailability={(
                                target,
                                nextAvailability,
                              ) =>
                                void handleToggleClipAvailability(
                                  target,
                                  nextAvailability,
                                )
                              }
                              onRequestDelete={(target) =>
                                onRequestDeleteClip(stream.id, target)
                              }
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <DialogFooter className="justify-between gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={dialogBusy}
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

              {canNavigate ? (
                <div className="flex items-center gap-1 text-xs">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={!hasPrev || dialogBusy}
                    onClick={() => onNavigate(-1)}
                    title="上一场（Alt + ←）"
                    className="h-7 px-2 text-ink-secondary hover:text-ink"
                  >
                    <ChevronLeft
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>上一场</span>
                    <kbd className="hidden md:inline-block rounded bg-surface-muted px-1 text-[10px] font-mono leading-4 text-ink-muted">
                      Alt←
                    </kbd>
                  </Button>
                  <span className="px-1.5 font-mono tabular-nums text-ink-muted select-none">
                    {currentIndex + 1} / {totalCount}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={!hasNext || dialogBusy}
                    onClick={() => onNavigate(1)}
                    title="下一场（Alt + →）"
                    className="h-7 px-2 text-ink-secondary hover:text-ink"
                  >
                    <span>下一场</span>
                    <kbd className="hidden md:inline-block rounded bg-surface-muted px-1 text-[10px] font-mono leading-4 text-ink-muted">
                      Alt→
                    </kbd>
                    <ChevronRight
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </Button>
                </div>
              ) : null}

              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={dialogBusy}
                  onClick={onClose}
                >
                  关闭
                </Button>

                {stream.status === "draft" ? (
                  <Button
                    size="sm"
                    disabled={dialogBusy}
                    onClick={() =>
                      void (isDraftQueueMode
                        ? handlePublishDraftInQueue()
                        : handleChangeStatus("published", true))
                    }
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
                    <span>
                      {hasOtherDraftsInQueue ? "发布并下一场" : "确认发布"}
                    </span>
                    <kbd className="hidden sm:inline-block ml-0.5 rounded bg-accent-ink/15 px-1 text-[10px] font-mono leading-4">
                      {IS_MAC_PLATFORM ? "⌘↵" : "Ctrl↵"}
                    </kbd>
                  </Button>
                ) : null}

                {stream.status === "published" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={dialogBusy}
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
                    disabled={dialogBusy}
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
// Main InboxManager
// ============================================================================

const EMPTY_STATUS_COUNTS: AdminStreamStatusCounts = {
  draft: 0,
  published: 0,
  archived: 0,
};

function formatMonthGroupLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey || "未知日期";
  return `${match[1]} 年 ${Number(match[2])} 月`;
}

export function InboxManager() {
  const [statusTab, setStatusTab] = useState<StreamStatus>("draft");
  const [quickTagFilter, setQuickTagFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const [streams, setStreams] = useState<StreamDetailDto[]>([]);
  const [statusCounts, setStatusCounts] =
    useState<AdminStreamStatusCounts>(EMPTY_STATUS_COUNTS);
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

  // 弹窗 ①：从直播记录导入场次
  const [importOpen, setImportOpen] = useState(false);

  // 弹窗 ①-b：自动采集状态
  const [ingestStatusOpen, setIngestStatusOpen] = useState(false);
  const [ingestJobs, setIngestJobs] = useState<IngestJobDto[]>([]);
  const [claimedIngestVideos, setClaimedIngestVideos] = useState<Record<string, ClaimedIngestVideoDto>>({});
  const [claimCandidateStreams, setClaimCandidateStreams] = useState<StreamSummaryDto[]>([]);
  const ingestJobsCountRef = useRef(0);
  const claimStreamsAbortRef = useRef<AbortController | null>(null);
  const [ingestJobsLoading, setIngestJobsLoading] = useState(false);
  const [ingestJobsRefreshing, setIngestJobsRefreshing] = useState(false);
  const [ingestJobsError, setIngestJobsError] = useState<string | null>(null);
  const ingestAbortRef = useRef<AbortController | null>(null);

  // 弹窗 ②：编辑场次（保留独立副本以支持在弹窗内切换状态不意外闪关）
  const [editingStream, setEditingStream] = useState<StreamDetailDto | null>(
    null,
  );
  const [editInitialFocus, setEditInitialFocus] =
    useState<InboxStreamQuickAction | null>(null);
  const [editInitialBvid, setEditInitialBvid] = useState<string | null>(null);

  // 弹窗 ③：外部库检索新建并关联作品（支持携带搜索关键词）
  const [pickerState, setPickerState] = useState<{
    stream: StreamDetailDto;
    initialQuery?: string;
  } | null>(null);
  const [pickerSubmitting, setPickerSubmitting] = useState(false);

  // 弹窗 ④：AI 新建作品一键换源
  const [rebindWorkTarget, setRebindWorkTarget] = useState<WorkDto | null>(
    null,
  );

  // 删除确认 AlertDialog
  const [deleteStreamTarget, setDeleteStreamTarget] =
    useState<StreamDetailDto | null>(null);
  const [deleteVideoTarget, setDeleteVideoTarget] = useState<{
    streamId: string;
    video: StreamVideoDto;
  } | null>(null);
  const [deleteClipTarget, setDeleteClipTarget] = useState<{
    streamId: string;
    clip: ClipDto;
  } | null>(null);
  const [deleteWorkTarget, setDeleteWorkTarget] = useState<WorkDto | null>(
    null,
  );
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
      const { items, statusCounts: nextCounts } =
        await listStreamsWithDetailAndCounts(
          {
            status: statusTab,
            q: debouncedQuery,
            quickTag: quickTagFilter,
          },
          controller.signal,
        );
      setStreams(items);
      setStatusCounts(nextCounts);
      setSelectedIds(new Set());
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [statusTab, debouncedQuery, quickTagFilter]);

  const loadIngestJobs = useCallback(async (isInitialSilent = false) => {
    ingestAbortRef.current?.abort();
    const controller = new AbortController();
    ingestAbortRef.current = controller;

    if (isInitialSilent) {
      setIngestJobsLoading(true);
    } else {
      setIngestJobsRefreshing(true);
    }
    setIngestJobsError(null);
    try {
      const { items, claimedVideos } = await listIngestJobs(20, controller.signal);
      if (!controller.signal.aborted) {
        ingestJobsCountRef.current = items.length;
        setIngestJobs(items);
        setClaimedIngestVideos(claimedVideos);
      }
    } catch (err) {
      if (isAbortError(err)) return;
      if (!controller.signal.aborted) {
        const message = extractErrorMessage(err);
        setIngestJobsError(message);
        if (!isInitialSilent && ingestJobsCountRef.current > 0) toast.error(`刷新采集状态失败：${message}`);
      }
    } finally {
      if (!controller.signal.aborted) {
        setIngestJobsLoading(false);
        setIngestJobsRefreshing(false);
      }
    }
  }, []);

  const loadClaimCandidateStreams = useCallback(async () => {
    claimStreamsAbortRef.current?.abort();
    const controller = new AbortController();
    claimStreamsAbortRef.current = controller;
    try {
      const items = await listStreams(undefined, controller.signal);
      if (!controller.signal.aborted) setClaimCandidateStreams(items);
    } catch {
      // 候选列表加载失败时保留缓存，回退到当前收件箱。
    }
  }, []);

  useEffect(() => {
    void loadAuxData();
  }, [loadAuxData]);

  useEffect(() => {
    void loadIngestJobs(true);
    return () => {
      ingestAbortRef.current?.abort();
      claimStreamsAbortRef.current?.abort();
    };
  }, [loadIngestJobs]);

  useEffect(() => {
    void loadStreams();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadStreams]);

  const latestIngestSummary = useMemo(() => {
    const latest =
      ingestJobs.find((item) => item.jobType !== "availability_check") ??
      ingestJobs[0] ??
      null;
    if (!latest) return null;
    const statusMeta = getIngestJobStatusMeta(latest.status);
    const parsed = parseIngestJobSummary(latest.summaryJson);
    return {
      job: latest,
      statusMeta,
      unmatchedCount: parsed.unmatchedArchives.filter((item) => !Object.prototype.hasOwnProperty.call(claimedIngestVideos, item.bvid)).length,
      warningCount: parsed.warnings.length,
    };
  }, [ingestJobs, claimedIngestVideos]);

  const openEditStream = useCallback(
    (
      target: StreamDetailDto,
      focus?: InboxStreamQuickAction,
      initialBvid?: string | null,
    ) => {
      setEditInitialFocus(focus ?? null);
      setEditInitialBvid(initialBvid ?? null);
      setEditingStream(target);
    },
    [],
  );

  const closeEditStream = useCallback(() => {
    setEditingStream(null);
    setEditInitialFocus(null);
    setEditInitialBvid(null);
  }, []);

  const resolveStreamDetailById = useCallback(
    async (streamId: string) => streams.find((stream) => stream.id === streamId) ?? await getStream(streamId),
    [streams],
  );
  const handleClaimArchiveToStream = useCallback(async (target: StreamSummaryDto, bvid: string) => {
    try {
      const detail = await resolveStreamDetailById(target.id);
      setIngestStatusOpen(false);
      openEditStream(detail, "videos", bvid);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    }
  }, [openEditStream, resolveStreamDetailById]);
  const handleOpenClaimedStream = useCallback(async (streamId: string) => {
    try {
      const detail = await resolveStreamDetailById(streamId);
      setIngestStatusOpen(false);
      openEditStream(detail, "videos");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    }
  }, [openEditStream, resolveStreamDetailById]);

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setQuickTagFilter("");
  };

  const adjustStatusCounts = useCallback(
    (fromStatus: StreamStatus, toStatus: StreamStatus | null) => {
      if (fromStatus === toStatus) return;
      setStatusCounts((prev) => ({
        ...prev,
        [fromStatus]: Math.max(0, prev[fromStatus] - 1),
        ...(toStatus ? { [toStatus]: prev[toStatus] + 1 } : {}),
      }));
    },
    [],
  );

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
    setClaimedIngestVideos((prev) => {
      const next = { ...prev };
      for (const video of updated.videos) next[video.bvid] = { streamId: updated.id, streamTitle: updated.title, streamDate: updated.streamDate };
      return next;
    });
    setStreams((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item)),
    );
    setEditingStream((prev) => (prev?.id === updated.id ? updated : prev));
  }, []);

  const handleStreamStatusChanged = useCallback(
    (
      updated: StreamDetailDto,
      prevStatus: StreamStatus,
      closeAfter = true,
    ) => {
      adjustStatusCounts(prevStatus, updated.status);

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
        setEditInitialFocus(null);
        setEditInitialBvid(null);
      } else {
        setEditingStream((prev) => (prev?.id === updated.id ? updated : prev));
      }
    },
    [statusTab, adjustStatusCounts],
  );

  const handlePublishAndAdvance = useCallback(
    (updated: StreamDetailDto, prevStatus: StreamStatus) => {
      adjustStatusCounts(prevStatus, updated.status);

      const currentIdx = streams.findIndex((item) => item.id === updated.id);
      const remaining = streams.filter((item) => item.id !== updated.id);

      setStreams(remaining);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(updated.id);
        return next;
      });
      setEditInitialFocus(null);
      setEditInitialBvid(null);

      if (remaining.length === 0) {
        setEditingStream(null);
        toast.success("已发布，待审草稿已全部处理完");
        return;
      }

      const nextTarget =
        currentIdx >= 0 && currentIdx < remaining.length
          ? remaining[currentIdx]
          : remaining[remaining.length - 1];
      setEditingStream(nextTarget);
      toast.success(`已发布「${updated.title}」，已切至下一场`);
    },
    [streams, adjustStatusCounts],
  );

  const editingIndex = useMemo(
    () =>
      editingStream
        ? streams.findIndex((item) => item.id === editingStream.id)
        : -1,
    [editingStream, streams],
  );

  const handleNavigateStream = useCallback(
    (delta: -1 | 1) => {
      if (editingIndex < 0) return;
      const nextIndex = editingIndex + delta;
      if (nextIndex < 0 || nextIndex >= streams.length) return;
      setEditInitialFocus(null);
      setEditInitialBvid(null);
      setEditingStream(streams[nextIndex]);
    },
    [editingIndex, streams],
  );

  const handleWorkRebound = useCallback(
    async (updated: WorkDto, previousTitle: string) => {
      setRebindWorkTarget(null);
      setAllWorks((prev) =>
        prev.map((w) => (w.id === updated.id ? updated : w)),
      );
      const patchWorkInStream = (s: StreamDetailDto): StreamDetailDto => ({
        ...s,
        works: s.works.map((link) =>
          link.workId === updated.id ? { ...link, work: updated } : link,
        ),
      });
      setStreams((prev) => prev.map(patchWorkInStream));
      setEditingStream((prev) => (prev ? patchWorkInStream(prev) : prev));
      toast.success(
        updated.title !== previousTitle
          ? `已换源并更新为《${updated.title}》`
          : `已更新《${updated.title}》的外部数据源`,
      );
      if (editingStream) {
        try {
          const refreshed = await getStream(editingStream.id);
          handleStreamReplaced(refreshed);
        } catch {
          // 已在本地同步更新，静默忽略重拉失败
        }
      }
    },
    [editingStream, handleStreamReplaced],
  );

  const handleRowChangeStatus = async (
    target: StreamDetailDto,
    nextStatus: StreamStatus,
  ) => {
    setRowBusyStreamId(target.id);
    try {
      const updated = await updateStreamStatus(target.id, nextStatus);
      handleStreamStatusChanged(updated, target.status, true);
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
        adjustStatusCounts(target.status, null);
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
        void loadIngestJobs(true);
        toast.success(`已移除录播 ${video.bvid}`);
      } else if (deleteClipTarget) {
        const { streamId, clip } = deleteClipTarget;
        await deleteAdminClip(clip.id);
        try {
          const refreshed = await getStream(streamId);
          handleStreamReplaced(refreshed);
        } catch {
          const removeClip = (s: StreamDetailDto): StreamDetailDto =>
            s.id === streamId
              ? { ...s, clips: s.clips.filter((c) => c.id !== clip.id) }
              : s;
          setStreams((prev) => prev.map(removeClip));
          setEditingStream((prev) => (prev ? removeClip(prev) : prev));
        }
        setDeleteClipTarget(null);
        toast.success(`已删除切片 ${clip.bvid}`);
      } else if (deleteWorkTarget) {
        const target = deleteWorkTarget;
        await deleteWork(target.id);
        setAllWorks((prev) => prev.filter((w) => w.id !== target.id));
        const removeWorkFromStream = (s: StreamDetailDto): StreamDetailDto => ({
          ...s,
          works: s.works.filter((link) => link.workId !== target.id),
          clips: s.clips.map((c) =>
            c.workId === target.id ? { ...c, workId: null } : c,
          ),
        });
        setStreams((prev) => prev.map(removeWorkFromStream));
        setEditingStream((prev) => (prev ? removeWorkFromStream(prev) : prev));
        setDeleteWorkTarget(null);
        toast.success(`已删除作品《${target.title}》并解除关联`);
        if (editingStream) {
          try {
            const refreshed = await getStream(editingStream.id);
            handleStreamReplaced(refreshed);
          } catch {
            // 已在本地同步更新，静默忽略重拉失败
          }
        }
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
      const isGame = isGameCategory(created.category);
      const link = await upsertStreamWork(targetStream.id, created.id, {
        episodeEnd: isGame ? null : (streamProgress?.episodeEnd ?? null),
        progressNote: streamProgress?.progressNote ?? null,
        syncCurrentEpisode: !isGame,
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

  const monthGroups = useMemo(() => {
    const groups: Array<{
      monthKey: string;
      label: string;
      items: StreamDetailDto[];
    }> = [];
    const byMonth = new Map<
      string,
      { monthKey: string; label: string; items: StreamDetailDto[] }
    >();

    for (const item of streams) {
      const monthKey = item.streamDate.slice(0, 7) || "unknown";
      let group = byMonth.get(monthKey);
      if (!group) {
        group = {
          monthKey,
          label: formatMonthGroupLabel(monthKey),
          items: [],
        };
        byMonth.set(monthKey, group);
        groups.push(group);
      }
      group.items.push(item);
    }
    return groups;
  }, [streams]);

  const hasFilters = Boolean(searchInput.trim() || quickTagFilter);

  return (
    <div className="space-y-4 min-w-0">
      {/* 顶部单行合并页头 + 一体化 h-8 筛选工具条（独立槽位清空筛选，零位移） */}
      <AdminPageHeader
        title="审核收件箱"
        actions={
          <>
            {hasFilters ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="text-ink-secondary hover:text-status-danger"
              >
                <RotateCcw
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                清空筛选
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setIngestStatusOpen(true);
                void loadIngestJobs(false);
                void loadClaimCandidateStreams();
              }}
            >
              <Activity
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>采集状态</span>
              {latestIngestSummary ? (
                <span
                  aria-label={`最近采集状态：${latestIngestSummary.statusMeta.label}`}
                  className={cn(
                    "size-1.5 rounded-full shrink-0",
                    latestIngestSummary.statusMeta.tone === "ok"
                      ? "bg-status-ok"
                      : latestIngestSummary.statusMeta.tone === "warn"
                        ? "bg-status-warn"
                        : latestIngestSummary.statusMeta.tone === "danger"
                          ? "bg-status-danger"
                          : "bg-accent",
                  )}
                />
              ) : null}
              {latestIngestSummary && latestIngestSummary.unmatchedCount > 0 ? (
                <span
                  title={`待认领未匹配录播 ${latestIngestSummary.unmatchedCount} 条`}
                  className="inline-flex items-center justify-center rounded-full bg-status-warn-soft px-1.5 min-w-[17px] h-[16px] text-[10px] font-mono tabular-nums font-semibold leading-none text-status-warn"
                >
                  {latestIngestSummary.unmatchedCount}
                </span>
              ) : latestIngestSummary &&
                (latestIngestSummary.job.status === "aborted_risk_control" ||
                  latestIngestSummary.job.status === "failed") ? (
                <span className="text-[11px] font-medium text-status-danger">
                  {latestIngestSummary.job.status === "aborted_risk_control"
                    ? "风控"
                    : "异常"}
                </span>
              ) : latestIngestSummary && latestIngestSummary.warningCount > 0 ? (
                <span
                  title={`存在 ${latestIngestSummary.warningCount} 条采集告警`}
                  className="text-[11px] font-medium text-status-warn"
                >
                  告警
                </span>
              ) : null}
            </Button>
            <Button size="sm" onClick={() => setImportOpen(true)}>
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              从直播记录导入
            </Button>
          </>
        }
        filters={
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {/* 左锚定：分段状态 Tab（非零计数轻显，零值静默） */}
            <div
              role="tablist"
              aria-label="按审核状态切换场次"
              className="inline-flex h-8 items-center rounded-lg border border-line bg-surface-muted/70 p-0.5 max-w-full overflow-x-auto shrink-0"
            >
              {STATUS_TABS.map((tab) => {
                const active = statusTab === tab.value;
                const count = statusCounts[tab.value];
                return (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatusTab(tab.value)}
                    className={cn(
                      "inline-flex h-full items-center gap-1.5 rounded-md px-3 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-[background-color,color,box-shadow] duration-150",
                      "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                      active
                        ? "bg-surface text-ink font-semibold shadow-card"
                        : "text-ink-secondary hover:text-ink font-medium",
                    )}
                  >
                    <span>{tab.label}</span>
                    {count > 0 ? (
                      <span
                        className={cn(
                          "inline-flex items-center justify-center rounded-full px-1.5 min-w-[18px] h-[17px] text-[11px] font-mono tabular-nums leading-none",
                          tab.value === "draft"
                            ? active
                              ? "bg-accent text-accent-ink font-semibold"
                              : "bg-status-warn-soft text-status-warn font-semibold"
                            : active
                              ? "bg-surface-muted text-ink-secondary"
                              : "text-ink-muted",
                        )}
                      >
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* 紧邻 Tab 右侧：稳定宽度 h-8 浅灰底无边框搜索框 */}
            <div className="relative w-full sm:w-60 xl:w-68 shrink-0">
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
                placeholder="搜索场次、作品名或标签..."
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
                  <X
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              ) : null}
            </div>

            {/* 紧邻搜索框右侧：快捷标签筛选 */}
            <div className="w-32 sm:w-36 shrink-0">
              <Select
                value={quickTagFilter || "all"}
                onValueChange={(val) =>
                  setQuickTagFilter(val === "all" ? "" : val)
                }
              >
                <SelectTrigger
                  aria-label="按快捷标签筛选"
                  className="h-8 border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted"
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
          </div>
        }
      />

      {/* 列表主体：按月轻量分组的档案队列行 */}
      <section className="min-w-0 space-y-3">
        {loading ? (
          <div className="space-y-4 min-w-0">
            <div className="space-y-2 min-w-0">
              <Skeleton className="h-3.5 w-24" />
              <div className="rounded-lg border border-line bg-surface divide-y divide-line overflow-hidden">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div
                    key={idx}
                    aria-hidden="true"
                    className="flex items-center gap-3 sm:gap-3.5 px-3.5 py-3.5 min-w-0"
                  >
                    <Skeleton className="size-[18px] rounded-full shrink-0" />
                    <div className="flex-1 min-w-0 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3.5">
                      <div className="flex items-start gap-3 sm:gap-3.5 min-w-0 flex-1">
                        <Skeleton className="w-24 sm:w-28 aspect-video rounded-md shrink-0" />
                        <div className="min-w-0 flex-1 space-y-2 pt-0.5">
                          <Skeleton className="h-4 w-3/4 max-w-[320px]" />
                          <Skeleton className="h-3.5 w-44" />
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Skeleton className="h-5 w-24 rounded-md" />
                            <Skeleton className="h-5 w-32 rounded-md" />
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-1 shrink-0">
                        <Skeleton className="size-7 rounded-md" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : loadError ? (
          <AdminStateView
            variant="error"
            message={loadError}
            onRetry={() => void loadStreams()}
          />
        ) : streams.length === 0 ? (
          <AdminStateView
            variant="empty"
            message={
              hasFilters
                ? `「${STREAM_STATUS_META[statusTab].label}」下暂无匹配当前筛选条件的场次。`
                : `当前「${STREAM_STATUS_META[statusTab].label}」列表为空。`
            }
            action={
              hasFilters ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleResetFilters}
                >
                  清空筛选
                </Button>
              ) : (
                <Button size="sm" onClick={() => setImportOpen(true)}>
                  <Plus
                    className="size-3.5"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  从直播记录导入
                </Button>
              )
            }
          />
        ) : (
          /* 按月分组容器 */
          <div
            className={cn(
              "space-y-5 min-w-0",
              selectedIds.size > 0 && "pb-20",
            )}
          >
            {monthGroups.map((group) => (
              <div key={group.monthKey} className="space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <h2 className="text-xs font-semibold tracking-wide text-ink-muted tabular-nums">
                    {group.label}
                  </h2>
                </div>

                <div className="rounded-lg border border-line bg-surface divide-y divide-line overflow-hidden">
                  {group.items.map((stream) => (
                    <InboxStreamRow
                      key={stream.id}
                      stream={stream}
                      selected={selectedIds.has(stream.id)}
                      selectionActive={selectedIds.size > 0}
                      statusBusy={rowBusyStreamId === stream.id}
                      onToggleSelect={toggleSelectOne}
                      onEdit={(target) => openEditStream(target)}
                      onQuickAction={(target, action) =>
                        openEditStream(target, action)
                      }
                      onChangeStatus={(target, nextStatus) =>
                        void handleRowChangeStatus(target, nextStatus)
                      }
                      onRequestDelete={setDeleteStreamTarget}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 视口底部居中悬浮批量操作胶囊（零位移，不挤动复选框） */}
      {selectedIds.size > 0 ? (
        <div
          role="region"
          aria-label="批量操作栏"
          className="fixed bottom-5 left-1/2 z-40 -translate-x-1/2 max-w-[calc(100vw-1.5rem)] rounded-full border border-line-strong bg-surface/95 backdrop-blur-md shadow-drawer px-3.5 py-2 flex flex-wrap items-center gap-2"
        >
          <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer select-none tabular-nums whitespace-nowrap">
            <Checkbox
              checked={allSelected}
              onCheckedChange={toggleSelectAll}
              className="size-[18px] rounded-full"
            />
            <span>
              已选 {selectedIds.size} / {streams.length} 场
            </span>
          </label>

          <span aria-hidden="true" className="h-4 w-px bg-line shrink-0" />

          <div className="flex flex-wrap items-center gap-1.5">
            {statusTab !== "published" ? (
              <Button
                size="sm"
                disabled={Boolean(batchBusyStatus)}
                onClick={() => void handleBatchStatus("published")}
                className="rounded-full"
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
                className="rounded-full"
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
                variant="outline"
                size="sm"
                disabled={Boolean(batchBusyStatus)}
                onClick={() => void handleBatchStatus("draft")}
                className="rounded-full"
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
            <Button
              variant="ghost"
              size="sm"
              disabled={Boolean(batchBusyStatus)}
              onClick={() => setSelectedIds(new Set())}
              className="rounded-full text-ink-secondary hover:text-ink"
            >
              取消
            </Button>
          </div>
        </div>
      ) : null}

      {/* ==================== 弹窗 ①：从直播记录导入场次 ==================== */}
      <DanmakusImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={handleImportedDrafts}
      />

      {/* ==================== 弹窗 ①-b：自动采集状态 ==================== */}
      <IngestStatusDialog
        open={ingestStatusOpen}
        onOpenChange={setIngestStatusOpen}
        jobs={ingestJobs}
        loading={ingestJobsLoading}
        refreshing={ingestJobsRefreshing}
        error={ingestJobsError}
        onRefresh={() => { void loadIngestJobs(false); void loadClaimCandidateStreams(); }}
        availableStreams={claimCandidateStreams.length > 0 ? claimCandidateStreams : streams}
        claimedVideos={claimedIngestVideos}
        onClaimArchiveToStream={handleClaimArchiveToStream}
        onOpenClaimedStream={handleOpenClaimedStream}
      />

      {/* ==================== 弹窗 ②：编辑场次（宽幅双栏 + 连刷审核） ==================== */}
      <EditStreamDialog
        stream={editingStream}
        initialFocus={editInitialFocus}
        initialBvid={editInitialBvid}
        quickTagOptions={quickTagOptions}
        allWorks={allWorks}
        currentIndex={editingIndex}
        totalCount={streams.length}
        onNavigate={handleNavigateStream}
        onQuickTagOptionsChange={setQuickTagOptions}
        onClose={closeEditStream}
        onStreamReplaced={handleStreamReplaced}
        onStreamStatusChanged={handleStreamStatusChanged}
        onPublishAndAdvance={handlePublishAndAdvance}
        onRequestDeleteStream={setDeleteStreamTarget}
        onRequestDeleteVideo={(streamId, video) =>
          setDeleteVideoTarget({ streamId, video })
        }
        onRequestDeleteClip={(streamId, clip) =>
          setDeleteClipTarget({ streamId, clip })
        }
        onRequestRebindWork={setRebindWorkTarget}
        onRequestDeleteWork={setDeleteWorkTarget}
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
        bodyClassName="flex flex-col"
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

      {/* ==================== 弹窗 ④：AI 新建作品换源 ==================== */}
      <WorkRebindSourceModal
        work={rebindWorkTarget}
        onClose={() => setRebindWorkTarget(null)}
        onUpdated={(updated, previousTitle) => {
          void handleWorkRebound(updated, previousTitle);
        }}
      />

      {/* ==================== 删除确认弹窗 ==================== */}
      <AdminConfirmDialog
        open={Boolean(
          deleteStreamTarget ||
            deleteVideoTarget ||
            deleteClipTarget ||
            deleteWorkTarget,
        )}
        onOpenChange={(open) => {
          if (!open && !deletingAction) {
            setDeleteStreamTarget(null);
            setDeleteVideoTarget(null);
            setDeleteClipTarget(null);
            setDeleteWorkTarget(null);
          }
        }}
        title={
          deleteStreamTarget
            ? "确认删除直播场次？"
            : deleteVideoTarget
              ? "确认删除录播源？"
              : deleteWorkTarget
                ? "确认删除误建作品？"
                : "确认删除切片？"
        }
        description={
          deleteStreamTarget
            ? `即将永久删除场次「${deleteStreamTarget.title}」（${deleteStreamTarget.streamDate}）及其挂载的 ${deleteStreamTarget.videos.length} 条录播与作品关联记录（作品档案本身保留）。此操作不可撤销。`
            : deleteVideoTarget
              ? `即将从本场移除录播源 ${deleteVideoTarget.video.bvid}（UP：${deleteVideoTarget.video.uploaderName}）及其落点配置。此操作不可撤销。`
              : deleteWorkTarget
                ? `将从作品库永久删除《${deleteWorkTarget.title}》并解除所有场次与切片关联，此操作不可撤销。`
                : `即将永久删除切片「${deleteClipTarget?.clip.title ?? ""}」（${deleteClipTarget?.clip.bvid ?? ""}）。此操作不可撤销。`
        }
        confirmLabel="确认删除"
        variant="destructive"
        busy={deletingAction}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
