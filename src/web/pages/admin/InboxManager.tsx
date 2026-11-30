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
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Link2,
  Loader2,
  Plus,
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
  StreamDetailDto,
  StreamStatus,
  StreamSummaryDto,
  StreamVideoDto,
  StreamWorkDto,
  WorkAnchor,
  WorkDto,
} from "@/shared/types";
import {
  addStreamVideo,
  batchCreateWorks,
  batchUpdateStreamStatus,
  createStream,
  createWork,
  deleteStream,
  deleteStreamVideo,
  getStreamQuickTags,
  listStreams,
  listStreamsWithDetail,
  listWorks,
  lookupBilibiliVideo,
  removeStreamWork,
  syncStreamVideo,
  updateStream,
  updateStreamStatus,
  updateStreamVideo,
  upsertStreamWork,
  type BilibiliVideoCheckResult,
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
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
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
  formatBeijingDateTime,
  formatDurationLabel,
  formatWorkAnchorSummary,
  getTodayBeijingDate,
  getWorkCategoryLabel,
  inferStreamFromBilibili,
  isAbortError,
  parseTimecodeToSeconds,
  type InferredStreamMeta,
} from "@/web/pages/admin/adminUtils";

const STATUS_TABS: readonly { value: StreamStatus; label: string }[] = [
  { value: "draft", label: "待审草稿" },
  { value: "published", label: "已发布" },
  { value: "archived", label: "已归档" },
];

interface WorkProgressDraft {
  episodeEnd: string;
  progressNote: string;
}

interface AnchorDraft {
  level: 1 | 2 | 3 | 4;
  page: string;
  timecode: string;
}

interface CreateDraftErrors {
  bvid?: string;
  title?: string;
  streamDate?: string;
  startTime?: string;
  durationMin?: string;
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
// Video Source Row (Flat, inside Stream Card)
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

  const availMeta = VIDEO_AVAILABILITY_META[video.availability];
  const isBusy = syncing || togglingAvail;

  return (
    <div className="py-3 first:pt-0 last:pb-0 space-y-2.5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start min-w-0">
        <CoverMedia
          coverUrl={video.coverUrl}
          title={video.title}
          className="w-28 sm:w-32 shrink-0"
        />

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <Badge variant={availMeta.variant}>{availMeta.label}</Badge>
            <a
              href={buildBilibiliUrl(video.bvid)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-mono text-accent hover:underline"
            >
              <span>{video.bvid}</span>
              <ExternalLink className="size-3" strokeWidth={1.75} aria-hidden="true" />
            </a>
            <span className="text-xs text-ink-secondary truncate">
              UP：{video.uploaderName}
            </span>
            <span className="text-xs font-mono tabular-nums text-ink-muted">
              · {video.pages.length || 1} P
            </span>
            {video.chapterNotes ? (
              <span className="text-xs text-ink-muted truncate">
                · 课代表 {video.chapterNotes.authorName}（
                {video.chapterNotes.items.length} 条）
              </span>
            ) : null}
          </div>

          <a
            href={buildBilibiliUrl(video.bvid)}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-sm font-medium text-ink hover:text-accent transition-colors line-clamp-2 leading-snug"
          >
            {video.title}
          </a>

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <Button
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleSync()}
            >
              {syncing ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              )}
              同步刷新
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleToggleAvailability()}
            >
              {togglingAvail ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              {video.availability === "active" ? "标为失效" : "恢复可用"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={isBusy}
              onClick={() => onRequestDeleteVideo(video)}
              className="text-status-danger hover:text-status-danger"
            >
              <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              删除
            </Button>
          </div>
        </div>
      </div>

      {/* 关联作品 4 级落点预览与微调 */}
      {linkedWorks.length > 0 ? (
        <div className="pl-0 sm:pl-35 space-y-1.5">
          {linkedWorks.map((link) => {
            const saved = video.workAnchors[link.workId];
            const draft = anchorDrafts[link.workId] ?? anchorToDraft(saved);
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
                className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between rounded-control bg-surface-muted/70 px-3 py-2 min-w-0"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-xs font-medium text-ink truncate max-w-[180px]">
                    {link.work.title}
                  </span>
                  <Badge variant={WORK_ANCHOR_LEVEL_META[saved?.level ?? 4].variant}>
                    {formatWorkAnchorSummary(saved)}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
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
                      <span className="text-xs font-mono text-ink-muted">P</span>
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
                            [link.workId]: { ...draft, page: e.target.value },
                          }))
                        }
                        className="h-7 w-14 px-1.5 text-center font-mono tabular-nums text-xs"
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
                          [link.workId]: { ...draft, timecode: e.target.value },
                        }))
                      }
                      className="h-7 w-22 px-2 font-mono tabular-nums text-xs"
                    />
                  ) : null}

                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isSavingThis}
                    onClick={() =>
                      void handleSaveAnchor(link.workId, link.work.title)
                    }
                    className="h-7 px-2.5 text-xs"
                  >
                    {isSavingThis ? (
                      <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    ) : null}
                    存落点
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    asChild
                    className="h-7 px-2 text-xs text-accent hover:text-accent"
                  >
                    <a
                      href={buildWorkAnchorUrl(video.bvid, previewAnchor)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      核验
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
      ) : null}
    </div>
  );
}

// ============================================================================
// Stream Card (Flat single-layer card with 1px internal dividers)
// ============================================================================

interface InboxStreamCardProps {
  stream: StreamDetailDto;
  selected: boolean;
  quickTagOptions: string[];
  allWorks: WorkDto[];
  onToggleSelect: (id: string) => void;
  onStreamReplaced: (updated: StreamDetailDto) => void;
  onStreamStatusChanged: (updated: StreamDetailDto) => void;
  onRequestDeleteStream: (stream: StreamDetailDto) => void;
  onRequestDeleteVideo: (streamId: string, video: StreamVideoDto) => void;
  onOpenExternalWorkPicker: (stream: StreamDetailDto) => void;
}

