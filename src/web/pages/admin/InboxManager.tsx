import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { siteConfig } from "@/config/site.config";
import {
  buildBilibiliUrl,
  formatSeconds,
  normalizeBvid,
} from "@/shared/bilibili";
import type {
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
  batchUpdateStreamStatus,
  createStream,
  createWork,
  deleteStream,
  deleteStreamVideo,
  getStreamQuickTags,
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
import { AdminModal } from "@/web/pages/admin/AdminModal";
import {
  WorkLookupPicker,
  type SingleStreamProgressInput,
  type WorkLookupPickerSelection,
} from "@/web/pages/admin/WorkLookupPicker";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import {
  STREAM_STATUS_META,
  VIDEO_AVAILABILITY_META,
  WORK_ANCHOR_LEVEL_META,
  buildWorkAnchorUrl,
  extractErrorMessage,
  formatBeijingDateTime,
  formatDurationLabel,
  formatWorkAnchorSummary,
  getBeijingDateFromIso,
  getTodayBeijingDate,
  getWorkCategoryLabel,
  parseTimecodeToSeconds,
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

function anchorToDraft(anchor?: WorkAnchor | null): AnchorDraft {
  if (!anchor) {
    return { level: 4, page: "1", timecode: "00:00" };
  }
  return {
    level: anchor.level,
    page: anchor.page !== undefined ? String(anchor.page) : "1",
    timecode:
      anchor.startSec !== undefined ? formatSeconds(anchor.startSec) : "00:00",
  };
}

function VideoCoverThumb({
  url,
  title,
}: {
  url: string | null;
  title: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = url?.trim() ?? "";

  if (!src || failed) {
    return (
      <div className="w-28 sm:w-32 aspect-video shrink-0 rounded-control border border-line bg-surface-muted flex items-center justify-center text-[11px] text-ink-muted">
        无封面
      </div>
    );
  }

  return (
    <div className="w-28 sm:w-32 aspect-video shrink-0 rounded-control border border-line bg-surface-muted overflow-hidden">
      <img
        src={src}
        alt={`${title} 封面`}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    </div>
  );
}

interface StreamVideoCardProps {
  streamId: string;
  video: StreamVideoDto;
  linkedWorks: StreamWorkDto[];
  onVideoUpdated: (video: StreamVideoDto) => void;
  onVideoDeleted: (videoId: string) => void;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

function StreamVideoCard({
  streamId,
  video,
  linkedWorks,
  onVideoUpdated,
  onVideoDeleted,
  onNotify,
  onError,
}: StreamVideoCardProps) {
  const [syncing, setSyncing] = useState(false);
  const [togglingAvail, setTogglingAvail] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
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
      onNotify(
        updated.availability === "broken"
          ? `录播 ${updated.bvid} 在 B 站已不可访问，已标记为失效。`
          : `已同步刷新录播 ${updated.bvid} 的元信息与分 P。`,
      );
    } catch (err) {
      onError(extractErrorMessage(err));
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
      onNotify(
        `已将录播 ${updated.bvid} 标记为「${VIDEO_AVAILABILITY_META[next].label}」。`,
      );
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setTogglingAvail(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteStreamVideo(streamId, video.id);
      onVideoDeleted(video.id);
      onNotify(`已移除录播 ${video.bvid}。`);
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const handleSaveAnchor = async (workId: string, workTitle: string) => {
    const draft = anchorDrafts[workId] ?? anchorToDraft(null);
    let nextAnchor: WorkAnchor = { level: draft.level };

    if (draft.level === 2 || draft.level === 3) {
      const parsedPage = Number(draft.page.trim() || "1");
      if (!Number.isSafeInteger(parsedPage) || parsedPage < 1) {
        onError(`《${workTitle}》的落点分 P 需为正整数`);
        return;
      }
      nextAnchor = { ...nextAnchor, page: parsedPage };
    }

    if (draft.level === 3) {
      const parsedSec = parseTimecodeToSeconds(draft.timecode);
      if (parsedSec === null) {
        onError(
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
      onNotify(
        `已保存《${workTitle}》在 ${video.bvid} 中的落点（${formatWorkAnchorSummary(nextAnchor)}）。`,
      );
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setSavingAnchorWorkId(null);
    }
  };

  const availMeta = VIDEO_AVAILABILITY_META[video.availability];
  const isBusy = syncing || togglingAvail || deleting;

  return (
    <div className="ui-panel p-3.5 space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <VideoCoverThumb url={video.coverUrl} title={video.title} />

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={availMeta.badgeClass}>{availMeta.label}</span>
            <a
              href={buildBilibiliUrl(video.bvid)}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-timestamp hover:underline"
            >
              {video.bvid} ↗
            </a>
            <span className="text-xs text-ink-secondary">
              UP：{video.uploaderName}
            </span>
            <span className="text-xs font-mono text-ink-muted">
              {video.pages.length || 1} P
            </span>
            {video.chapterNotes && (
              <span className="ui-badge">
                课代表：{video.chapterNotes.authorName}（
                {video.chapterNotes.items.length} 条）
              </span>
            )}
          </div>

          <a
            href={buildBilibiliUrl(video.bvid)}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-sm font-medium text-ink hover:text-accent transition-colors break-words leading-snug"
          >
            {video.title}
          </a>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleSync()}
              className="ui-btn-secondary ui-btn-sm"
            >
              {syncing ? "同步中..." : "同步刷新"}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleToggleAvailability()}
              className="ui-btn-secondary ui-btn-sm"
            >
              {video.availability === "active" ? "标为失效" : "恢复可用"}
            </button>
            {confirmDelete ? (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleDelete()}
                  className="ui-btn-danger ui-btn-sm"
                >
                  {deleting ? "删除中..." : "确认删除"}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmDelete(false)}
                  className="ui-btn-ghost ui-btn-sm"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setConfirmDelete(true)}
                className="ui-btn-ghost ui-btn-sm text-status-danger"
              >
                删除
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 针对已关联作品的 4 级落点预览与微调 */}
      {linkedWorks.length > 0 && (
        <div className="pt-2.5 border-t border-line space-y-2">
          <p className="text-[11px] font-medium text-ink-muted">
            关联作品 4 级落点定位（点击直达按钮可新开标签页核验 B 站原稿空降）
          </p>
          <div className="space-y-2">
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
                  className="rounded-control border border-line bg-surface px-3 py-2 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-xs font-semibold text-ink truncate max-w-[180px]">
                      {link.work.title}
                    </span>
                    <span
                      className={
                        WORK_ANCHOR_LEVEL_META[saved?.level ?? 4].badgeClass
                      }
                    >
                      {formatWorkAnchorSummary(saved)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label={`选择《${link.work.title}》落点级别`}
                      value={draft.level}
                      disabled={isSavingThis}
                      onChange={(e) => {
                        const nextLevel = Number(e.target.value) as
                          | 1
                          | 2
                          | 3
                          | 4;
                        setAnchorDrafts((prev) => ({
                          ...prev,
                          [link.workId]: { ...draft, level: nextLevel },
                        }));
                      }}
                      className="ui-select-compact"
                    >
                      <option value={1}>L1 · 独立稿件</option>
                      <option value={2}>L2 · 分 P 定位</option>
                      <option value={3}>L3 · 时间空降</option>
                      <option value={4}>L4 · 原稿开头</option>
                    </select>

                    {(draft.level === 2 || draft.level === 3) && (
                      <div className="inline-flex items-center gap-1">
                        <span className="text-[11px] font-mono text-ink-muted">
                          P
                        </span>
                        <input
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
                          className="ui-input py-1 px-1.5 w-14 text-xs font-mono text-center"
                        />
                      </div>
                    )}

                    {draft.level === 3 && (
                      <input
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
                        className="ui-input py-1 px-2 w-24 text-xs font-mono"
                      />
                    )}

                    <button
                      type="button"
                      disabled={isSavingThis}
                      onClick={() =>
                        void handleSaveAnchor(link.workId, link.work.title)
                      }
                      className="ui-btn-secondary ui-btn-sm"
                    >
                      {isSavingThis ? "保存中..." : "存落点"}
                    </button>

                    <a
                      href={buildWorkAnchorUrl(video.bvid, previewAnchor)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ui-btn-ghost ui-btn-sm text-accent"
                    >
                      跳转 ↗
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

interface InboxStreamCardProps {
  stream: StreamDetailDto;
  selected: boolean;
  quickTagOptions: string[];
  allWorks: WorkDto[];
  onToggleSelect: (id: string) => void;
  onStreamReplaced: (updated: StreamDetailDto) => void;
  onStreamStatusChanged: (updated: StreamDetailDto) => void;
  onStreamDeleted: (id: string) => void;
  onOpenExternalWorkPicker: (stream: StreamDetailDto) => void;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

function InboxStreamCard({
  stream,
  selected,
  quickTagOptions,
  allWorks,
  onToggleSelect,
  onStreamReplaced,
  onStreamStatusChanged,
  onStreamDeleted,
  onOpenExternalWorkPicker,
  onNotify,
  onError,
}: InboxStreamCardProps) {
  // 基础字段内联编辑状态
  const [title, setTitle] = useState(stream.title);
  const [streamDate, setStreamDate] = useState(stream.streamDate);
  const [startTime, setStartTime] = useState(stream.startTime ?? "");
  const [durationMin, setDurationMin] = useState(
    stream.durationSec != null ? String(Math.round(stream.durationSec / 60)) : "",
  );
  const [savingBasic, setSavingBasic] = useState(false);

  // 快捷标签切换中状态
  const [togglingTag, setTogglingTag] = useState<string | null>(null);

  // AI 草稿原始 JSON 折叠开关
  const [showAiDraft, setShowAiDraft] = useState(false);

  // 已关联作品内联进度草稿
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

  // 库内作品快捷搜索关联
  const [workQuery, setWorkQuery] = useState("");
  const [linkingWorkId, setLinkingWorkId] = useState<string | null>(null);

  // 补挂录播 BV
  const [bvidInput, setBvidInput] = useState("");
  const [addingVideo, setAddingVideo] = useState(false);

  // 底部状态流转 & 删除
  const [statusBusy, setStatusBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setTitle(stream.title);
    setStreamDate(stream.streamDate);
    setStartTime(stream.startTime ?? "");
    setDurationMin(
      stream.durationSec != null
        ? String(Math.round(stream.durationSec / 60))
        : "",
    );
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
    for (const tag of stream.quickTags) {
      set.add(tag);
    }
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
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      onError("场次标题不能为空");
      return;
    }
    const trimmedTime = startTime.trim();
    if (trimmedTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmedTime)) {
      onError("开播时刻请使用 HH:MM 24 小时制格式，或留空");
      return;
    }
    let nextDurationSec: number | null = null;
    const trimmedMin = durationMin.trim();
    if (trimmedMin) {
      const parsedMin = Number(trimmedMin);
      if (!Number.isFinite(parsedMin) || parsedMin < 0) {
        onError("直播时长需为非负数字（分钟），或留空");
        return;
      }
      nextDurationSec = Math.round(parsedMin * 60);
    }

    setSavingBasic(true);
    try {
      const updated = await updateStream(stream.id, {
        title: trimmedTitle,
        streamDate,
        startTime: trimmedTime || null,
        durationSec: nextDurationSec,
      });
      onStreamReplaced(updated);
      onNotify(`已保存场次「${updated.title}」的基础信息。`);
    } catch (err) {
      onError(extractErrorMessage(err));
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
      onError(extractErrorMessage(err));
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
      onNotify(`已将《${work.title}》关联到本场直播。`);
    } catch (err) {
      onError(extractErrorMessage(err));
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
        onError(`《${link.work.title}》的「看到第几集」需为正整数，或留空`);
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
      onNotify(`已更新《${link.work.title}》的本场进度。`);
    } catch (err) {
      onError(extractErrorMessage(err));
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
      onNotify(`已取消《${link.work.title}》与本场的关联。`);
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setBusyWorkId(null);
    }
  };

  const handleAddVideo = async (e: FormEvent) => {
    e.preventDefault();
    const bvid = normalizeBvid(bvidInput);
    if (!bvid) {
      onError("请输入有效的 BV 号（如 BV1xx411c7mD）或 B 站视频链接");
      return;
    }
    setAddingVideo(true);
    try {
      const created = await addStreamVideo(stream.id, { bvid });
      onStreamReplaced({
        ...stream,
        videos: [created, ...stream.videos],
      });
      setBvidInput("");
      onNotify(`已为本场补挂录播 ${created.bvid}（${created.uploaderName}）。`);
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setAddingVideo(false);
    }
  };

  const handleChangeStatus = async (nextStatus: StreamStatus) => {
    setStatusBusy(true);
    try {
      const updated = await updateStreamStatus(stream.id, nextStatus);
      onStreamStatusChanged(updated);
      onNotify(
        `已将场次「${updated.title}」切换为「${STREAM_STATUS_META[nextStatus].label}」。`,
      );
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setStatusBusy(false);
    }
  };

  const handleDeleteStream = async () => {
    setDeleting(true);
    try {
      await deleteStream(stream.id);
      onStreamDeleted(stream.id);
      onNotify(`已删除场次「${stream.title}」。`);
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const statusMeta = STREAM_STATUS_META[stream.status];
  const durationLabel = formatDurationLabel(stream.durationSec);

  return (
    <article
      className={[
        "ui-card overflow-hidden transition-colors",
        selected ? "border-line-accent" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {/* 区域 A：卡片头部 + 基础信息内联直改 */}
      <div className="p-4 sm:p-5 space-y-3.5 border-b border-line bg-surface-elevated/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={selected}
                onChange={() => onToggleSelect(stream.id)}
                aria-label={`选择场次 ${stream.title}`}
                className="ui-checkbox"
              />
              <span className={statusMeta.badgeClass}>{statusMeta.label}</span>
            </label>

            {durationLabel && (
              <span className="ui-badge font-mono">{durationLabel}</span>
            )}

            {stream.aiDraftJson && (
              <button
                type="button"
                onClick={() => setShowAiDraft((prev) => !prev)}
                className="ui-badge ui-badge-accent cursor-pointer"
              >
                {showAiDraft ? "收起 AI 草稿依据" : "AI 自动识别草稿"}
              </button>
            )}
          </div>

          <span className="text-[11px] font-mono text-ink-muted">
            更新于 {formatBeijingDateTime(stream.updatedAt)}
          </span>
        </div>

        {showAiDraft && stream.aiDraftJson && (
          <pre className="ui-panel p-3 text-[11px] font-mono text-ink-secondary overflow-x-auto max-h-40 whitespace-pre-wrap break-all">
            {stream.aiDraftJson}
          </pre>
        )}

        <form
          onSubmit={handleSaveBasic}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
        >
          <div className="sm:col-span-3 lg:col-span-2">
            <label htmlFor={`date-${stream.id}`} className="ui-label">
              开播日期
            </label>
            <input
              id={`date-${stream.id}`}
              type="date"
              required
              value={streamDate}
              onChange={(e) => setStreamDate(e.target.value)}
              className="ui-input py-1.5 text-xs font-mono"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor={`time-${stream.id}`} className="ui-label">
              时刻（选填）
            </label>
            <input
              id={`time-${stream.id}`}
              type="text"
              placeholder="20:00"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="ui-input py-1.5 text-xs font-mono"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor={`dur-${stream.id}`} className="ui-label">
              时长（分钟）
            </label>
            <input
              id={`dur-${stream.id}`}
              type="number"
              min={0}
              step={1}
              placeholder="180"
              value={durationMin}
              onChange={(e) => setDurationMin(e.target.value)}
              className="ui-input py-1.5 text-xs font-mono"
            />
          </div>

          <div className="sm:col-span-5 lg:col-span-6">
            <label htmlFor={`title-${stream.id}`} className="ui-label">
              场次标题
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id={`title-${stream.id}`}
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="ui-input py-1.5 text-sm font-medium"
              />
              {isBasicDirty && (
                <button
                  type="submit"
                  disabled={savingBasic}
                  className="ui-btn-primary ui-btn-sm shrink-0"
                >
                  {savingBasic ? "保存..." : "保存"}
                </button>
              )}
            </div>
          </div>
        </form>

        {/* 区域 B：动态快捷标签芯片多选 */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-medium text-ink-muted mr-1">
            快捷标签：
          </span>
          {mergedTagOptions.map((tag) => {
            const active = stream.quickTags.includes(tag);
            const busy = togglingTag === tag;
            return (
              <button
                key={tag}
                type="button"
                disabled={busy}
                data-active={active}
                onClick={() => void handleToggleQuickTag(tag)}
                className="ui-chip-toggle"
              >
                {active ? `✓ ${tag}` : tag}
              </button>
            );
          })}
        </div>
      </div>

      {/* 卡片主体：已关联作品区 + 完整录播池区 */}
      <div className="p-4 sm:p-5 space-y-5">
        {/* 区域 C：已关联作品区 */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-ink">已关联作品</h3>
              <span className="ui-badge font-mono">
                {stream.works.length} 部
              </span>
            </div>
            <button
              type="button"
              onClick={() => onOpenExternalWorkPicker(stream)}
              className="ui-btn-secondary ui-btn-sm"
            >
              + 外部库检索新建并关联
            </button>
          </div>

          {stream.works.length === 0 ? (
            <div className="ui-panel px-3.5 py-3 text-xs text-ink-muted">
              本场暂未关联作品（如纯歌回 / 杂谈 / 电台场次可留空不关联）。
            </div>
          ) : (
            <div className="space-y-2">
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
                    className="ui-panel p-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <WorkPosterThumb
                        coverUrl={link.work.coverUrl}
                        posterUrl={link.work.posterUrl}
                        title={link.work.title}
                        categoryLabel={getWorkCategoryLabel(link.work.category)}
                        size="sm"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-ink truncate">
                            {link.work.title}
                          </span>
                          <span className="ui-badge ui-badge-accent">
                            {getWorkCategoryLabel(link.work.category)}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-ink-muted">
                          作品总进度：已看 {link.work.currentEpisode ?? 0}
                          {link.work.totalEpisodes !== null
                            ? ` / ${link.work.totalEpisodes} 集`
                            : " 集"}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center gap-1">
                        <label
                          htmlFor={`ep-${stream.id}-${link.workId}`}
                          className="text-xs text-ink-muted shrink-0"
                        >
                          看到第
                        </label>
                        <input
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
                          className="ui-input py-1 px-2 w-16 text-xs font-mono text-center"
                        />
                        <span className="text-xs text-ink-muted">集</span>
                      </div>

                      <input
                        type="text"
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
                        className="ui-input py-1 px-2.5 w-44 sm:w-52 text-xs"
                      />

                      {isDirty && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveWorkProgress(link)}
                          className="ui-btn-primary ui-btn-sm"
                        >
                          {isBusy ? "保存..." : "存进度"}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRemoveWork(link)}
                        className="ui-btn-ghost ui-btn-sm text-status-danger"
                      >
                        移除
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 库内作品快捷搜索关联 */}
          <div className="space-y-1.5">
            <div className="relative">
              <label htmlFor={`quick-link-${stream.id}`} className="sr-only">
                搜索库内已有作品快速关联
              </label>
              <input
                id={`quick-link-${stream.id}`}
                type="search"
                value={workQuery}
                onChange={(e) => setWorkQuery(e.target.value)}
                placeholder="搜库内已有作品名称/别称，点一下直接关联本场..."
                className="ui-input py-1.5 text-xs"
              />
            </div>

            {workQuery.trim() && (
              <div className="ui-panel p-2 space-y-1">
                {localWorkSuggestions.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 text-xs text-ink-muted">
                    <span>库内未搜到未关联的「{workQuery.trim()}」</span>
                    <button
                      type="button"
                      onClick={() => onOpenExternalWorkPicker(stream)}
                      className="text-accent hover:underline cursor-pointer"
                    >
                      去外部库检索新建 →
                    </button>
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
                        <span className="ui-badge">
                          {getWorkCategoryLabel(work.category)}
                        </span>
                      </span>
                      <span className="text-accent shrink-0">
                        {linkingWorkId === work.id ? "关联中..." : "+ 关联本场"}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* 区域 D：完整录播池区 */}
        <div className="space-y-3 pt-4 border-t border-line">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-ink">完整录播池</h3>
              <span className="ui-badge font-mono">
                {stream.videos.length} 条录播
              </span>
            </div>
            <span className="text-[11px] text-ink-muted">
              点击 B 站视频一律新开标签页跳转原稿，无站内 iframe
            </span>
          </div>

          {stream.videos.length === 0 ? (
            <div className="ui-panel px-3.5 py-3 text-xs text-ink-muted">
              本场暂无录播源（版权缺源或骨架场次会完整保留，也可在下方贴 BV 号补挂）。
            </div>
          ) : (
            <div className="space-y-2.5">
              {stream.videos.map((video) => (
                <StreamVideoCard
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
                  onVideoDeleted={(videoId) =>
                    onStreamReplaced({
                      ...stream,
                      videos: stream.videos.filter((v) => v.id !== videoId),
                    })
                  }
                  onNotify={onNotify}
                  onError={onError}
                />
              ))}
            </div>
          )}

          {/* 贴 BV 补挂录播行 */}
          <form
            onSubmit={handleAddVideo}
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <div className="flex-1 min-w-0">
              <label htmlFor={`add-bv-${stream.id}`} className="sr-only">
                贴入 BV 号或 B 站视频链接补挂录播
              </label>
              <input
                id={`add-bv-${stream.id}`}
                type="text"
                value={bvidInput}
                onChange={(e) => setBvidInput(e.target.value)}
                placeholder="贴入 BV 号或 B 站视频链接，一键拉取元信息补挂录播..."
                className="ui-input py-1.5 text-xs font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={addingVideo || !bvidInput.trim()}
              className="ui-btn-secondary ui-btn-sm shrink-0"
            >
              {addingVideo ? "拉取挂载中..." : "+ 补挂录播"}
            </button>
          </form>
        </div>
      </div>

      {/* 区域 E：卡片底部一键过稿动作栏 */}
      <div className="px-4 sm:px-5 py-3 border-t border-line bg-surface-muted/50 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {confirmDelete ? (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                disabled={deleting || statusBusy}
                onClick={() => void handleDeleteStream()}
                className="ui-btn-danger ui-btn-sm"
              >
                {deleting ? "删除中..." : "确认彻底删除"}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
                className="ui-btn-ghost ui-btn-sm"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={deleting || statusBusy}
              onClick={() => setConfirmDelete(true)}
              className="ui-btn-ghost ui-btn-sm text-status-danger"
            >
              删除场次
            </button>
          )}

          {stream.clips.length > 0 && (
            <span className="ui-badge font-mono">
              关联切片 {stream.clips.length} 条
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {stream.status === "draft" && (
            <>
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleChangeStatus("archived")}
                className="ui-btn-secondary ui-btn-sm"
              >
                归档隐藏
              </button>
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleChangeStatus("published")}
                className="ui-btn-primary"
              >
                {statusBusy ? "提交中..." : "✓ 确认发布"}
              </button>
            </>
          )}

          {stream.status === "published" && (
            <>
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleChangeStatus("draft")}
                className="ui-btn-secondary ui-btn-sm"
              >
                退回草稿
              </button>
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleChangeStatus("archived")}
                className="ui-btn-ghost ui-btn-sm"
              >
                归档隐藏
              </button>
            </>
          )}

          {stream.status === "archived" && (
            <>
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleChangeStatus("draft")}
                className="ui-btn-secondary ui-btn-sm"
              >
                退回草稿
              </button>
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleChangeStatus("published")}
                className="ui-btn-primary ui-btn-sm"
              >
                恢复发布
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

export function InboxManager() {
  const [statusTab, setStatusTab] = useState<StreamStatus>("draft");
  const [quickTagFilter, setQuickTagFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");

  const [streams, setStreams] = useState<StreamDetailDto[]>([]);
  const [quickTagOptions, setQuickTagOptions] = useState<string[]>([
    ...siteConfig.defaultStreamQuickTags,
  ]);
  const [allWorks, setAllWorks] = useState<WorkDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 多选批量过稿
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchBusy, setBatchBusy] = useState(false);

  // 外部检索新建并关联作品弹窗
  const [pickerStream, setPickerStream] = useState<StreamDetailDto | null>(
    null,
  );
  const [pickerSubmitting, setPickerSubmitting] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);

  // 新建场次草稿弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<"bvid" | "manual">("bvid");
  const [createBvid, setCreateBvid] = useState("");
  const [bvidPreview, setBvidPreview] =
    useState<BilibiliVideoCheckResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [createTitle, setCreateTitle] = useState("");
  const [createDate, setCreateDate] = useState(() => getTodayBeijingDate());
  const [createStartTime, setCreateStartTime] = useState("");
  const [createDurationMin, setCreateDurationMin] = useState("");
  const [createQuickTags, setCreateQuickTags] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadAuxData = useCallback(async () => {
    try {
      const [tagsRes, worksRes] = await Promise.all([
        getStreamQuickTags(),
        listWorks(),
      ]);
      setQuickTagOptions(tagsRes.config);
      setAllWorks(worksRes);
    } catch {
      // 辅助数据加载失败时不阻断主列表
    }
  }, []);

  const loadStreams = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listStreamsWithDetail({
        status: statusTab,
        q: appliedQuery,
        quickTag: quickTagFilter,
      });
      setStreams(items);
      setSelectedIds(new Set());
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusTab, appliedQuery, quickTagFilter]);

  useEffect(() => {
    void loadAuxData();
  }, [loadAuxData]);

  useEffect(() => {
    void loadStreams();
  }, [loadStreams]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput.trim());
  };

  const handleResetFilters = () => {
    setSearchInput("");
    setAppliedQuery("");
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
    setBatchBusy(true);
    setError(null);
    setNotice(null);
    try {
      await batchUpdateStreamStatus(ids, nextStatus);
      setNotice(
        `已批量将 ${ids.length} 场直播切换为「${STREAM_STATUS_META[nextStatus].label}」。`,
      );
      await loadStreams();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBatchBusy(false);
    }
  };

  // ==================== 外部检索新建并关联作品 ====================
  const handleConfirmExternalWorks = async (
    selection: WorkLookupPickerSelection,
  ) => {
    if (!pickerStream) return;
    setPickerSubmitting(true);
    setPickerError(null);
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
      setPickerStream(null);
      setNotice(`已为场次「${pickerStream.title}」关联 ${newlyLinked.length} 部作品。`);
      void loadAuxData();
    } catch (err) {
      setPickerError(extractErrorMessage(err));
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
    setPickerError(null);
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
      setPickerStream(null);
      setNotice(`已创建作品《${created.title}》并关联到本场直播。`);
      void loadAuxData();
    } catch (err) {
      setPickerError(extractErrorMessage(err));
    } finally {
      setPickerSubmitting(false);
    }
  };

  // ==================== 新建场次草稿 ====================
  const openCreateModal = () => {
    setCreateMode("bvid");
    setCreateBvid("");
    setBvidPreview(null);
    setCreateTitle("");
    setCreateDate(getTodayBeijingDate());
    setCreateStartTime("");
    setCreateDurationMin("");
    setCreateQuickTags([]);
    setCreateError(null);
    setCreateOpen(true);
  };

  const handlePreviewBvid = async () => {
    const bvid = normalizeBvid(createBvid);
    if (!bvid) {
      setCreateError("请输入有效的 BV 号或 B 站视频链接");
      return;
    }
    setPreviewLoading(true);
    setCreateError(null);
    try {
      const res = await lookupBilibiliVideo(bvid);
      setBvidPreview(res);
      if (!createTitle.trim()) {
        setCreateTitle(res.item.title);
      }
      const pubBeijingDate = getBeijingDateFromIso(res.item.pubDate);
      if (pubBeijingDate) {
        setCreateDate(pubBeijingDate);
      }
    } catch (err) {
      setBvidPreview(null);
      setCreateError(extractErrorMessage(err));
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    const trimmedTime = createStartTime.trim();
    if (trimmedTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmedTime)) {
      setCreateError("开播时刻请使用 HH:MM 格式，或留空");
      return;
    }

    let durationSec: number | null = null;
    if (createDurationMin.trim()) {
      const minNum = Number(createDurationMin.trim());
      if (!Number.isFinite(minNum) || minNum < 0) {
        setCreateError("直播时长需为非负数字（分钟），或留空");
        return;
      }
      durationSec = Math.round(minNum * 60);
    }

    if (createMode === "bvid") {
      const bvid = normalizeBvid(createBvid);
      if (!bvid) {
        setCreateError("请输入有效的 BV 号（如 BV1xx411c7mD）或 B 站视频链接");
        return;
      }
      setCreating(true);
      try {
        const created = await createStream({
          bvid,
          ...(createTitle.trim() ? { title: createTitle.trim() } : {}),
          ...(createDate ? { streamDate: createDate } : {}),
          startTime: trimmedTime || null,
          durationSec,
          quickTags: createQuickTags,
          status: "draft",
        });
        setCreateOpen(false);
        setNotice(`已从 ${bvid} 新建场次草稿「${created.title}」。`);
        if (statusTab !== "draft") {
          setStatusTab("draft");
        } else {
          await loadStreams();
        }
      } catch (err) {
        setCreateError(extractErrorMessage(err));
      } finally {
        setCreating(false);
      }
      return;
    }

    // 手填骨架场次
    if (!createTitle.trim()) {
      setCreateError("请填写场次标题");
      return;
    }
    if (!createDate) {
      setCreateError("请选择开播日期");
      return;
    }

    setCreating(true);
    try {
      const created = await createStream({
        title: createTitle.trim(),
        streamDate: createDate,
        startTime: trimmedTime || null,
        durationSec,
        quickTags: createQuickTags,
        status: "draft",
      });
      setCreateOpen(false);
      setNotice(`已创建骨架场次草稿「${created.title}」。`);
      if (statusTab !== "draft") {
        setStatusTab("draft");
      } else {
        await loadStreams();
      }
    } catch (err) {
      setCreateError(extractErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 顶部控制条：状态切换 + 搜索 + 快捷标签筛选 + 新建场次草稿 */}
      <section className="ui-card p-4 sm:p-5 space-y-4">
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
                  className={[
                    "px-3 py-1.5 text-xs sm:text-sm rounded-control cursor-pointer transition-colors ui-focus-ring",
                    active
                      ? "bg-surface text-ink font-medium shadow-card"
                      : "text-ink-secondary hover:text-ink",
                  ].join(" ")}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="ui-btn-primary shrink-0 self-start sm:self-auto"
          >
            + 新建场次草稿
          </button>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="flex-1 min-w-0">
            <label htmlFor="inbox-search" className="sr-only">
              搜索场次标题、关联作品或快捷标签
            </label>
            <input
              id="inbox-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索场次标题、关联作品名称或快捷标签..."
              className="ui-input"
            />
          </div>

          <div className="sm:w-40 shrink-0">
            <label htmlFor="inbox-tag-filter" className="sr-only">
              按快捷标签筛选
            </label>
            <select
              id="inbox-tag-filter"
              value={quickTagFilter}
              onChange={(e) => setQuickTagFilter(e.target.value)}
              className="ui-select"
            >
              <option value="">全部快捷标签</option>
              {quickTagOptions.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button type="submit" className="ui-btn-secondary">
              搜索
            </button>
            {(appliedQuery || searchInput || quickTagFilter) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="ui-btn-ghost"
              >
                重置
              </button>
            )}
          </div>
        </form>

        {/* 批量选择与批量过稿条 */}
        {!loading && streams.length > 0 && (
          <div className="ui-panel px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleSelectAll}
                className="ui-checkbox"
              />
              <span>
                {selectedIds.size > 0
                  ? `已选 ${selectedIds.size} / ${streams.length} 场`
                  : `全选当前列表（共 ${streams.length} 场）`}
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              {statusTab !== "published" && (
                <button
                  type="button"
                  disabled={selectedIds.size === 0 || batchBusy}
                  onClick={() => void handleBatchStatus("published")}
                  className="ui-btn-primary ui-btn-sm"
                >
                  {batchBusy
                    ? "处理中..."
                    : `批量发布（${selectedIds.size}）`}
                </button>
              )}
              {statusTab !== "archived" && (
                <button
                  type="button"
                  disabled={selectedIds.size === 0 || batchBusy}
                  onClick={() => void handleBatchStatus("archived")}
                  className="ui-btn-secondary ui-btn-sm"
                >
                  批量归档（{selectedIds.size}）
                </button>
              )}
              {statusTab !== "draft" && (
                <button
                  type="button"
                  disabled={selectedIds.size === 0 || batchBusy}
                  onClick={() => void handleBatchStatus("draft")}
                  className="ui-btn-ghost ui-btn-sm"
                >
                  批量退回草稿
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {notice && (
        <div
          role="status"
          className="ui-alert-ok flex items-center justify-between gap-2"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs underline cursor-pointer shrink-0"
          >
            关闭
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="ui-alert-danger flex items-center justify-between gap-2"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadStreams()}
            className="ui-btn-secondary ui-btn-sm shrink-0"
          >
            重试
          </button>
        </div>
      )}

      {/* 场次卡片主列表 */}
      <section className="space-y-4">
        {loading ? (
          <div className="ui-card p-8 text-center text-sm text-ink-muted">
            正在加载「{STREAM_STATUS_META[statusTab].label}」场次列表...
          </div>
        ) : streams.length === 0 ? (
          <div className="ui-card p-8 sm:p-10 text-center space-y-3">
            <p className="text-base font-medium text-ink">
              当前「{STREAM_STATUS_META[statusTab].label}」收件箱为空
            </p>
            <p className="text-xs sm:text-sm text-ink-muted max-w-md mx-auto leading-relaxed">
              {appliedQuery || quickTagFilter
                ? "没有匹配当前搜索或标签条件的场次，可以清空筛选重试。"
                : statusTab === "draft"
                  ? "定时采集生成的 AI 场次草稿会出现在这里等待确认发布；你也可以直接贴 BV 号新建一条草稿。"
                  : "切换到其他状态标签页查看已有场次，或新建一条场次草稿。"}
            </p>
            <div className="pt-1 flex flex-wrap justify-center gap-2.5">
              {(appliedQuery || quickTagFilter) && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="ui-btn-secondary"
                >
                  清空筛选
                </button>
              )}
              <button
                type="button"
                onClick={openCreateModal}
                className="ui-btn-primary"
              >
                + 新建场次草稿
              </button>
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
              onStreamDeleted={(id) => {
                setStreams((prev) => prev.filter((item) => item.id !== id));
                setSelectedIds((prev) => {
                  const next = new Set(prev);
                  next.delete(id);
                  return next;
                });
              }}
              onOpenExternalWorkPicker={(target) => {
                setPickerError(null);
                setPickerStream(target);
              }}
              onNotify={(msg) => {
                setError(null);
                setNotice(msg);
              }}
              onError={(msg) => setError(msg)}
            />
          ))
        )}
      </section>

      {/* ==================== 弹窗 1：快捷新建场次草稿 ==================== */}
      <AdminModal
        open={createOpen}
        onClose={() => {
          if (!creating) setCreateOpen(false);
        }}
        title="新建场次草稿"
        subtitle="支持直接贴 BV 号一步拉取 B 站元数据建草稿，或手填日期标题创建无录播骨架场次。"
        size="md"
        footer={
          <>
            <button
              type="button"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
              className="ui-btn-ghost"
            >
              取消
            </button>
            <button
              type="submit"
              form="create-stream-draft-form"
              disabled={creating}
              className="ui-btn-primary"
            >
              {creating ? "创建草稿中..." : "创建场次草稿"}
            </button>
          </>
        }
      >
        <form
          id="create-stream-draft-form"
          onSubmit={handleCreateSubmit}
          className="space-y-4"
        >
          <div
            role="tablist"
            aria-label="选择建草稿方式"
            className="inline-flex items-center gap-1 rounded-control border border-line bg-surface-muted p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={createMode === "bvid"}
              onClick={() => {
                setCreateMode("bvid");
                setCreateError(null);
              }}
              className={[
                "px-3 py-1.5 text-xs rounded-control cursor-pointer transition-colors ui-focus-ring",
                createMode === "bvid"
                  ? "bg-surface text-ink font-medium shadow-card"
                  : "text-ink-secondary hover:text-ink",
              ].join(" ")}
            >
              贴 BV 一步建草稿
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={createMode === "manual"}
              onClick={() => {
                setCreateMode("manual");
                setCreateError(null);
              }}
              className={[
                "px-3 py-1.5 text-xs rounded-control cursor-pointer transition-colors ui-focus-ring",
                createMode === "manual"
                  ? "bg-surface text-ink font-medium shadow-card"
                  : "text-ink-secondary hover:text-ink",
              ].join(" ")}
            >
              手填骨架场次
            </button>
          </div>

          {createError && (
            <div role="alert" className="ui-alert-danger text-xs">
              {createError}
            </div>
          )}

          {createMode === "bvid" && (
            <div className="space-y-3">
              <div>
                <label htmlFor="create-draft-bvid" className="ui-label">
                  B 站 BV 号或视频链接 *
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="create-draft-bvid"
                    type="text"
                    autoFocus
                    value={createBvid}
                    onChange={(e) => {
                      setCreateBvid(e.target.value);
                      setBvidPreview(null);
                    }}
                    placeholder="BV1xx411c7mD 或 https://www.bilibili.com/video/BV..."
                    className="ui-input font-mono flex-1"
                  />
                  <button
                    type="button"
                    disabled={previewLoading || !createBvid.trim()}
                    onClick={() => void handlePreviewBvid()}
                    className="ui-btn-secondary shrink-0"
                  >
                    {previewLoading ? "读取中..." : "读取预览"}
                  </button>
                </div>
                <p className="text-[11px] text-ink-muted mt-1">
                  标题与日期可留空，提交时将自动从 B 站稿件标题与发布日期生成草稿占位值，后续可在收件箱卡片上直接修改。
                </p>
              </div>

              {bvidPreview && (
                <div className="ui-panel p-3 space-y-2">
                  <div className="flex items-start gap-3">
                    <VideoCoverThumb
                      url={bvidPreview.item.coverUrl}
                      title={bvidPreview.item.title}
                    />
                    <div className="min-w-0 flex-1 space-y-1 text-xs">
                      <p className="font-semibold text-ink break-words">
                        {bvidPreview.item.title}
                      </p>
                      <p className="text-ink-secondary">
                        UP：{bvidPreview.item.uploaderName}（UID{" "}
                        {bvidPreview.item.uploaderUid}） ·{" "}
                        {bvidPreview.item.pages.length || 1} P
                      </p>
                    </div>
                  </div>
                  {(bvidPreview.blocked.bvid || bvidPreview.blocked.uid) && (
                    <div role="alert" className="ui-alert-danger text-xs">
                      警告：该稿件或 UP 主已命中黑名单，无法收录挂载。
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5">
              <label htmlFor="create-draft-date" className="ui-label">
                开播日期{createMode === "manual" ? " *" : "（可选覆盖）"}
              </label>
              <input
                id="create-draft-date"
                type="date"
                required={createMode === "manual"}
                value={createDate}
                onChange={(e) => setCreateDate(e.target.value)}
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="create-draft-time" className="ui-label">
                开播时刻（选填）
              </label>
              <input
                id="create-draft-time"
                type="text"
                placeholder="20:00"
                value={createStartTime}
                onChange={(e) => setCreateStartTime(e.target.value)}
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="create-draft-dur" className="ui-label">
                时长（分钟）
              </label>
              <input
                id="create-draft-dur"
                type="number"
                min={0}
                step={1}
                placeholder="180"
                value={createDurationMin}
                onChange={(e) => setCreateDurationMin(e.target.value)}
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-12">
              <label htmlFor="create-draft-title" className="ui-label">
                场次标题{createMode === "manual" ? " *" : "（留空则采用稿件标题）"}
              </label>
              <input
                id="create-draft-title"
                type="text"
                required={createMode === "manual"}
                value={createTitle}
                onChange={(e) => setCreateTitle(e.target.value)}
                placeholder="例如：2026-12-01 晚间一起看剧 + 杂谈"
                className="ui-input"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="ui-label mb-0">快捷标签（选填）</span>
            <div className="flex flex-wrap gap-1.5">
              {quickTagOptions.map((tag) => {
                const active = createQuickTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    data-active={active}
                    onClick={() =>
                      setCreateQuickTags((prev) =>
                        active
                          ? prev.filter((item) => item !== tag)
                          : [...prev, tag],
                      )
                    }
                    className="ui-chip-toggle"
                  >
                    {active ? `✓ ${tag}` : tag}
                  </button>
                );
              })}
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
        subtitle="搜索 Bangumi / TMDB / Steam 目录勾选作品，一键入库并关联至当前直播场次。"
        size="lg"
      >
        {pickerStream && (
          <WorkLookupPicker
            mode="stream"
            linkedWorkIds={new Set(pickerStream.works.map((w) => w.workId))}
            submitting={pickerSubmitting}
            submitError={pickerError}
            onConfirmSelection={handleConfirmExternalWorks}
            onManualCreate={handleManualCreateAndLink}
            onCancel={() => setPickerStream(null)}
          />
        )}
      </AdminModal>
    </div>
  );
}
