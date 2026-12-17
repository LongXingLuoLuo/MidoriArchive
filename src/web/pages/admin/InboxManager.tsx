import { useSearchParams } from "react-router";
import { CLIPS_ENABLED } from "@/shared/features";
import {
type DanmakusLiveDto,
type StreamStatus
} from "@/shared/types";
import {
batchImportDanmakusStreams,
createStream,
listDanmakusLives
} from "@/web/api/admin";
import {
AdminStateView,
DurationFields,
EditStreamDialog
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
Input,
Skeleton,
Switch,
toast,
type DateRangeValue
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
extractErrorMessage,
formatDurationPadded,
getTodayBeijingDate,
isAbortError,
parseDurationFields
} from "@/web/pages/admin/adminUtils";
import {
ArrowLeft,
ChevronLeft,
ChevronRight,
Loader2,
Search,
X
} from "lucide-react";
import {
useCallback,
useEffect,
useMemo,
useRef,
useState,
type FormEvent,
} from "react";

import { siteConfig } from "@/config/site.config";
import {
getIngestJobStatusMeta,
parseIngestJobSummary
} from "@/shared/ingest";
import {
isGameCategory,
type AdminStreamStatusCounts,
type ClaimedIngestVideoDto,
type ClipDto,
type IngestJobDto,
type StreamDetailDto,
type StreamSummaryDto,
type StreamVideoDto,
type StreamWorkDto,
type WorkDto
} from "@/shared/types";
import {
batchCreateWorks,
batchUpdateStreamStatus,
createWork,
deleteAdminClip,
deleteStream,
deleteStreamVideo,
deleteWork,
getStream,
getStreamQuickTags,
listIngestJobs,
listStreams,
listStreamsWithDetailAndCounts,
listWorks,
updateStreamStatus,
upsertStreamWork,
type CreateWorkInput
} from "@/web/api/admin";
import {
AdminConfirmDialog,
AdminPageHeader,
InboxStreamRow,
type InboxStreamQuickAction
} from "@/web/components/admin";
import {
Select,
SelectContent,
SelectItem,
SelectTrigger,
SelectValue
} from "@/web/components/ui";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { IngestStatusDialog } from "@/web/pages/admin/IngestStatusDialog";
import {
WorkLookupPicker,
type SingleStreamProgressInput,
type WorkLookupPickerSelection,
} from "@/web/pages/admin/WorkLookupPicker";
import { WorkRebindSourceModal } from "@/web/pages/admin/WorkRebindSourceModal";
import {
STREAM_STATUS_META
} from "@/web/pages/admin/adminUtils";
import {
Activity,
Archive,
Check,
Plus,
RotateCcw,
Sparkles
} from "lucide-react";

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

// ============================================================================
// DurationFields (Compact Hours + Minutes dual input)
// ============================================================================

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
            <div key="manual" className="space-y-4 ui-panel-fade-in">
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
            <div key="import" className="space-y-4 ui-panel-fade-in">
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
            </div>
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


// ============================================================================
// Main InboxManager
// ============================================================================

const PAGE_SIZE = 25;

const EMPTY_STATUS_COUNTS: AdminStreamStatusCounts = {
  draft: 0,
  published: 0,
  archived: 0,
};

type PaginationItem = number | "ellipsis-left" | "ellipsis-right";

function buildPaginationItems(
  currentPage: number,
  totalPages: number,
): PaginationItem[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }
  if (currentPage <= 4) {
    return [1, 2, 3, 4, 5, "ellipsis-right", totalPages];
  }
  if (currentPage >= totalPages - 3) {
    return [
      1,
      "ellipsis-left",
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  }
  return [
    1,
    "ellipsis-left",
    currentPage - 1,
    currentPage,
    currentPage + 1,
    "ellipsis-right",
    totalPages,
  ];
}

function formatMonthGroupLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey || "未知日期";
  return `${match[1]} 年 ${Number(match[2])} 月`;
}