function InboxStreamCard({
  stream,
  selected,
  quickTagOptions,
  allWorks,
  onToggleSelect,
  onStreamReplaced,
  onStreamStatusChanged,
  onRequestDeleteStream,
  onRequestDeleteVideo,
  onOpenExternalWorkPicker,
}: InboxStreamCardProps) {
  // 基础字段内联编辑
  const [title, setTitle] = useState(stream.title);
  const [streamDate, setStreamDate] = useState(stream.streamDate);
  const [startTime, setStartTime] = useState(stream.startTime ?? "");
  const [durationMin, setDurationMin] = useState(
    stream.durationSec != null ? String(Math.round(stream.durationSec / 60)) : "",
  );
  const [basicErrors, setBasicErrors] = useState<{
    title?: string;
    startTime?: string;
    durationMin?: string;
  }>({});
  const [savingBasic, setSavingBasic] = useState(false);

  const [togglingTag, setTogglingTag] = useState<string | null>(null);
  const [showAiDraft, setShowAiDraft] = useState(false);

  const [workDrafts, setWorkDrafts] = useState<
    Record<string, WorkProgressDraft>
  >(() =>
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
  const [busyWorkId, setBusyWorkId] = useState<string | null>(null);

  const [workQuery, setWorkQuery] = useState("");
  const [linkingWorkId, setLinkingWorkId] = useState<string | null>(null);

  const [bvidInput, setBvidInput] = useState("");
  const [bvidError, setBvidError] = useState<string | null>(null);
  const [addingVideo, setAddingVideo] = useState(false);

  const [statusBusy, setStatusBusy] = useState<StreamStatus | null>(null);

  useEffect(() => {
    setTitle(stream.title);
    setStreamDate(stream.streamDate);
    setStartTime(stream.startTime ?? "");
    setDurationMin(
      stream.durationSec != null
        ? String(Math.round(stream.durationSec / 60))
        : "",
    );
    setBasicErrors({});
  }, [stream.title, stream.streamDate, stream.startTime, stream.durationSec]);

  useEffect(() => {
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
  }, [stream.works]);

  const initialDurationMin =
    stream.durationSec != null ? String(Math.round(stream.durationSec / 60)) : "";
  const isBasicDirty =
    title.trim() !== stream.title ||
    streamDate !== stream.streamDate ||
    startTime.trim() !== (stream.startTime ?? "") ||
    durationMin.trim() !== initialDurationMin;

  const mergedTagOptions = useMemo(() => {
    const set = new Set<string>(quickTagOptions);
    for (const tag of stream.quickTags) set.add(tag);
    return Array.from(set);
  }, [quickTagOptions, stream.quickTags]);

  const linkedWorkIds = useMemo(
    () => new Set(stream.works.map((w) => w.workId)),
    [stream.works],
  );

  const localWorkSuggestions = useMemo(() => {
    const q = workQuery.trim().toLowerCase();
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
  }, [allWorks, linkedWorkIds, workQuery]);

  const handleSaveBasic = async (e: FormEvent) => {
    e.preventDefault();
    const errors: { title?: string; startTime?: string; durationMin?: string } =
      {};
    const trimmedTitle = title.trim();
    if (!trimmedTitle) errors.title = "场次标题不能为空";

    const trimmedTime = startTime.trim();
    if (trimmedTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmedTime)) {
      errors.startTime = "请使用 HH:MM 格式";
    }

    let nextDurationSec: number | null = null;
    const trimmedMin = durationMin.trim();
    if (trimmedMin) {
      const parsedMin = Number(trimmedMin);
      if (!Number.isFinite(parsedMin) || parsedMin < 0) {
        errors.durationMin = "需为非负数字";
      } else {
        nextDurationSec = Math.round(parsedMin * 60);
      }
    }

    if (Object.keys(errors).length > 0) {
      setBasicErrors(errors);
      return;
    }

    setBasicErrors({});
    setSavingBasic(true);
    try {
      const updated = await updateStream(stream.id, {
        title: trimmedTitle,
        streamDate,
        startTime: trimmedTime || null,
        durationSec: nextDurationSec,
      });
      onStreamReplaced(updated);
      toast.success(`已保存场次「${updated.title}」基础信息`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingBasic(false);
    }
  };

  const handleToggleQuickTag = async (tag: string) => {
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
    setLinkingWorkId(work.id);
    try {
      const link = await upsertStreamWork(stream.id, work.id, {});
      onStreamReplaced({
        ...stream,
        works: [...stream.works, link],
      });
      setWorkQuery("");
      toast.success(`已关联《${work.title}》`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setLinkingWorkId(null);
    }
  };

  const handleSaveWorkProgress = async (link: StreamWorkDto) => {
    const draft = workDrafts[link.workId] ?? {
      episodeEnd: "",
      progressNote: "",
    };
    let episodeEnd: number | null = null;
    if (draft.episodeEnd.trim()) {
      const parsed = Number(draft.episodeEnd.trim());
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        toast.error(`《${link.work.title}》的「看到第几集」需为正整数`);
        return;
      }
      episodeEnd = parsed;
    }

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
      toast.success(`已更新《${link.work.title}》本场进度`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setBusyWorkId(null);
    }
  };

  const handleRemoveWork = async (link: StreamWorkDto) => {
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
      toast.success(`已补挂录播 ${created.bvid}（${created.uploaderName}）`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setAddingVideo(false);
    }
  };

  const handleChangeStatus = async (nextStatus: StreamStatus) => {
    setStatusBusy(nextStatus);
    try {
      const updated = await updateStreamStatus(stream.id, nextStatus);
      onStreamStatusChanged(updated);
      toast.success(
        `已将「${updated.title}」切换为「${STREAM_STATUS_META[nextStatus].label}」`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setStatusBusy(null);
    }
  };

  const statusMeta = STREAM_STATUS_META[stream.status];
  const durationLabel = formatDurationLabel(stream.durationSec);

  return (
    <article
      className={cn(
        "rounded-card border bg-surface overflow-hidden transition-colors duration-150 min-w-0",
        selected ? "border-accent" : "border-line",
      )}
    >
      {/* 区域 A：头部状态 + 基础字段内联编辑 + 快捷标签 */}
      <div className="p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <Checkbox
                checked={selected}
                onCheckedChange={() => onToggleSelect(stream.id)}
                aria-label={`选择场次 ${stream.title}`}
              />
              <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
            </label>

            {durationLabel ? (
              <span className="text-xs font-mono tabular-nums text-ink-secondary">
                {durationLabel}
              </span>
            ) : null}

            {stream.aiDraftJson ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowAiDraft((prev) => !prev)}
                className="h-6 px-2 text-xs text-accent"
              >
                <Sparkles className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                AI 草稿依据
                {showAiDraft ? (
                  <ChevronUp className="size-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                )}
              </Button>
            ) : null}
          </div>

          <span className="text-xs font-mono tabular-nums text-ink-muted">
            更新于 {formatBeijingDateTime(stream.updatedAt)}
          </span>
        </div>

        {showAiDraft && stream.aiDraftJson ? (
          <pre className="rounded-control bg-surface-muted p-3 text-xs font-mono text-ink-secondary overflow-x-auto max-h-40 whitespace-pre-wrap break-all">
            {stream.aiDraftJson}
          </pre>
        ) : null}

        <form
          onSubmit={handleSaveBasic}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start"
          noValidate
        >
          <div className="sm:col-span-3 lg:col-span-2 space-y-1">
            <label
              htmlFor={`date-${stream.id}`}
              className="block text-xs font-medium text-ink-muted"
            >
              开播日期
            </label>
            <Input
              id={`date-${stream.id}`}
              type="date"
              value={streamDate}
              onChange={(e) => setStreamDate(e.target.value)}
              className="h-8 font-mono tabular-nums text-xs"
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label
              htmlFor={`time-${stream.id}`}
              className="block text-xs font-medium text-ink-muted"
            >
              时刻
            </label>
            <Input
              id={`time-${stream.id}`}
              placeholder="20:00"
              aria-invalid={Boolean(basicErrors.startTime)}
              value={startTime}
              onChange={(e) => {
                setStartTime(e.target.value);
                if (basicErrors.startTime) {
                  setBasicErrors((prev) => ({ ...prev, startTime: undefined }));
                }
              }}
              className="h-8 font-mono tabular-nums text-xs"
            />
            {basicErrors.startTime ? (
              <p className="text-xs text-status-danger">
                {basicErrors.startTime}
              </p>
            ) : null}
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label
              htmlFor={`dur-${stream.id}`}
              className="block text-xs font-medium text-ink-muted"
            >
              时长（分钟）
            </label>
            <Input
              id={`dur-${stream.id}`}
              type="number"
              min={0}
              step={1}
              placeholder="180"
              aria-invalid={Boolean(basicErrors.durationMin)}
              value={durationMin}
              onChange={(e) => {
                setDurationMin(e.target.value);
                if (basicErrors.durationMin) {
                  setBasicErrors((prev) => ({
                    ...prev,
                    durationMin: undefined,
                  }));
                }
              }}
              className="h-8 font-mono tabular-nums text-xs"
            />
            {basicErrors.durationMin ? (
              <p className="text-xs text-status-danger">
                {basicErrors.durationMin}
              </p>
            ) : null}
          </div>

          <div className="sm:col-span-5 lg:col-span-6 space-y-1">
            <label
              htmlFor={`title-${stream.id}`}
              className="block text-xs font-medium text-ink-muted"
            >
              场次标题
            </label>
            <div className="flex items-center gap-1.5">
              <Input
                id={`title-${stream.id}`}
                aria-invalid={Boolean(basicErrors.title)}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (basicErrors.title) {
                    setBasicErrors((prev) => ({ ...prev, title: undefined }));
                  }
                }}
                className="h-8 text-sm font-medium"
              />
              {isBasicDirty ? (
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingBasic}
                  className="shrink-0"
                >
                  {savingBasic ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  保存
                </Button>
              ) : null}
            </div>
            {basicErrors.title ? (
              <p className="text-xs text-status-danger">{basicErrors.title}</p>
            ) : null}
          </div>
        </form>

        {/* 快捷标签多选 */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-xs text-ink-muted mr-1 shrink-0">标签：</span>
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
                  "inline-flex items-center gap-1 rounded-pill border px-2.5 py-0.5 text-xs font-medium cursor-pointer transition-colors duration-150",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  active
                    ? "border-line-accent bg-accent-soft text-accent"
                    : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink",
                )}
              >
                {active ? (
                  <Check className="size-3" strokeWidth={2.25} aria-hidden="true" />
                ) : null}
                <span>{tag}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 区域 B：关联作品 */}
      <div className="px-4 sm:px-5 py-4 border-t border-line space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-ink">关联作品</h3>
            <span className="text-xs font-mono tabular-nums text-ink-muted">
              {stream.works.length} 部
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenExternalWorkPicker(stream)}
          >
            <Plus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            外部检索新建并关联
          </Button>
        </div>

        {stream.works.length > 0 ? (
          <div className="divide-y divide-line">
            {stream.works.map((link) => {
              const draft = workDrafts[link.workId] ?? {
                episodeEnd: "",
                progressNote: "",
              };
              const isDirty =
                draft.episodeEnd.trim() !==
                  (link.episodeEnd !== null ? String(link.episodeEnd) : "") ||
                draft.progressNote.trim() !== (link.progressNote ?? "");
              const isBusy = busyWorkId === link.workId;

              return (
                <div
                  key={link.workId}
                  className="py-2.5 first:pt-0 last:pb-0 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between min-w-0"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CoverMedia
                      coverUrl={link.work.coverUrl}
                      posterUrl={link.work.posterUrl}
                      title={link.work.title}
                      className="w-20 shrink-0"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-medium text-ink truncate">
                          {link.work.title}
                        </span>
                        <Badge className="shrink-0">
                          {getWorkCategoryLabel(link.work.category)}
                        </Badge>
                      </div>
                      <p className="text-xs font-mono tabular-nums text-ink-muted">
                        作品进度：已看 {link.work.currentEpisode ?? 0}
                        {link.work.totalEpisodes !== null
                          ? ` / ${link.work.totalEpisodes} 集`
                          : " 集"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="inline-flex items-center gap-1">
                      <label
                        htmlFor={`ep-${stream.id}-${link.workId}`}
                        className="text-xs text-ink-muted shrink-0"
                      >
                        看到第
                      </label>
                      <Input
                        id={`ep-${stream.id}-${link.workId}`}
                        type="number"
                        min={1}
                        step={1}
                        placeholder="—"
                        value={draft.episodeEnd}
                        disabled={isBusy}
                        onChange={(e) =>
                          setWorkDrafts((prev) => ({
                            ...prev,
                            [link.workId]: {
                              ...draft,
                              episodeEnd: e.target.value,
                            },
                          }))
                        }
                        className="h-8 w-16 px-2 text-center font-mono tabular-nums text-xs"
                      />
                      <span className="text-xs text-ink-muted">集</span>
                    </div>

                    <Input
                      aria-label={`《${link.work.title}》本场进度说明`}
                      placeholder="本场进度说明（选填）"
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
                      className="h-8 w-44 sm:w-52 text-xs"
                    />

                    {isDirty ? (
                      <Button
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleSaveWorkProgress(link)}
                      >
                        {isBusy ? (
                          <Loader2
                            className="size-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : null}
                        存进度
                      </Button>
                    ) : null}

                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleRemoveWork(link)}
                      className="text-status-danger hover:text-status-danger"
                    >
                      移除
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-ink-muted">
            暂未关联作品（纯歌回、杂谈或电台场次可留空）。
          </p>
        )}

        {/* 库内作品快捷搜索关联 */}
        <div className="space-y-1.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="搜索库内已有作品快速关联"
              value={workQuery}
              onChange={(e) => setWorkQuery(e.target.value)}
              placeholder="搜库内已有作品名称或别称，点击立即关联..."
              className="h-8 pl-8 text-xs"
            />
          </div>

          {workQuery.trim() ? (
            <div className="rounded-control border border-line bg-surface-muted p-1.5 space-y-0.5">
              {localWorkSuggestions.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 text-xs text-ink-muted">
                  <span>库内未找到「{workQuery.trim()}」</span>
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() => onOpenExternalWorkPicker(stream)}
                    className="text-xs"
                  >
                    去外部库检索新建
                  </Button>
                </div>
              ) : (
                localWorkSuggestions.map((work) => (
                  <button
                    key={work.id}
                    type="button"
                    disabled={linkingWorkId === work.id}
                    onClick={() => void handleQuickLinkWork(work)}
                    className="w-full text-left px-2.5 py-1.5 rounded-control hover:bg-surface flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-ink truncate">
                        {work.title}
                      </span>
                      <Badge>{getWorkCategoryLabel(work.category)}</Badge>
                    </span>
                    <span className="text-accent shrink-0 inline-flex items-center gap-1">
                      {linkingWorkId === work.id ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Plus className="size-3" strokeWidth={2} />
                      )}
                      关联
                    </span>
                  </button>
                ))
              )}
            </div>
          ) : null}
        </div>
      </div>

      {/* 区域 C：完整录播池 */}
      <div className="px-4 sm:px-5 py-4 border-t border-line space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-ink">录播源</h3>
            <span className="text-xs font-mono tabular-nums text-ink-muted">
              {stream.videos.length} 条
            </span>
          </div>
          {stream.clips.length > 0 ? (
            <span className="text-xs font-mono tabular-nums text-ink-muted">
              关联切片 {stream.clips.length} 条
            </span>
          ) : null}
        </div>

        {stream.videos.length === 0 ? (
          <p className="text-xs text-ink-muted">
            本场暂无录播源，可在下方贴入 BV 号补挂。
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

        {/* 补挂录播行 */}
        <form onSubmit={handleAddVideo} className="space-y-1" noValidate>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1 min-w-0">
              <Video
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <Input
                aria-label="贴入 BV 号或 B 站视频链接补挂录播"
                aria-invalid={Boolean(bvidError)}
                value={bvidInput}
                onChange={(e) => {
                  setBvidInput(e.target.value);
                  if (bvidError) setBvidError(null);
                }}
                placeholder="贴入 BV 号或 B 站视频链接补挂录播..."
                className="h-8 pl-8 font-mono text-xs"
              />
            </div>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={addingVideo || !bvidInput.trim()}
              className="shrink-0"
            >
              {addingVideo ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              )}
              补挂录播
            </Button>
          </div>
          {bvidError ? (
            <p className="text-xs text-status-danger">{bvidError}</p>
          ) : null}
        </form>
      </div>

      {/* 区域 D：底部一键流转栏 */}
      <div className="px-4 sm:px-5 py-2.5 border-t border-line bg-surface-muted/40 flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="sm"
          disabled={Boolean(statusBusy)}
          onClick={() => onRequestDeleteStream(stream)}
          className="text-status-danger hover:text-status-danger"
        >
          <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          删除场次
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {stream.status === "draft" ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={Boolean(statusBusy)}
                onClick={() => void handleChangeStatus("archived")}
              >
                {statusBusy === "archived" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Archive className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                )}
                归档隐藏
              </Button>
              <Button
                size="sm"
                disabled={Boolean(statusBusy)}
                onClick={() => void handleChangeStatus("published")}
              >
                {statusBusy === "published" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="size-3.5" strokeWidth={2} aria-hidden="true" />
                )}
                确认发布
              </Button>
            </>
          ) : null}

          {stream.status === "published" ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={Boolean(statusBusy)}
                onClick={() => void handleChangeStatus("draft")}
              >
                {statusBusy === "draft" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                )}
                退回草稿
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={Boolean(statusBusy)}
                onClick={() => void handleChangeStatus("archived")}
              >
                {statusBusy === "archived" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Archive className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                )}
                归档隐藏
              </Button>
            </>
          ) : null}

          {stream.status === "archived" ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={Boolean(statusBusy)}
                onClick={() => void handleChangeStatus("draft")}
              >
                {statusBusy === "draft" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                )}
                退回草稿
              </Button>
              <Button
                size="sm"
                disabled={Boolean(statusBusy)}
                onClick={() => void handleChangeStatus("published")}
              >
                {statusBusy === "published" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="size-3.5" strokeWidth={2} aria-hidden="true" />
                )}
                恢复发布
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </article>
  );
}

