import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { Link, useParams } from "react-router";
import { siteConfig } from "@/config/site.config";
import type {
  StreamCategory,
  StreamDetailDto,
  StreamStatus,
  StreamWorkDto,
  TagDto,
  UploaderDto,
  WorkDto,
} from "@/shared/types";
import {
  batchCreateWorks,
  createTag,
  createWork,
  getStream,
  listTags,
  listUploaders,
  listWorks,
  removeStreamWork,
  updateStream,
  updateStreamStatus,
  updateWork,
  upsertStreamWork,
  type CreateWorkInput,
} from "@/web/api/admin";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { StreamSegmentsSection } from "@/web/pages/admin/StreamSegmentsSection";
import { StreamSourcesSection } from "@/web/pages/admin/StreamSourcesSection";
import {
  WorkLookupPicker,
  type SingleStreamProgressInput,
  type WorkLookupPickerSelection,
} from "@/web/pages/admin/WorkLookupPicker";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import {
  STREAM_CATEGORIES,
  STREAM_STATUS_META,
  WORK_PROGRESS_BADGE,
  extractErrorMessage,
  formatStreamWorkBadge,
  getStreamCategoryLabel,
  getWorkCategoryLabel,
  sortVideoSources,
} from "@/web/pages/admin/adminUtils";