export function InboxManager() {
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (CLIPS_ENABLED || searchParams.get("tab") !== "clips") return;
    const next = new URLSearchParams(searchParams);
    next.delete("tab");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const [statusTab, setStatusTab] = useState<StreamStatus>("draft");
  const [autoPublishedOnly, setAutoPublishedOnly] = useState(false);
  const [quickTagFilter, setQuickTagFilter] = useState("");
  const [dateRange, setDateRange] = useState<DateRangeValue>(EMPTY_DATE_RANGE);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useState(1);

  const [streams, setStreams] = useState<StreamDetailDto[]>([]);
  const [total, setTotal] = useState(0);
  const [statusCounts, setStatusCounts] =
    useState<AdminStreamStatusCounts>(EMPTY_STATUS_COUNTS);
  const [availableYears, setAvailableYears] = useState<number[]>([]);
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
    const trimmed = searchInput.trim();
    if (trimmed === debouncedQuery) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedQuery]);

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
      const res = await listStreamsWithDetailAndCounts(
        {
          status: statusTab,
          q: debouncedQuery,
          quickTag: quickTagFilter,
          dateFrom: dateRange.from || undefined,
          dateTo: dateRange.to || undefined,
          autoPublished:
            statusTab === "published" && autoPublishedOnly ? true : undefined,
          page,
          pageSize: PAGE_SIZE,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setStreams(res.items);
      setStatusCounts(res.statusCounts);
      setTotal(res.total);
      if ("availableYears" in res && Array.isArray(res.availableYears)) {
        const nextYears = (res.availableYears as unknown[]).filter(
          (year): year is number =>
            typeof year === "number" && Number.isInteger(year),
        );
        setAvailableYears(nextYears);
      }
      if (res.page !== page) {
        setPage(res.page);
      }
      setSelectedIds(new Set());
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [
    statusTab,
    autoPublishedOnly,
    debouncedQuery,
    quickTagFilter,
    dateRange.from,
    dateRange.to,
    page,
  ]);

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
    setDateRange(EMPTY_DATE_RANGE);
    setAutoPublishedOnly(false);
    setPage(1);
  };

  const handleDateRangeChange = (nextRange: DateRangeValue) => {
    setDateRange(nextRange);
    setPage(1);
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
        const wasInList = streams.some((item) => item.id === updated.id);
        const remainingCount = streams.filter(
          (item) => item.id !== updated.id,
        ).length;
        const nextTotal = wasInList ? Math.max(0, total - 1) : total;

        setStreams((prev) => prev.filter((item) => item.id !== updated.id));
        if (wasInList) {
          setTotal(nextTotal);
        }
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(updated.id);
          return next;
        });

        if (wasInList && remainingCount === 0 && nextTotal > 0) {
          if (nextTotal <= (page - 1) * PAGE_SIZE && page > 1) {
            setPage((p) => Math.max(1, p - 1));
          } else {
            void loadStreams();
          }
        }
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
    [statusTab, streams, total, page, adjustStatusCounts, loadStreams],
  );

  const handlePublishAndAdvance = useCallback(
    (updated: StreamDetailDto, prevStatus: StreamStatus) => {
      adjustStatusCounts(prevStatus, updated.status);

      const wasInList = streams.some((item) => item.id === updated.id);
      const currentIdx = streams.findIndex((item) => item.id === updated.id);
      const remaining = streams.filter((item) => item.id !== updated.id);
      const nextTotal = wasInList ? Math.max(0, total - 1) : total;

      setStreams(remaining);
      if (wasInList) {
        setTotal(nextTotal);
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(updated.id);
        return next;
      });
      setEditInitialFocus(null);
      setEditInitialBvid(null);

      if (remaining.length === 0) {
        setEditingStream(null);
        if (nextTotal > 0) {
          if (nextTotal <= (page - 1) * PAGE_SIZE && page > 1) {
            setPage((p) => Math.max(1, p - 1));
          } else {
            void loadStreams();
          }
          toast.success(`已发布「${updated.title}」`);
        } else {
          toast.success("已发布，待审草稿已全部处理完");
        }
        return;
      }

      const nextTarget =
        currentIdx >= 0 && currentIdx < remaining.length
          ? remaining[currentIdx]
          : remaining[remaining.length - 1];
      setEditingStream(nextTarget);
      toast.success(`已发布「${updated.title}」，已切至下一场`);
    },
    [streams, total, page, adjustStatusCounts, loadStreams],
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
        const wasInList = streams.some((item) => item.id === target.id);
        const remaining = streams.filter((item) => item.id !== target.id);
        const nextTotal = wasInList ? Math.max(0, total - 1) : total;
        setStreams(remaining);
        if (wasInList) {
          setTotal(nextTotal);
        }
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(target.id);
          return next;
        });
        setEditingStream((prev) => (prev?.id === target.id ? null : prev));
        setDeleteStreamTarget(null);
        toast.success(`已删除场次「${target.title}」`);
        if (wasInList && remaining.length === 0 && nextTotal > 0) {
          if (nextTotal <= (page - 1) * PAGE_SIZE && page > 1) {
            setPage((p) => Math.max(1, p - 1));
          } else {
            void loadStreams();
          }
        }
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
      setPage(1);
    } else if (page !== 1) {
      setPage(1);
    } else {
      await loadStreams();
    }
  }, [statusTab, page, loadStreams]);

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

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const paginationItems = useMemo(
    () => buildPaginationItems(page, totalPages),
    [page, totalPages],
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, nextPage));
      if (clamped === page) return;
      setPage(clamped);
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    [page, totalPages],
  );

  const hasFilters = Boolean(
    searchInput.trim() ||
      quickTagFilter ||
      dateRange.from ||
      dateRange.to ||
      (statusTab === "published" && autoPublishedOnly),
  );

  return (
    <div className="space-y-4 min-w-0">
      {/* 顶部单行合并页头 + 一体化 h-8 筛选工具条 */}
      <AdminPageHeader
        title="审核收件箱"
        count={!loading && total > 0 ? `共 ${total} 场` : null}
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
                    onClick={() => {
                      if (statusTab !== tab.value) {
                        setStatusTab(tab.value);
                        if (tab.value !== "published" && autoPublishedOnly) {
                          setAutoPublishedOnly(false);
                        }
                        setPage(1);
                      }
                    }}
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
                    const trimmed = searchInput.trim();
                    if (trimmed !== debouncedQuery) {
                      setDebouncedQuery(trimmed);
                      setPage(1);
                    }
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
                    if (debouncedQuery !== "") {
                      setDebouncedQuery("");
                      setPage(1);
                    }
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
                onValueChange={(val) => {
                  const nextVal = val === "all" ? "" : val;
                  if (nextVal !== quickTagFilter) {
                    setQuickTagFilter(nextVal);
                    setPage(1);
                  }
                }}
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

            {/* 紧邻快捷标签右侧：日期范围筛选 */}
            <DateRangePicker
              value={dateRange}
              onChange={handleDateRangeChange}
              placeholder="筛选日期"
              align="start"
              availableYears={
                availableYears.length > 0 ? availableYears : undefined
              }
              className="border-transparent bg-surface-muted/75 shadow-none hover:border-transparent hover:bg-surface-muted"
            />

            {/* 已发布视图下：仅看自动发布快捷筛选 */}
            {statusTab === "published" ? (
              <button
                type="button"
                aria-pressed={autoPublishedOnly}
                onClick={() => {
                  setAutoPublishedOnly((prev) => !prev);
                  setPage(1);
                }}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-[background-color,border-color,color] duration-150",
                  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                  autoPublishedOnly
                    ? "border-line bg-accent-soft text-accent-soft-text"
                    : "border-transparent bg-surface-muted/75 text-ink-secondary hover:bg-surface-muted hover:text-ink",
                )}
              >
                <Sparkles
                  className="size-3.5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>仅看自动发布</span>
              </button>
            ) : null}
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
                : statusTab === "draft"
                  ? "当前没有待审草稿，可使用右上角入口从直播记录导入新场次。"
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
              ) : statusTab === "draft" ? (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={() => {
                    setStatusTab("published");
                    setPage(1);
                  }}
                  className="text-xs text-accent hover:text-accent-hover"
                >
                  查看已发布场次
                </Button>
              ) : undefined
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
                      stream={CLIPS_ENABLED ? stream : { ...stream, clips: [] }}
                      selected={selectedIds.has(stream.id)}
                      selectionActive={selectedIds.size > 0}
                      statusBusy={rowBusyStreamId === stream.id}
                      onToggleSelect={toggleSelectOne}
                      onEdit={() => openEditStream(stream)}
                      onQuickAction={(_target, action) =>
                        openEditStream(stream, action)
                      }
                      onChangeStatus={(_target, nextStatus) =>
                        void handleRowChangeStatus(stream, nextStatus)
                      }
                      onRequestDelete={() => setDeleteStreamTarget(stream)}
                    />
                  ))}
                </div>
              </div>
            ))}

            {/* 分页栏 */}
            <nav
              aria-label="场次列表分页"
              className="flex flex-wrap items-center justify-between gap-2 px-0.5 pt-1"
            >
              <span className="font-mono tabular-nums text-xs text-ink-muted">
                第 {page} / {totalPages} 页 · 共 {total} 场
              </span>

              <div className="inline-flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => handlePageChange(page - 1)}
                >
                  <ChevronLeft
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  上一页
                </Button>

                {totalPages > 1 ? (
                  <div className="hidden sm:inline-flex items-center gap-1">
                    {paginationItems.map((item) =>
                      typeof item === "number" ? (
                        <Button
                          key={item}
                          type="button"
                          variant={item === page ? "default" : "outline"}
                          size="sm"
                          aria-current={item === page ? "page" : undefined}
                          aria-label={`第 ${item} 页`}
                          disabled={loading}
                          onClick={() => handlePageChange(item)}
                          className="min-w-7 px-2 font-mono tabular-nums"
                        >
                          {item}
                        </Button>
                      ) : (
                        <span
                          key={item}
                          aria-hidden="true"
                          className="inline-flex h-7 min-w-6 items-center justify-center px-1 font-mono text-xs text-ink-muted select-none"
                        >
                          ...
                        </span>
                      ),
                    )}
                  </div>
                ) : null}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => handlePageChange(page + 1)}
                >
                  下一页
                  <ChevronRight
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </Button>
              </div>
            </nav>
          </div>
        )}
      </section>

      {/* 视口底部居中悬浮批量操作胶囊（零位移，不挤动复选框） */}
      {selectedIds.size > 0 ? (
        <div
          role="region"
          aria-label="批量操作栏"
          className="fixed bottom-5 left-1/2 z-40 -translate-x-1/2 max-w-[calc(100vw-1.5rem)]"
        >
          <div className="ui-floating-bar-in rounded-full border border-line-strong bg-surface/95 backdrop-blur-md shadow-drawer px-3.5 py-2 flex flex-wrap items-center gap-2">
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