// ============================================================================
// Main InboxManager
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

  // 多选批量操作
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchBusyStatus, setBatchBusyStatus] = useState<StreamStatus | null>(
    null,
  );

  // 外部检索新建并关联作品弹窗
  const [pickerStream, setPickerStream] = useState<StreamDetailDto | null>(
    null,
  );
  const [pickerSubmitting, setPickerSubmitting] = useState(false);

  // 删除确认 AlertDialog（支持删场次或删录播）
  const [deleteStreamTarget, setDeleteStreamTarget] =
    useState<StreamDetailDto | null>(null);
  const [deleteVideoTarget, setDeleteVideoTarget] = useState<{
    streamId: string;
    video: StreamVideoDto;
  } | null>(null);
  const [deletingAction, setDeletingAction] = useState(false);

  // 合并式「新建场次草稿」弹窗状态（无双 Tab）
  const [createOpen, setCreateOpen] = useState(false);
  const [createBvid, setCreateBvid] = useState("");
  const [bvidPreview, setBvidPreview] =
    useState<BilibiliVideoCheckResult | null>(null);
  const [inferredMeta, setInferredMeta] = useState<InferredStreamMeta | null>(
    null,
  );
  const [previewLoading, setPreviewLoading] = useState(false);
  const bvidAbortRef = useRef<AbortController | null>(null);

  const [createTitle, setCreateTitle] = useState("");
  const [lastAutoTitle, setLastAutoTitle] = useState("");
  const [createDate, setCreateDate] = useState(() => getTodayBeijingDate());
  const [createStartTime, setCreateStartTime] = useState("");
  const [createDurationMin, setCreateDurationMin] = useState("");
  const [createQuickTags, setCreateQuickTags] = useState<string[]>([]);
  const [createErrors, setCreateErrors] = useState<CreateDraftErrors>({});
  const [creating, setCreating] = useState(false);

  // 库内全状态场次摘要（用于新建弹窗自动检测当天已有场次）
  const [allStreamSummaries, setAllStreamSummaries] = useState<
    StreamSummaryDto[]
  >([]);
  const [attachingStreamId, setAttachingStreamId] = useState<string | null>(
    null,
  );

  // 搜索框 300ms 防抖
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

  useEffect(() => {
    return () => {
      bvidAbortRef.current?.abort();
    };
  }, []);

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

  // ==================== 删除场次 / 删除录播（AlertDialog） ====================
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
        setDeleteVideoTarget(null);
        toast.success(`已移除录播 ${video.bvid}`);
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setDeletingAction(false);
    }
  };

  // ==================== 外部检索新建并关联作品 ====================
  const handleConfirmExternalWorks = async (
    selection: WorkLookupPickerSelection,
  ) => {
    if (!pickerStream) return;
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
        const link = await upsertStreamWork(pickerStream.id, workId, {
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

      setStreams((prev) =>
        prev.map((s) => {
          if (s.id !== pickerStream.id) return s;
          const map = new Map(s.works.map((w) => [w.workId, w]));
          for (const link of newlyLinked) map.set(link.workId, link);
          return { ...s, works: Array.from(map.values()) };
        }),
      );
      toast.success(
        `已为「${pickerStream.title}」关联 ${newlyLinked.length} 部作品`,
      );
      setPickerStream(null);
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
    if (!pickerStream) return;
    setPickerSubmitting(true);
    try {
      const created = await createWork(input);
      const link = await upsertStreamWork(pickerStream.id, created.id, {
        episodeEnd: streamProgress?.episodeEnd ?? null,
        progressNote: streamProgress?.progressNote ?? null,
        syncCurrentEpisode: true,
      });
      setStreams((prev) =>
        prev.map((s) =>
          s.id === pickerStream.id
            ? { ...s, works: [...s.works, link] }
            : s,
        ),
      );
      toast.success(`已创建《${created.title}》并关联本场`);
      setPickerStream(null);
      void loadAuxData();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setPickerSubmitting(false);
    }
  };

  // ==================== 合并式「新建场次草稿」弹窗 ====================
  const openCreateModal = () => {
    setCreateBvid("");
    setBvidPreview(null);
    setInferredMeta(null);
    setCreateTitle("");
    setLastAutoTitle("");
    setCreateDate(getTodayBeijingDate());
    setCreateStartTime("");
    setCreateDurationMin("");
    setCreateQuickTags([]);
    setCreateErrors({});
    setAttachingStreamId(null);
    setCreateOpen(true);

    // 轻量拉取全状态场次列表，用于自动检测当天已有场次
    void listStreams()
      .then((items) => setAllStreamSummaries(items))
      .catch(() => {
        // 降级使用当前页已加载场次
        setAllStreamSummaries(streams);
      });
  };

  const sameDayStreams = useMemo(() => {
    if (!createDate) return [];
    const source =
      allStreamSummaries.length > 0 ? allStreamSummaries : streams;
    return source.filter((item) => item.streamDate === createDate);
  }, [allStreamSummaries, streams, createDate]);

  const normalizedCreateBvid = createBvid.trim()
    ? normalizeBvid(createBvid)
    : null;
  const isPreviewBlocked = Boolean(
    bvidPreview && (bvidPreview.blocked.bvid || bvidPreview.blocked.uid),
  );

  const handleLookupBvid = async () => {
    const bvid = normalizeBvid(createBvid);
    if (!bvid) {
      setCreateErrors((prev) => ({
        ...prev,
        bvid: "请输入有效的 BV 号（如 BV1xx411c7mD）或 B 站视频链接",
      }));
      return;
    }

    bvidAbortRef.current?.abort();
    const controller = new AbortController();
    bvidAbortRef.current = controller;

    setCreateErrors((prev) => ({ ...prev, bvid: undefined }));
    setPreviewLoading(true);
    try {
      const res = await lookupBilibiliVideo(bvid, controller.signal);
      setBvidPreview(res);

      const inferred = inferStreamFromBilibili(res.item);
      setInferredMeta(inferred);

      if (!createTitle.trim() || createTitle === lastAutoTitle) {
        setCreateTitle(res.item.title);
        setLastAutoTitle(res.item.title);
      }
      if (inferred.streamDate) {
        setCreateDate(inferred.streamDate);
      }
      if (inferred.startTime) {
        setCreateStartTime(inferred.startTime);
      }
      if (inferred.durationMin !== null) {
        setCreateDurationMin(String(inferred.durationMin));
      }

      if (res.blocked.bvid || res.blocked.uid) {
        toast.error("该稿件或 UP 主已命中黑名单，无法收录挂载");
      } else {
        toast.success(`已读取 ${res.item.bvid}，已自动推断日期与时长`);
      }
    } catch (err) {
      if (isAbortError(err)) return;
      setBvidPreview(null);
      setInferredMeta(null);
      toast.error(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setPreviewLoading(false);
    }
  };

  const handleAttachToExistingStream = async (targetStream: StreamSummaryDto) => {
    const bvid = bvidPreview?.item.bvid ?? normalizedCreateBvid;
    if (!bvid || isPreviewBlocked) return;

    setAttachingStreamId(targetStream.id);
    try {
      const created = await addStreamVideo(targetStream.id, { bvid });
      toast.success(
        `已将 ${created.bvid} 挂入已有场次《${targetStream.title}》`,
      );
      setCreateOpen(false);
      await loadStreams();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setAttachingStreamId(null);
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errors: CreateDraftErrors = {};
    const rawBvid = createBvid.trim();
    const bvid = rawBvid ? normalizeBvid(rawBvid) : null;

    if (rawBvid && !bvid) {
      errors.bvid = "请输入有效的 BV 号（如 BV1xx411c7mD）或 B 站视频链接";
    }
    if (isPreviewBlocked) {
      errors.bvid = "该稿件或 UP 主已命中黑名单，无法收录挂载";
    }

    const trimmedTime = createStartTime.trim();
    if (trimmedTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmedTime)) {
      errors.startTime = "开播时刻请使用 HH:MM 24 小时制，或留空";
    }

    let durationSec: number | null = null;
    if (createDurationMin.trim()) {
      const minNum = Number(createDurationMin.trim());
      if (!Number.isFinite(minNum) || minNum < 0) {
        errors.durationMin = "直播时长需为非负数字（分钟）";
      } else {
        durationSec = Math.round(minNum * 60);
      }
    }

    if (!bvid) {
      if (!createTitle.trim()) errors.title = "无录播骨架场次需填写场次标题";
      if (!createDate) errors.streamDate = "请选择开播日期";
    }

    if (Object.keys(errors).length > 0) {
      setCreateErrors(errors);
      return;
    }

    setCreateErrors({});
    setCreating(true);
    try {
      const created = await createStream({
        ...(bvid ? { bvid } : {}),
        ...(createTitle.trim() ? { title: createTitle.trim() } : {}),
        ...(createDate ? { streamDate: createDate } : {}),
        startTime: trimmedTime || null,
        durationSec,
        quickTags: createQuickTags,
        status: "draft",
      });
      setCreateOpen(false);
      toast.success(
        bvid
          ? `已从 ${bvid} 新建场次草稿「${created.title}」`
          : `已创建骨架场次草稿「${created.title}」`,
      );
      if (statusTab !== "draft") {
        setStatusTab("draft");
      } else {
        await loadStreams();
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const hasFilters = Boolean(searchInput.trim() || quickTagFilter);

  return (
    <div className="space-y-5 min-w-0">
      {/* 顶部控制条 */}
      <section className="rounded-card border border-line bg-surface p-4 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label="按审核状态切换场次"
            className="inline-flex items-center gap-1 rounded-control border border-line bg-surface-muted p-1 self-start"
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
                    "px-3 py-1 text-xs sm:text-sm rounded-control cursor-pointer transition-colors",
                    active
                      ? "bg-surface text-ink font-medium shadow-card"
                      : "text-ink-secondary hover:text-ink",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <Button
            onClick={openCreateModal}
            className="shrink-0 self-start sm:self-auto"
          >
            <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
            新建场次草稿
          </Button>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1 min-w-0">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <Input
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
              placeholder="搜索场次标题、关联作品名称或快捷标签..."
              className="pl-9 pr-8"
            />
            {searchInput ? (
              <button
                type="button"
                aria-label="清空搜索词"
                onClick={() => {
                  setSearchInput("");
                  setDebouncedQuery("");
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex size-6 items-center justify-center rounded-control text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="w-40">
              <Select
                value={quickTagFilter || "all"}
                onValueChange={(val) =>
                  setQuickTagFilter(val === "all" ? "" : val)
                }
              >
                <SelectTrigger aria-label="按快捷标签筛选">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部快捷标签</SelectItem>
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

        {/* 批量选择与批量过稿条 */}
        {!loading && streams.length > 0 ? (
          <div className="border-t border-line pt-3 flex flex-wrap items-center justify-between gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer select-none tabular-nums">
              <Checkbox
                checked={allSelected}
                onCheckedChange={toggleSelectAll}
              />
              <span>
                {selectedIds.size > 0
                  ? `已选 ${selectedIds.size} / ${streams.length} 场`
                  : `全选当前列表（共 ${streams.length} 场）`}
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              {statusTab !== "published" ? (
                <Button
                  size="sm"
                  disabled={selectedIds.size === 0 || Boolean(batchBusyStatus)}
                  onClick={() => void handleBatchStatus("published")}
                >
                  {batchBusyStatus === "published" ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Check className="size-3.5" strokeWidth={2} aria-hidden="true" />
                  )}
                  批量发布（{selectedIds.size}）
                </Button>
              ) : null}
              {statusTab !== "archived" ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={selectedIds.size === 0 || Boolean(batchBusyStatus)}
                  onClick={() => void handleBatchStatus("archived")}
                >
                  {batchBusyStatus === "archived" ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Archive className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  批量归档（{selectedIds.size}）
                </Button>
              ) : null}
              {statusTab !== "draft" ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={selectedIds.size === 0 || Boolean(batchBusyStatus)}
                  onClick={() => void handleBatchStatus("draft")}
                >
                  {batchBusyStatus === "draft" ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  批量退回草稿
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {/* 扁平单列待审流 */}
      <section className="space-y-4">
        {loading ? (
          <div className="space-y-4">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-card border border-line bg-surface p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <Skeleton className="h-5 w-32" />
                  <Skeleton className="h-4 w-28" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <Skeleton className="h-8 sm:col-span-2" />
                  <Skeleton className="h-8 sm:col-span-2" />
                  <Skeleton className="h-8 sm:col-span-2" />
                  <Skeleton className="h-8 sm:col-span-6" />
                </div>
                <div className="border-t border-line pt-4 flex gap-3">
                  <Skeleton className="w-28 aspect-video shrink-0" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-4 w-1/3" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="rounded-card border border-line bg-surface p-8 text-center space-y-3">
            <AlertCircle
              className="mx-auto size-6 text-status-danger"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-sm text-ink-secondary">{loadError}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadStreams()}
            >
              <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
              重试
            </Button>
          </div>
        ) : streams.length === 0 ? (
          <div className="rounded-card border border-line bg-surface p-10 text-center space-y-3">
            <p className="text-sm text-ink-secondary">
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
                <Button size="sm" onClick={openCreateModal}>
                  <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  新建场次草稿
                </Button>
              )}
            </div>
          </div>
        ) : (
          streams.map((stream) => (
            <InboxStreamCard
              key={stream.id}
              stream={stream}
              selected={selectedIds.has(stream.id)}
              quickTagOptions={quickTagOptions}
              allWorks={allWorks}
              onToggleSelect={toggleSelectOne}
              onStreamReplaced={(updated) =>
                setStreams((prev) =>
                  prev.map((item) => (item.id === updated.id ? updated : item)),
                )
              }
              onStreamStatusChanged={(updated) => {
                if (updated.status !== statusTab) {
                  setStreams((prev) =>
                    prev.filter((item) => item.id !== updated.id),
                  );
                  setSelectedIds((prev) => {
                    const next = new Set(prev);
                    next.delete(updated.id);
                    return next;
                  });
                } else {
                  setStreams((prev) =>
                    prev.map((item) =>
                      item.id === updated.id ? updated : item,
                    ),
                  );
                }
              }}
              onRequestDeleteStream={setDeleteStreamTarget}
              onRequestDeleteVideo={(streamId, video) =>
                setDeleteVideoTarget({ streamId, video })
              }
              onOpenExternalWorkPicker={(target) => setPickerStream(target)}
            />
          ))
        )}
      </section>

      {/* ==================== 弹窗 1：合并式新建场次草稿（无双 Tab） ==================== */}
      <AdminModal
        open={createOpen}
        onClose={() => {
          if (!creating && !attachingStreamId) setCreateOpen(false);
        }}
        title="新建场次草稿"
        subtitle="贴入 B 站 BV 号可自动读取并推断日期与时长，不贴 BV 直接填写即可创建骨架场次。"
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              disabled={creating || Boolean(attachingStreamId)}
              onClick={() => setCreateOpen(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              form="create-stream-draft-form"
              disabled={
                creating || Boolean(attachingStreamId) || isPreviewBlocked
              }
            >
              {creating ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              {normalizedCreateBvid ? "建草稿并挂载录播" : "创建骨架草稿"}
            </Button>
          </>
        }
      >
        <form
          id="create-stream-draft-form"
          onSubmit={handleCreateSubmit}
          className="space-y-4"
          noValidate
        >
          {/* 顶部可选 BV 读取区 */}
          <div className="space-y-2.5">
            <div className="space-y-1">
              <label
                htmlFor="create-draft-bvid"
                className="block text-xs font-medium text-ink-secondary"
              >
                B 站 BV 号 / 视频链接（选填）
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="create-draft-bvid"
                  autoFocus
                  aria-invalid={Boolean(createErrors.bvid)}
                  value={createBvid}
                  onChange={(e) => {
                    setCreateBvid(e.target.value);
                    setBvidPreview(null);
                    setInferredMeta(null);
                    if (createErrors.bvid) {
                      setCreateErrors((prev) => ({ ...prev, bvid: undefined }));
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && normalizeBvid(createBvid)) {
                      e.preventDefault();
                      void handleLookupBvid();
                    }
                  }}
                  placeholder="贴入 BV1xx411c7mD 或 B 站视频链接，回车或点读取自动回填"
                  className="font-mono flex-1"
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={previewLoading || !createBvid.trim()}
                  onClick={() => void handleLookupBvid()}
                  className="shrink-0"
                >
                  {previewLoading ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Link2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  读取
                </Button>
              </div>
              {createErrors.bvid ? (
                <p className="text-xs text-status-danger">{createErrors.bvid}</p>
              ) : null}
            </div>

            {bvidPreview ? (
              <div className="rounded-control border border-line bg-surface-muted p-3 space-y-2">
                <div className="flex items-start gap-3 min-w-0">
                  <CoverMedia
                    coverUrl={bvidPreview.item.coverUrl}
                    title={bvidPreview.item.title}
                    className="w-24 sm:w-28 shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1 text-xs">
                    <p className="font-medium text-ink line-clamp-2 leading-snug">
                      {bvidPreview.item.title}
                    </p>
                    <p className="text-ink-secondary truncate tabular-nums">
                      UP：{bvidPreview.item.uploaderName} ·{" "}
                      {bvidPreview.item.pages.length || 1} P
                      {inferredMeta?.totalDurationSec
                        ? ` · 共 ${formatDurationLabel(inferredMeta.totalDurationSec)}`
                        : ""}
                    </p>
                  </div>
                </div>

                {isPreviewBlocked ? (
                  <p className="text-xs text-status-danger">
                    该稿件或 UP 主已命中黑名单，无法收录挂载。
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* 当天已有场次自动检测与一键直接挂入 */}
            {sameDayStreams.length > 0 ? (
              <div className="rounded-control border border-status-warn-border bg-status-warn-soft p-3 space-y-2">
                <p className="text-xs font-medium text-status-warn">
                  检测到 {createDate} 当天已有 {sameDayStreams.length} 场记录
                  {normalizedCreateBvid && !isPreviewBlocked
                    ? "，可直接将此 BV 挂入已有场次，避免重复建场："
                    : "，请注意核对避免重复建场："}
                </p>
                <div className="space-y-1.5">
                  {sameDayStreams.map((existing) => {
                    const isAttaching = attachingStreamId === existing.id;
                    return (
                      <div
                        key={existing.id}
                        className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-control bg-surface px-2.5 py-2 border border-line min-w-0"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Badge
                            variant={STREAM_STATUS_META[existing.status].variant}
                          >
                            {STREAM_STATUS_META[existing.status].label}
                          </Badge>
                          <span className="text-xs font-medium text-ink truncate">
                            《{existing.title}》
                          </span>
                        </div>
                        {normalizedCreateBvid && !isPreviewBlocked ? (
                          <Button
                            type="button"
                            size="sm"
                            disabled={Boolean(attachingStreamId) || creating}
                            onClick={() =>
                              void handleAttachToExistingStream(existing)
                            }
                            className="shrink-0 h-7 text-xs"
                          >
                            {isAttaching ? (
                              <Loader2
                                className="size-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : null}
                            直接挂入已有场次
                          </Button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          {/* 下方统一表单字段 */}
          <div className="border-t border-line pt-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5 space-y-1">
                <label
                  htmlFor="create-draft-date"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  开播日期{normalizedCreateBvid ? "" : " *"}
                </label>
                <Input
                  id="create-draft-date"
                  type="date"
                  aria-invalid={Boolean(createErrors.streamDate)}
                  value={createDate}
                  onChange={(e) => {
                    setCreateDate(e.target.value);
                    if (createErrors.streamDate) {
                      setCreateErrors((prev) => ({
                        ...prev,
                        streamDate: undefined,
                      }));
                    }
                  }}
                  className="font-mono tabular-nums"
                />
                {createErrors.streamDate ? (
                  <p className="text-xs text-status-danger">
                    {createErrors.streamDate}
                  </p>
                ) : null}
              </div>

              <div className="sm:col-span-4 space-y-1">
                <label
                  htmlFor="create-draft-time"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  开播时刻（选填）
                </label>
                <Input
                  id="create-draft-time"
                  placeholder="20:00"
                  aria-invalid={Boolean(createErrors.startTime)}
                  value={createStartTime}
                  onChange={(e) => {
                    setCreateStartTime(e.target.value);
                    if (createErrors.startTime) {
                      setCreateErrors((prev) => ({
                        ...prev,
                        startTime: undefined,
                      }));
                    }
                  }}
                  className="font-mono tabular-nums"
                />
                {createErrors.startTime ? (
                  <p className="text-xs text-status-danger">
                    {createErrors.startTime}
                  </p>
                ) : null}
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label
                  htmlFor="create-draft-dur"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  时长（分钟）
                </label>
                <Input
                  id="create-draft-dur"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="180"
                  aria-invalid={Boolean(createErrors.durationMin)}
                  value={createDurationMin}
                  onChange={(e) => {
                    setCreateDurationMin(e.target.value);
                    if (createErrors.durationMin) {
                      setCreateErrors((prev) => ({
                        ...prev,
                        durationMin: undefined,
                      }));
                    }
                  }}
                  className="font-mono tabular-nums"
                />
                {createErrors.durationMin ? (
                  <p className="text-xs text-status-danger">
                    {createErrors.durationMin}
                  </p>
                ) : null}
              </div>
            </div>

            {inferredMeta ? (
              <p className="text-xs text-ink-muted">
                已自动推断
                {inferredMeta.dateSource === "title"
                  ? "（日期来自标题提取"
                  : inferredMeta.dateSource === "pubDate"
                    ? "（日期由投稿时间减去总时长反推"
                    : "（"}
                {inferredMeta.durationMin !== null ? "，时长按全部分 P 累加" : ""}
                ），可按需微调。
              </p>
            ) : null}

            <div className="space-y-1">
              <label
                htmlFor="create-draft-title"
                className="block text-xs font-medium text-ink-secondary"
              >
                场次标题{normalizedCreateBvid ? "（留空采用稿件标题）" : " *"}
              </label>
              <Input
                id="create-draft-title"
                aria-invalid={Boolean(createErrors.title)}
                value={createTitle}
                onChange={(e) => {
                  setCreateTitle(e.target.value);
                  if (createErrors.title) {
                    setCreateErrors((prev) => ({ ...prev, title: undefined }));
                  }
                }}
                placeholder="例如：2026-12-01 晚间一起看剧 + 杂谈"
              />
              {createErrors.title ? (
                <p className="text-xs text-status-danger">{createErrors.title}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-ink-secondary">
                快捷标签（选填）
              </span>
              <div className="flex flex-wrap gap-1.5">
                {quickTagOptions.map((tag) => {
                  const active = createQuickTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        setCreateQuickTags((prev) =>
                          active
                            ? prev.filter((item) => item !== tag)
                            : [...prev, tag],
                        )
                      }
                      className={cn(
                        "inline-flex items-center gap-1 rounded-pill border px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors",
                        active
                          ? "border-line-accent bg-accent-soft text-accent"
                          : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink",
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
            </div>
          </div>
        </form>
      </AdminModal>

      {/* ==================== 弹窗 2：外部库检索新建并关联作品 ==================== */}
      <AdminModal
        open={Boolean(pickerStream)}
        onClose={() => {
          if (!pickerSubmitting) setPickerStream(null);
        }}
        title={
          pickerStream
            ? `关联作品 · ${pickerStream.title}`
            : "外部库检索新建并关联作品"
        }
        subtitle="检索 Bangumi / TMDB / Steam 目录勾选作品，一键入库并关联至本场。"
        size="lg"
      >
        {pickerStream ? (
          <WorkLookupPicker
            mode="stream"
            linkedWorkIds={new Set(pickerStream.works.map((w) => w.workId))}
            submitting={pickerSubmitting}
            onConfirmSelection={handleConfirmExternalWorks}
            onManualCreate={handleManualCreateAndLink}
            onCancel={() => setPickerStream(null)}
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
            <AlertDialogCancel disabled={deletingAction}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deletingAction}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
            >
              {deletingAction ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