export function StreamEditor() {
  const { id } = useParams<{ id: string }>();

  const [stream, setStream] = useState<StreamDetailDto | null>(null);
  const [allTags, setAllTags] = useState<TagDto[]>([]);
  const [allWorks, setAllWorks] = useState<WorkDto[]>([]);
  const [allUploaders, setAllUploaders] = useState<UploaderDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // 当前选中的录播源 ID（驱动下方强绑定时间轴视图）
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const [addSourceModalSignal, setAddSourceModalSignal] = useState(0);

  // 顶部状态流转
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  // 编辑基础信息弹窗
  const [metaModalOpen, setMetaModalOpen] = useState(false);
  const [streamDate, setStreamDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [title, setTitle] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<
    StreamCategory[]
  >([]);
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);

  // 扁平标签条状态
  const [savingTagId, setSavingTagId] = useState<string | null>(null);
  const [quickTagName, setQuickTagName] = useState("");
  const [creatingQuickTag, setCreatingQuickTag] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);

  // 关联作品条状态
  const [workNotice, setWorkNotice] = useState<string | null>(null);
  const [workError, setWorkError] = useState<string | null>(null);
  const [suggestCompleteWork, setSuggestCompleteWork] = useState<{
    workId: string;
    title: string;
  } | null>(null);
  const [completingWork, setCompletingWork] = useState(false);
  const [removingWorkId, setRemovingWorkId] = useState<string | null>(null);

  // 「+ 关联作品」双页签弹窗状态
  const [linkWorkModalOpen, setLinkWorkModalOpen] = useState(false);
  const [linkWorkTab, setLinkWorkTab] = useState<"library" | "external">(
    "library",
  );
  const [libSearch, setLibSearch] = useState("");
  const [selectedLibWorkId, setSelectedLibWorkId] = useState<string | null>(
    null,
  );
  const [linkEpisodeEnd, setLinkEpisodeEnd] = useState("");
  const [linkProgressNote, setLinkProgressNote] = useState("");
  const [linkingWork, setLinkingWork] = useState(false);
  const [linkWorkModalError, setLinkWorkModalError] = useState<string | null>(
    null,
  );

  // 外部作品库批量勾选状态（在「+ 关联作品」页签 2 中使用）
  const [extInitialQuery, setExtInitialQuery] = useState("");
  const [batchLinkingExternal, setBatchLinkingExternal] = useState(false);
  const [extBatchError, setExtBatchError] = useState<string | null>(null);

  // 编辑单条已关联作品进度弹窗
  const [editingStreamWork, setEditingStreamWork] =
    useState<StreamWorkDto | null>(null);
  const [editSwEpisode, setEditSwEpisode] = useState("");
  const [editSwNote, setEditSwNote] = useState("");
  const [savingSw, setSavingSw] = useState(false);
  const [editSwError, setEditSwError] = useState<string | null>(null);

  const resolveActiveSource = useCallback(
    (detail: StreamDetailDto, preferredId?: string) => {
      const sorted = sortVideoSources(detail.sources);
      if (preferredId && sorted.some((s) => s.id === preferredId)) {
        setActiveSourceId(preferredId);
        return;
      }
      setActiveSourceId((prev) => {
        if (prev && sorted.some((s) => s.id === prev)) return prev;
        return sorted[0]?.id ?? null;
      });
    },
    [],
  );

  const refreshStream = useCallback(
    async (preferredSourceId?: string) => {
      if (!id) return;
      const detail = await getStream(id);
      setStream(detail);
      resolveActiveSource(detail, preferredSourceId);
    },
    [id, resolveActiveSource],
  );

  const refreshUploaders = useCallback(async () => {
    try {
      const items = await listUploaders();
      setAllUploaders(items);
    } catch {
      // 录播员刷新失败不阻断当前编辑流程
    }
  }, []);

  const refreshWorks = useCallback(async () => {
    try {
      const items = await listWorks();
      setAllWorks(items);
    } catch {
      // 静默忽略
    }
  }, []);

  const loadAll = useCallback(async () => {
    if (!id) {
      setLoadError("缺少场次 ID 参数");
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [detail, tags, works, uploaders] = await Promise.all([
        getStream(id),
        listTags().catch(() => [] as TagDto[]),
        listWorks().catch(() => [] as WorkDto[]),
        listUploaders().catch(() => [] as UploaderDto[]),
      ]);
      setStream(detail);
      resolveActiveSource(detail);
      setAllTags(tags);
      setAllWorks(works);
      setAllUploaders(uploaders);
    } catch (err) {
      setLoadError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id, resolveActiveSource]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const sortedSources = useMemo(
    () => (stream ? sortVideoSources(stream.sources) : []),
    [stream],
  );

  const activeSource = useMemo(
    () => sortedSources.find((s) => s.id === activeSourceId) ?? sortedSources[0] ?? null,
    [sortedSources, activeSourceId],
  );

  const segmentCountsBySource = useMemo(() => {
    const map = new Map<string, number>();
    if (!stream) return map;
    for (const seg of stream.segments) {
      map.set(seg.sourceId, (map.get(seg.sourceId) ?? 0) + 1);
    }
    return map;
  }, [stream]);

  const linkedWorkIds = useMemo(
    () => new Set((stream?.works ?? []).map((sw) => sw.workId)),
    [stream],
  );

  const filteredLibraryWorks = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    if (!q) return allWorks;
    return allWorks.filter(
      (w) =>
        w.title.toLowerCase().includes(q) ||
        w.aliases.some((a) => a.toLowerCase().includes(q)),
    );
  }, [allWorks, libSearch]);

  const boundTagIds = useMemo(
    () => new Set((stream?.tags ?? []).map((t) => t.id)),
    [stream],
  );

  // ==================== 状态流转 ====================
  const handleStatusChange = async (nextStatus: StreamStatus) => {
    if (!stream) return;
    setUpdatingStatus(true);
    setStatusError(null);
    setStatusNotice(null);
    try {
      const updated = await updateStreamStatus(stream.id, nextStatus);
      setStream(updated);
      setStatusNotice(
        `场次状态已切换为「${STREAM_STATUS_META[nextStatus].label}」。`,
      );
    } catch (err) {
      setStatusError(extractErrorMessage(err));
    } finally {
      setUpdatingStatus(false);
    }
  };

  // ==================== 基础信息弹窗 ====================
  const openMetaModal = () => {
    if (!stream) return;
    setStreamDate(stream.streamDate);
    setStartTime(stream.startTime ?? "");
    setTitle(stream.title);
    setSelectedCategories(stream.categories ?? []);
    setMetaError(null);
    setMetaModalOpen(true);
  };

  const closeMetaModal = () => {
    if (savingMeta) return;
    setMetaModalOpen(false);
    setMetaError(null);
  };

  const toggleCategory = (category: StreamCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(category)
        ? prev.filter((item) => item !== category)
        : [...prev, category],
    );
  };

  const handleSaveMeta = async (e: FormEvent) => {
    e.preventDefault();
    if (!stream) return;
    const trimmedDate = streamDate.trim();
    const trimmedTitle = title.trim();
    const trimmedTime = startTime.trim();

    if (!trimmedDate) {
      setMetaError("请填写直播日期");
      return;
    }
    if (!trimmedTitle) {
      setMetaError("请填写场次标题");
      return;
    }
    if (trimmedTime && !/^\d{2}:\d{2}$/.test(trimmedTime)) {
      setMetaError("开播时间格式需为 HH:mm（例如 20:00）");
      return;
    }

    setSavingMeta(true);
    setMetaError(null);
    setStatusNotice(null);
    try {
      const updated = await updateStream(stream.id, {
        streamDate: trimmedDate,
        startTime: trimmedTime || null,
        title: trimmedTitle,
        categories: selectedCategories,
      });
      setStream(updated);
      setMetaModalOpen(false);
      setStatusNotice("场次基础信息与直播分类已保存。");
    } catch (err) {
      setMetaError(extractErrorMessage(err));
    } finally {
      setSavingMeta(false);
    }
  };

  // ==================== 扁平标签条（即时绑定 + 回车速建） ====================
  const handleToggleTag = async (tagId: string) => {
    if (!stream || savingTagId) return;
    const currentIds = stream.tags.map((t) => t.id);
    const nextIds = currentIds.includes(tagId)
      ? currentIds.filter((tid) => tid !== tagId)
      : [...currentIds, tagId];

    setSavingTagId(tagId);
    setTagError(null);
    try {
      const updated = await updateStream(stream.id, { tagIds: nextIds });
      setStream(updated);
    } catch (err) {
      setTagError(extractErrorMessage(err));
    } finally {
      setSavingTagId(null);
    }
  };

  const handleQuickCreateAndBindTag = async (e: FormEvent) => {
    e.preventDefault();
    if (!stream) return;
    const trimmed = quickTagName.trim();
    if (!trimmed) return;

    setCreatingQuickTag(true);
    setTagError(null);
    try {
      // 若词表中已存在同名标签，直接绑定而无需重复报错
      let targetTag = allTags.find(
        (t) => t.name.trim().toLowerCase() === trimmed.toLowerCase(),
      );
      if (!targetTag) {
        targetTag = await createTag({ name: trimmed });
        setAllTags((prev) => [...prev, targetTag!]);
      }

      const currentIds = stream.tags.map((t) => t.id);
      if (!currentIds.includes(targetTag.id)) {
        const updated = await updateStream(stream.id, {
          tagIds: [...currentIds, targetTag.id],
        });
        setStream(updated);
      }
      setQuickTagName("");
    } catch (err) {
      setTagError(extractErrorMessage(err));
    } finally {
      setCreatingQuickTag(false);
    }
  };

  // ==================== 关联作品弹窗 ====================
  const openLinkWorkModal = (initialTab: "library" | "external" = "library") => {
    setLinkWorkTab(initialTab);
    setLibSearch("");
    setSelectedLibWorkId(null);
    setLinkEpisodeEnd("");
    setLinkProgressNote("");
    setLinkWorkModalError(null);
    setExtInitialQuery("");
    setBatchLinkingExternal(false);
    setExtBatchError(null);
    setLinkWorkModalOpen(true);
  };

  const closeLinkWorkModal = () => {
    if (linkingWork || batchLinkingExternal) return;
    setLinkWorkModalOpen(false);
  };

  const parseEpisodeInput = (
    raw: string,
  ): { ok: true; value: number | null } | { ok: false; error: string } => {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: null };
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      return { ok: false, error: "本场看到第几集需为正整数，或留空" };
    }
    return { ok: true, value: parsed };
  };

  const handleLinkFromLibrary = async (e: FormEvent) => {
    e.preventDefault();
    if (!stream) return;
    if (!selectedLibWorkId) {
      setLinkWorkModalError("请先在列表中选择一部已有作品");
      return;
    }
    const epParsed = parseEpisodeInput(linkEpisodeEnd);
    if (!epParsed.ok) {
      setLinkWorkModalError(epParsed.error);
      return;
    }

    setLinkingWork(true);
    setLinkWorkModalError(null);
    setWorkNotice(null);
    setWorkError(null);
    try {
      const res = await upsertStreamWork(stream.id, selectedLibWorkId, {
        episodeEnd: epParsed.value,
        progressNote: linkProgressNote.trim() || null,
      });
      setLinkWorkModalOpen(false);
      setWorkNotice(`已关联作品《${res.item.work.title}》。`);
      if (res.suggestComplete) {
        setSuggestCompleteWork({
          workId: res.item.workId,
          title: res.item.work.title,
        });
      }
      await Promise.all([refreshStream(), refreshWorks()]);
    } catch (err) {
      setLinkWorkModalError(extractErrorMessage(err));
    } finally {
      setLinkingWork(false);
    }
  };

  const handleBatchLinkFromPicker = async (
    selection: WorkLookupPickerSelection,
  ) => {
    if (!stream) return;
    setBatchLinkingExternal(true);
    setExtBatchError(null);
    setWorkNotice(null);
    setWorkError(null);
    try {
      let createdCount = 0;
      const targetIds = new Set<string>(selection.existingWorkIds);

      if (selection.newItems.length > 0) {
        const batchRes = await batchCreateWorks(selection.newItems);
        createdCount = batchRes.created.length;
        for (const w of batchRes.created) targetIds.add(w.id);
        for (const w of batchRes.existing) targetIds.add(w.id);
      }

      const idList = Array.from(targetIds);
      let completedSuggestion: { workId: string; title: string } | null = null;

      for (const workId of idList) {
        const payload =
          idList.length === 1 && selection.singleStreamProgress
            ? selection.singleStreamProgress
            : {};
        const res = await upsertStreamWork(stream.id, workId, payload);
        if (res.suggestComplete) {
          completedSuggestion = {
            workId: res.item.workId,
            title: res.item.work.title,
          };
        }
      }

      setLinkWorkModalOpen(false);
      setWorkNotice(
        createdCount > 0
          ? `已关联 ${idList.length} 部作品（其中新入库 ${createdCount} 部）。`
          : `已关联 ${idList.length} 部库中作品至本场。`,
      );
      if (completedSuggestion) {
        setSuggestCompleteWork(completedSuggestion);
      }
      await Promise.all([refreshStream(), refreshWorks()]);
    } catch (err) {
      setExtBatchError(extractErrorMessage(err));
    } finally {
      setBatchLinkingExternal(false);
    }
  };

  const handleManualCreateAndLink = async (
    input: CreateWorkInput,
    streamProgress?: SingleStreamProgressInput,
  ) => {
    if (!stream) return;
    setBatchLinkingExternal(true);
    setExtBatchError(null);
    setWorkNotice(null);
    setWorkError(null);
    try {
      const created = await createWork(input);
      const res = await upsertStreamWork(
        stream.id,
        created.id,
        streamProgress ?? {},
      );
      setLinkWorkModalOpen(false);
      setWorkNotice(`已手动建档并关联作品《${created.title}》。`);
      if (res.suggestComplete) {
        setSuggestCompleteWork({
          workId: res.item.workId,
          title: res.item.work.title,
        });
      }
      await Promise.all([refreshStream(), refreshWorks()]);
    } catch (err) {
      setExtBatchError(extractErrorMessage(err));
    } finally {
      setBatchLinkingExternal(false);
    }
  };

  // ==================== 编辑 / 移除已关联作品 ====================
  const openEditStreamWork = (sw: StreamWorkDto) => {
    setEditingStreamWork(sw);
    setEditSwEpisode(sw.episodeEnd !== null ? String(sw.episodeEnd) : "");
    setEditSwNote(sw.progressNote ?? "");
    setEditSwError(null);
  };

  const closeEditStreamWork = () => {
    if (savingSw) return;
    setEditingStreamWork(null);
    setEditSwError(null);
  };

  const handleSaveStreamWork = async (e: FormEvent) => {
    e.preventDefault();
    if (!stream || !editingStreamWork) return;
    const epParsed = parseEpisodeInput(editSwEpisode);
    if (!epParsed.ok) {
      setEditSwError(epParsed.error);
      return;
    }

    setSavingSw(true);
    setEditSwError(null);
    setWorkNotice(null);
    try {
      const res = await upsertStreamWork(stream.id, editingStreamWork.workId, {
        episodeEnd: epParsed.value,
        progressNote: editSwNote.trim() || null,
      });
      setEditingStreamWork(null);
      setWorkNotice(`已更新本场《${res.item.work.title}》进度。`);
      if (res.suggestComplete) {
        setSuggestCompleteWork({
          workId: res.item.workId,
          title: res.item.work.title,
        });
      }
      await Promise.all([refreshStream(), refreshWorks()]);
    } catch (err) {
      setEditSwError(extractErrorMessage(err));
    } finally {
      setSavingSw(false);
    }
  };

  const handleRemoveStreamWork = async (sw: StreamWorkDto) => {
    if (!stream) return;
    setRemovingWorkId(sw.workId);
    setWorkError(null);
    setWorkNotice(null);
    try {
      await removeStreamWork(stream.id, sw.workId);
      if (editingStreamWork?.workId === sw.workId) {
        setEditingStreamWork(null);
      }
      if (suggestCompleteWork?.workId === sw.workId) {
        setSuggestCompleteWork(null);
      }
      setWorkNotice(`已从本场移除作品《${sw.work.title}》。`);
      await Promise.all([refreshStream(), refreshWorks()]);
    } catch (err) {
      setWorkError(extractErrorMessage(err));
    } finally {
      setRemovingWorkId(null);
    }
  };

  const handleMarkWorkCompleted = async () => {
    if (!suggestCompleteWork) return;
    setCompletingWork(true);
    setWorkError(null);
    try {
      await updateWork(suggestCompleteWork.workId, {
        progressStatus: "completed",
      });
      setWorkNotice(`已将《${suggestCompleteWork.title}》标记为「已看完」。`);
      setSuggestCompleteWork(null);
      await Promise.all([refreshStream(), refreshWorks()]);
    } catch (err) {
      setWorkError(extractErrorMessage(err));
    } finally {
      setCompletingWork(false);
    }
  };

  if (loading) {
    return (
      <section className="ui-card p-8 text-center text-sm text-ink-muted">
        正在加载场次详情、录播源与时间轴数据...
      </section>
    );
  }

  if (loadError || !stream) {
    return (
      <section role="alert" className="ui-card p-6 sm:p-8 space-y-4">
        <div className="flex items-center gap-2">
          <span className="ui-badge ui-badge-danger">加载失败</span>
        </div>
        <h2 className="text-lg font-semibold ui-display-heading">
          无法打开该场次编辑器
        </h2>
        <div className="ui-alert-danger">
          {loadError ?? "未找到该场次记录"}
        </div>
        <div className="flex items-center gap-3 pt-1">
          <Link to="/admin" className="ui-btn-secondary">
            ← 返回场次列表
          </Link>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="ui-btn-primary"
          >
            重新加载
          </button>
        </div>
      </section>
    );
  }

  const statusMeta = STREAM_STATUS_META[stream.status];

  return (
    <div className="space-y-5">
      {/* 区域 1：顶部精简概览卡（基础信息编辑收敛至弹窗） */}
      <section className="ui-card p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link to="/admin" className="ui-btn-ghost ui-btn-sm -ml-2">
                ← 返回场次列表
              </Link>
              <span className="ui-timestamp">
                {stream.streamDate}
                {stream.startTime ? ` ${stream.startTime}` : ""}
              </span>
              <span className={statusMeta.badgeClass}>{statusMeta.label}</span>
            </div>

            <h2 className="text-lg sm:text-xl font-semibold text-ink ui-display-heading break-words">
              {stream.title}
            </h2>

            {stream.categories.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {stream.categories.map((cat) => (
                  <span key={cat} className="ui-badge ui-badge-accent">
                    {getStreamCategoryLabel(cat)}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-ink-muted">
                尚未勾选直播分类，点击右侧「编辑基础信息」快速补充。
              </p>
            )}
          </div>

          {/* 状态流转与基础信息编辑入口 */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openMetaModal}
              className="ui-btn-secondary ui-btn-sm"
            >
              编辑基础信息
            </button>

            {stream.status !== "published" && (
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => void handleStatusChange("published")}
                className="ui-btn-primary ui-btn-sm"
              >
                {updatingStatus ? "处理中..." : "发布上线"}
              </button>
            )}
            {stream.status !== "draft" && (
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => void handleStatusChange("draft")}
                className="ui-btn-secondary ui-btn-sm"
              >
                退回草稿
              </button>
            )}
            {stream.status !== "archived" && (
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => void handleStatusChange("archived")}
                className="ui-btn-ghost ui-btn-sm"
              >
                归档隐藏
              </button>
            )}
          </div>
        </div>

        {statusNotice && (
          <div
            role="status"
            className="ui-alert-ok flex items-center justify-between gap-2"
          >
            <span>{statusNotice}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-xs underline cursor-pointer shrink-0"
            >
              关闭
            </button>
          </div>
        )}

        {statusError && (
          <div role="alert" className="ui-alert-danger">
            {statusError}
          </div>
        )}
      </section>

      {/* 区域 2：本场关联作品条 + 扁平标签条 */}
      <section className="ui-card p-4 sm:p-5 space-y-5">
        {/* 2A. 关联作品条 */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-ink">
                本场关联作品
              </h3>
              <span className="ui-badge font-mono">
                {stream.works.length} 部
              </span>
            </div>
            <button
              type="button"
              onClick={() => openLinkWorkModal("library")}
              className="ui-btn-secondary ui-btn-sm"
            >
              + 关联作品
            </button>
          </div>

          {suggestCompleteWork && (
            <div
              role="status"
              className="ui-alert-ok flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
            >
              <span>
                《{suggestCompleteWork.title}》本场进度已达到总集数，是否顺手将作品状态更新为「已看完」？
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={completingWork}
                  onClick={() => void handleMarkWorkCompleted()}
                  className="ui-btn-primary ui-btn-sm"
                >
                  {completingWork
                    ? "更新中..."
                    : `标记《${suggestCompleteWork.title}》为已看完`}
                </button>
                <button
                  type="button"
                  disabled={completingWork}
                  onClick={() => setSuggestCompleteWork(null)}
                  className="text-xs underline cursor-pointer"
                >
                  暂不
                </button>
              </div>
            </div>
          )}

          {workNotice && (
            <div
              role="status"
              className="ui-alert-ok flex items-center justify-between gap-2"
            >
              <span>{workNotice}</span>
              <button
                type="button"
                onClick={() => setWorkNotice(null)}
                className="text-xs underline cursor-pointer shrink-0"
              >
                关闭
              </button>
            </div>
          )}

          {workError && (
            <div role="alert" className="ui-alert-danger">
              {workError}
            </div>
          )}

          {stream.works.length === 0 ? (
            <p className="text-xs text-ink-muted">
              本场尚未关联作品（若是看剧、打游戏、看电影或特摄场次，点击「+ 关联作品」可从已有作品库选或逛外部目录批量加入）。
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {stream.works.map((sw) => {
                const progressText = formatStreamWorkBadge(
                  sw.episodeEnd,
                  sw.progressNote,
                );
                const isRemoving = removingWorkId === sw.workId;

                return (
                  <div
                    key={sw.workId}
                    className="ui-panel px-2.5 py-2 flex items-center gap-2.5 max-w-full"
                  >
                    <WorkPosterThumb
                      coverUrl={sw.work.coverUrl}
                      posterUrl={sw.work.posterUrl}
                      title={sw.work.title}
                      categoryLabel={getWorkCategoryLabel(sw.work.category)}
                      size="sm"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold text-ink truncate max-w-[160px] sm:max-w-[200px]">
                          {sw.work.title}
                        </span>
                        <span className="ui-badge shrink-0">
                          {getWorkCategoryLabel(sw.work.category)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-mono text-accent truncate max-w-[160px]">
                          {progressText ?? "未填进度"}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditStreamWork(sw)}
                          className="text-ink-secondary hover:text-accent underline cursor-pointer"
                        >
                          进度
                        </button>
                        <button
                          type="button"
                          disabled={isRemoving}
                          onClick={() => void handleRemoveStreamWork(sw)}
                          className="text-status-danger hover:underline cursor-pointer"
                        >
                          {isRemoving ? "..." : "移除"}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="h-px bg-line" />

        {/* 2B. 扁平标签条（即时切换 + 回车速建并绑定） */}
        <div className="space-y-2.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-ink">场次标签</h3>
              <span className="ui-badge font-mono">
                已绑 {stream.tags.length} 个
              </span>
            </div>

            <form
              onSubmit={handleQuickCreateAndBindTag}
              className="flex items-center gap-1.5 w-full sm:w-auto sm:min-w-[280px]"
            >
              <label htmlFor="quick-stream-tag" className="sr-only">
                输入新标签名回车直接创建并绑定
              </label>
              <input
                id="quick-stream-tag"
                type="text"
                value={quickTagName}
                onChange={(e) => setQuickTagName(e.target.value)}
                placeholder="输入新标签名回车直接创建并绑定..."
                className="ui-input py-1.5 text-xs flex-1"
              />
              <button
                type="submit"
                disabled={creatingQuickTag || !quickTagName.trim()}
                className="ui-btn-secondary ui-btn-sm shrink-0"
              >
                {creatingQuickTag ? "创建中..." : "+ 速建"}
              </button>
            </form>
          </div>

          {tagError && (
            <div role="alert" className="ui-alert-danger text-xs">
              {tagError}
            </div>
          )}

          {allTags.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {allTags.map((tag) => {
                const active = boundTagIds.has(tag.id);
                const busy = savingTagId === tag.id;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    disabled={busy}
                    data-active={active}
                    onClick={() => void handleToggleTag(tag.id)}
                    className="ui-chip-toggle"
                  >
                    <span>{active ? "✓" : "+"}</span>
                    <span>{tag.name}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-ink-muted">
              暂无已有标签，直接在右侧输入框输入标签名回车即可创建并绑定。
            </p>
          )}
        </div>
      </section>

      {/* 区域 3：强绑定「多录播源 + 时间轴」一体化工作区 */}
      <section className="ui-card p-5 sm:p-6 space-y-5">
        <StreamSourcesSection
          streamId={stream.id}
          sources={stream.sources}
          uploaders={allUploaders}
          activeSourceId={activeSource?.id ?? null}
          segmentCountsBySource={segmentCountsBySource}
          addModalSignal={addSourceModalSignal}
          onSelectSource={(sourceId) => setActiveSourceId(sourceId)}
          onSourcesChange={refreshStream}
          onUploadersChange={refreshUploaders}
        />

        <StreamSegmentsSection
          streamId={stream.id}
          activeSource={activeSource}
          segments={stream.segments}
          streamWorks={stream.works}
          allWorks={allWorks}
          onSegmentsChange={() => refreshStream(activeSource?.id)}
          onRequestAddSource={() => setAddSourceModalSignal((n) => n + 1)}
        />
      </section>

      {/* ==================== 弹窗 1：编辑基础信息 ==================== */}
      <AdminModal
        open={metaModalOpen}
        onClose={closeMetaModal}
        title="编辑场次基础信息"
        subtitle="直播日期按北京时间开播当日记录，跨零点直播不拆分日期。"
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={closeMetaModal}
              disabled={savingMeta}
              className="ui-btn-ghost"
            >
              取消
            </button>
            <button
              type="submit"
              form="edit-stream-meta-form"
              disabled={savingMeta}
              className="ui-btn-primary"
            >
              {savingMeta ? "保存中..." : "保存基础信息"}
            </button>
          </>
        }
      >
        <form
          id="edit-stream-meta-form"
          onSubmit={handleSaveMeta}
          className="space-y-4"
        >
          {metaError && (
            <div role="alert" className="ui-alert-danger">
              {metaError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-5">
              <label htmlFor="edit-stream-date" className="ui-label">
                直播日期（YYYY-MM-DD）*
              </label>
              <input
                id="edit-stream-date"
                type="date"
                required
                value={streamDate}
                onChange={(e) => setStreamDate(e.target.value)}
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="edit-stream-time" className="ui-label">
                开播时间（HH:mm）
              </label>
              <input
                id="edit-stream-time"
                type="text"
                inputMode="numeric"
                placeholder="20:00"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-12">
              <label htmlFor="edit-stream-title" className="ui-label">
                场次标题 *
              </label>
              <input
                id="edit-stream-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="ui-input"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="ui-label mb-0">
                直播分类（可多选，已选 {selectedCategories.length} 项）
              </span>
              {selectedCategories.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCategories([])}
                  className="text-xs text-ink-muted hover:text-ink underline cursor-pointer"
                >
                  清空分类
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {STREAM_CATEGORIES.map((cat) => {
                const active = selectedCategories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    data-active={active}
                    onClick={() => toggleCategory(cat)}
                    className="ui-chip-toggle"
                  >
                    <span>{active ? "✓" : "+"}</span>
                    <span>{getStreamCategoryLabel(cat)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      </AdminModal>

      {/* ==================== 弹窗 2：+ 关联作品（双页签） ==================== */}
      <AdminModal
        open={linkWorkModalOpen}
        onClose={closeLinkWorkModal}
        title="关联本场作品"
        subtitle="从已有作品库快速关联，或逛 Bangumi / Steam / TMDB 目录批量勾选入库并关联本场。"
        size="lg"
        footer={
          linkWorkTab === "library" ? (
            <>
              <button
                type="button"
                onClick={closeLinkWorkModal}
                disabled={linkingWork}
                className="ui-btn-ghost"
              >
                取消
              </button>
              <button
                type="submit"
                form="link-library-work-form"
                disabled={linkingWork || !selectedLibWorkId}
                className="ui-btn-primary"
              >
                {linkingWork ? "关联中..." : "确认关联作品"}
              </button>
            </>
          ) : undefined
        }
      >
        <div className="space-y-4">
          {/* 无缝切换双页签 */}
          <div
            role="tablist"
            aria-label="关联作品方式"
            className="inline-flex flex-wrap items-center gap-1 rounded-control border border-line bg-surface-muted p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={linkWorkTab === "library"}
              onClick={() => setLinkWorkTab("library")}
              className={[
                "px-3 py-1.5 text-xs rounded-control cursor-pointer transition-colors ui-focus-ring",
                linkWorkTab === "library"
                  ? "bg-surface text-ink font-medium shadow-card"
                  : "text-ink-secondary hover:text-ink",
              ].join(" ")}
            >
              从已有作品库选择（{allWorks.length}）
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={linkWorkTab === "external"}
              onClick={() => setLinkWorkTab("external")}
              className={[
                "px-3 py-1.5 text-xs rounded-control cursor-pointer transition-colors ui-focus-ring",
                linkWorkTab === "external"
                  ? "bg-surface text-ink font-medium shadow-card"
                  : "text-ink-secondary hover:text-ink",
              ].join(" ")}
            >
              搜外部作品库批量勾选
            </button>
          </div>

          {/* 页签 1：从已有作品库选择 */}
          {linkWorkTab === "library" && (
            <form
              id="link-library-work-form"
              onSubmit={handleLinkFromLibrary}
              className="space-y-3"
            >
              <div className="ui-panel p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label htmlFor="link-ep-end" className="ui-label">
                    本场看到第几集（选填，正整数）
                  </label>
                  <input
                    id="link-ep-end"
                    type="number"
                    min={1}
                    step={1}
                    placeholder="例如：12"
                    value={linkEpisodeEnd}
                    onChange={(e) => setLinkEpisodeEnd(e.target.value)}
                    className="ui-input font-mono"
                  />
                </div>
                <div className="sm:col-span-8">
                  <label htmlFor="link-progress-note" className="ui-label">
                    本场进度说明（选填短文）
                  </label>
                  <input
                    id="link-progress-note"
                    type="text"
                    placeholder="例如：EP11-12 / 二周目主线通关 / 第三章开头"
                    value={linkProgressNote}
                    onChange={(e) => setLinkProgressNote(e.target.value)}
                    className="ui-input"
                  />
                </div>
              </div>

              {linkWorkModalError && (
                <div role="alert" className="ui-alert-danger">
                  {linkWorkModalError}
                </div>
              )}

              <div>
                <label htmlFor="lib-work-search" className="sr-only">
                  搜索已有作品库
                </label>
                <input
                  id="lib-work-search"
                  type="search"
                  value={libSearch}
                  onChange={(e) => setLibSearch(e.target.value)}
                  placeholder="按作品名称或别称筛选已有作品库..."
                  className="ui-input"
                />
              </div>

              {filteredLibraryWorks.length === 0 ? (
                <div className="ui-panel p-6 text-center space-y-2">
                  <p className="text-sm text-ink">未找到匹配的已有作品</p>
                  <button
                    type="button"
                    onClick={() => {
                      setExtInitialQuery(libSearch);
                      setLinkWorkTab("external");
                    }}
                    className="ui-btn-secondary ui-btn-sm"
                  >
                    去外部作品库搜索「{libSearch || "新作品"}」→
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                  {filteredLibraryWorks.map((work) => {
                    const selected = selectedLibWorkId === work.id;
                    const alreadyLinked = linkedWorkIds.has(work.id);
                    return (
                      <button
                        key={work.id}
                        type="button"
                        data-selected={selected}
                        onClick={() => setSelectedLibWorkId(work.id)}
                        className="ui-source-selectable p-2.5 flex items-start gap-3 text-left cursor-pointer ui-focus-ring"
                      >
                        <WorkPosterThumb
                          coverUrl={work.coverUrl}
                          posterUrl={work.posterUrl}
                          title={work.title}
                          categoryLabel={getWorkCategoryLabel(work.category)}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="ui-badge">
                              {getWorkCategoryLabel(work.category)}
                            </span>
                            <span
                              className={
                                WORK_PROGRESS_BADGE[work.progressStatus]
                              }
                            >
                              {siteConfig.workStatuses[work.progressStatus].label}
                            </span>
                            {alreadyLinked && (
                              <span className="ui-badge ui-badge-warn">
                                本场已关联（将更新进度）
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-ink line-clamp-1">
                            {work.title}
                          </p>
                          <p className="text-[11px] text-ink-muted font-mono">
                            {work.latestEpisode !== null
                              ? `当前第 ${work.latestEpisode} 集`
                              : "尚无集数记录"}
                            {work.totalEpisodes !== null
                              ? ` / 共 ${work.totalEpisodes} 集`
                              : ""}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </form>
          )}

          {/* 页签 2：逛外部作品库批量勾选入库并关联本场 */}
          {linkWorkTab === "external" && (
            <WorkLookupPicker
              mode="stream"
              initialQuery={extInitialQuery}
              linkedWorkIds={linkedWorkIds}
              submitting={batchLinkingExternal}
              submitError={extBatchError}
              onConfirmSelection={handleBatchLinkFromPicker}
              onManualCreate={handleManualCreateAndLink}
              onCancel={closeLinkWorkModal}
            />
          )}
        </div>
      </AdminModal>

      {/* ==================== 弹窗 3：修改本场作品进度 ==================== */}
      <AdminModal
        open={Boolean(editingStreamWork)}
        onClose={closeEditStreamWork}
        title={
          editingStreamWork
            ? `更新本场进度 · 《${editingStreamWork.work.title}》`
            : "更新本场进度"
        }
        subtitle="修改后将自动重新聚合该作品在档案库中的最新进度与进度条。"
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={closeEditStreamWork}
              disabled={savingSw}
              className="ui-btn-ghost"
            >
              取消
            </button>
            <button
              type="submit"
              form="edit-stream-work-form"
              disabled={savingSw}
              className="ui-btn-primary"
            >
              {savingSw ? "保存中..." : "保存进度"}
            </button>
          </>
        }
      >
        <form
          id="edit-stream-work-form"
          onSubmit={handleSaveStreamWork}
          className="space-y-3.5"
        >
          {editSwError && (
            <div role="alert" className="ui-alert-danger">
              {editSwError}
            </div>
          )}

          <div>
            <label htmlFor="edit-sw-ep" className="ui-label">
              本场看到第几集（选填，正整数）
            </label>
            <input
              id="edit-sw-ep"
              type="number"
              min={1}
              step={1}
              placeholder="留空表示不按集数计数"
              value={editSwEpisode}
              onChange={(e) => setEditSwEpisode(e.target.value)}
              className="ui-input font-mono"
            />
          </div>

          <div>
            <label htmlFor="edit-sw-note" className="ui-label">
              本场进度说明（选填短文）
            </label>
            <input
              id="edit-sw-note"
              type="text"
              placeholder="例如：EP11-12 / 支线全清"
              value={editSwNote}
              onChange={(e) => setEditSwNote(e.target.value)}
              className="ui-input"
            />
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
