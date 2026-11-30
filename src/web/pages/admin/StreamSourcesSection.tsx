import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { siteConfig } from "@/config/site.config";
import {
  buildBilibiliSpaceUrl,
  buildBilibiliUrl,
  formatSeconds,
  normalizeBilibiliUid,
  normalizeBvid,
} from "@/shared/bilibili";
import type {
  BilibiliVideoLookupResult,
  SourceAvailability,
  SourceType,
  UploaderDto,
  VideoSourceDto,
  VideoSourcePage,
} from "@/shared/types";
import {
  createSource,
  createUploader,
  deleteSource,
  listUploaders,
  lookupBilibiliVideo,
  syncSource,
  updateSource,
} from "@/web/api/admin";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import {
  AVAILABILITY_META,
  SOURCE_AVAILABILITIES,
  SOURCE_TYPES,
  extractErrorMessage,
  sortUploadersList,
  sortVideoSources,
} from "@/web/pages/admin/adminUtils";

interface StreamSourcesSectionProps {
  streamId: string;
  sources: VideoSourceDto[];
  uploaders?: UploaderDto[];
  activeSourceId: string | null;
  segmentCountsBySource: Map<string, number>;
  addModalSignal?: number;
  onSelectSource: (sourceId: string) => void;
  onSourcesChange: (preferredSourceId?: string) => Promise<void>;
  onUploadersChange?: () => Promise<void>;
}

interface SourceFormState {
  bvid: string;
  title: string;
  uploaderId: string | null;
  uploaderName: string;
  uploaderUid: string;
  coverUrl: string;
  sourceType: SourceType;
  availability: SourceAvailability;
  pages: VideoSourcePage[];
}

type LookupFeedback =
  | {
      kind: "matched";
      bvid: string;
      pageCount: number;
      pubDate: string | null;
      uploaderName: string;
      uploaderUid: string;
      sourceTypeLabel: string;
    }
  | {
      kind: "unmatched";
      bvid: string;
      pageCount: number;
      pubDate: string | null;
      uploaderName: string;
      uploaderUid: string;
    }
  | {
      kind: "created-uploader";
      bvid: string;
      pageCount: number;
      pubDate: string | null;
      uploaderName: string;
    }
  | {
      kind: "error";
      message: string;
    };

const EMPTY_FORM: SourceFormState = {
  bvid: "",
  title: "",
  uploaderId: null,
  uploaderName: "",
  uploaderUid: "",
  coverUrl: "",
  sourceType: "archive_group",
  availability: "active",
  pages: [],
};

function toFormState(source: VideoSourceDto): SourceFormState {
  return {
    bvid: source.bvid,
    title: source.title,
    uploaderId: source.uploaderId ?? null,
    uploaderName: source.uploaderName,
    uploaderUid: source.uploaderUid ?? "",
    coverUrl: source.coverUrl ?? "",
    sourceType: source.sourceType,
    availability: source.availability,
    pages: source.pages,
  };
}

function formatPubDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: siteConfig.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function StreamSourcesSection({
  streamId,
  sources,
  uploaders: propUploaders,
  activeSourceId,
  segmentCountsBySource,
  addModalSignal = 0,
  onSelectSource,
  onSourcesChange,
  onUploadersChange,
}: StreamSourcesSectionProps) {
  const [localUploaders, setLocalUploaders] = useState<UploaderDto[]>(
    propUploaders ?? [],
  );
  const [loadingUploaders, setLoadingUploaders] = useState(
    propUploaders === undefined,
  );

  // 弹窗状态
  const [modalMode, setModalMode] = useState<"closed" | "create" | "edit">(
    "closed",
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SourceFormState>(EMPTY_FORM);
  const [showManualFields, setShowManualFields] = useState(false);
  const [hasFetchedMetadata, setHasFetchedMetadata] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // BV 自动拉取与一键建档状态
  const [lookingUp, setLookingUp] = useState(false);
  const [fetchedAvatarUrl, setFetchedAvatarUrl] = useState<string | null>(null);
  const [lookupFeedback, setLookupFeedback] = useState<LookupFeedback | null>(
    null,
  );
  const [quickCreatingUploader, setQuickCreatingUploader] = useState(false);
  const [quickCreateError, setQuickCreateError] = useState<string | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [sectionError, setSectionError] = useState<string | null>(null);
  const [sectionNotice, setSectionNotice] = useState<string | null>(null);

  useEffect(() => {
    if (propUploaders !== undefined) {
      setLocalUploaders(propUploaders);
      setLoadingUploaders(false);
      return;
    }
    let active = true;
    setLoadingUploaders(true);
    listUploaders()
      .then((items) => {
        if (active) setLocalUploaders(items);
      })
      .catch(() => {
        // 录播员库加载失败不阻断录播源手动管理
      })
      .finally(() => {
        if (active) setLoadingUploaders(false);
      });
    return () => {
      active = false;
    };
  }, [propUploaders]);

  const sortedSources = useMemo(() => sortVideoSources(sources), [sources]);
  const sortedUploaders = useMemo(
    () => sortUploadersList(localUploaders),
    [localUploaders],
  );
  const uploaderMap = useMemo(
    () => new Map(localUploaders.map((u) => [u.id, u])),
    [localUploaders],
  );

  const normalizedPreview = form.bvid.trim() ? normalizeBvid(form.bvid) : null;
  const selectedUploader = form.uploaderId
    ? uploaderMap.get(form.uploaderId) ?? null
    : null;

  const openCreate = () => {
    setModalMode("create");
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowManualFields(false);
    setHasFetchedMetadata(false);
    setFetchedAvatarUrl(null);
    setFormError(null);
    setLookupFeedback(null);
    setQuickCreateError(null);
  };

  useEffect(() => {
    if (addModalSignal > 0) {
      openCreate();
    }
  }, [addModalSignal]);

  const openEdit = (source: VideoSourceDto) => {
    setModalMode("edit");
    setEditingId(source.id);
    setForm(toFormState(source));
    setShowManualFields(true);
    setHasFetchedMetadata(false);
    setFetchedAvatarUrl(source.uploaderAvatarUrl);
    setFormError(null);
    setLookupFeedback(null);
    setQuickCreateError(null);
  };

  const closeModal = () => {
    if (saving) return;
    setModalMode("closed");
    setEditingId(null);
    setFormError(null);
    setLookupFeedback(null);
    setQuickCreateError(null);
  };

  const handleSelectUploader = (uploaderId: string) => {
    setQuickCreateError(null);
    if (!uploaderId) {
      setForm((prev) => ({ ...prev, uploaderId: null }));
      return;
    }
    const target = uploaderMap.get(uploaderId);
    if (!target) {
      setForm((prev) => ({ ...prev, uploaderId }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      uploaderId: target.id,
      uploaderName: target.name,
      uploaderUid: target.uid,
      sourceType: target.defaultSourceType,
    }));
  };

  const applyLookupResult = (result: BilibiliVideoLookupResult) => {
    setForm((prev) => ({
      ...prev,
      bvid: result.bvid,
      title: result.title,
      uploaderName: result.uploaderName,
      uploaderUid: result.uploaderUid,
      coverUrl: result.coverUrl ?? "",
      pages: result.pages,
      uploaderId: result.matchedUploader ? result.matchedUploader.id : null,
      sourceType: result.suggestedSourceType,
    }));
    setHasFetchedMetadata(true);
    setFetchedAvatarUrl(
      result.uploaderAvatarUrl ?? result.matchedUploader?.avatarUrl ?? null,
    );

    if (result.matchedUploader) {
      setLocalUploaders((prev) =>
        prev.some((u) => u.id === result.matchedUploader!.id)
          ? prev
          : [...prev, result.matchedUploader!],
      );
      setLookupFeedback({
        kind: "matched",
        bvid: result.bvid,
        pageCount: result.pages.length,
        pubDate: result.pubDate,
        uploaderName: result.matchedUploader.name,
        uploaderUid: result.matchedUploader.uid,
        sourceTypeLabel: siteConfig.sourceTypes[result.suggestedSourceType].label,
      });
    } else {
      setLookupFeedback({
        kind: "unmatched",
        bvid: result.bvid,
        pageCount: result.pages.length,
        pubDate: result.pubDate,
        uploaderName: result.uploaderName,
        uploaderUid: result.uploaderUid,
      });
    }
  };

  const handleLookupBilibili = async () => {
    const raw = form.bvid.trim();
    if (!raw) {
      setLookupFeedback({
        kind: "error",
        message: "请先粘贴 B 站 BV 号或稿件链接，再点击拉取稿件信息。",
      });
      return;
    }
    const normalized = normalizeBvid(raw);
    if (!normalized) {
      setLookupFeedback({
        kind: "error",
        message:
          "未识别到有效的 B 站 BV 号或稿件链接（如 BV1xx411c7mD）。",
      });
      return;
    }

    setLookingUp(true);
    setFormError(null);
    setQuickCreateError(null);
    try {
      const result = await lookupBilibiliVideo(normalized);
      applyLookupResult(result);
    } catch (err) {
      // 友好降级：自动展开手动填写兜底表单，且绝不清空已有内容
      setShowManualFields(true);
      setLookupFeedback({
        kind: "error",
        message: `${extractErrorMessage(err)}（已展开手动填写表单，你可直接补填并保存）`,
      });
    } finally {
      setLookingUp(false);
    }
  };

  const handleQuickCreateUploader = async () => {
    if (!lookupFeedback || lookupFeedback.kind !== "unmatched") return;

    const candidateUid = normalizeBilibiliUid(
      form.uploaderUid.trim() || lookupFeedback.uploaderUid.trim(),
    );
    if (!candidateUid) {
      setQuickCreateError("缺少有效的 B 站数字 UID，无法顺手建档。");
      return;
    }
    const nameToCreate =
      form.uploaderName.trim() || lookupFeedback.uploaderName.trim();

    setQuickCreatingUploader(true);
    setQuickCreateError(null);
    try {
      const created = await createUploader({
        uid: candidateUid,
        ...(nameToCreate ? { name: nameToCreate } : {}),
        defaultSourceType: form.sourceType,
      });
      setLocalUploaders((prev) =>
        sortUploadersList([...prev.filter((u) => u.id !== created.id), created]),
      );
      setForm((prev) => ({
        ...prev,
        uploaderId: created.id,
        uploaderName: created.name,
        uploaderUid: created.uid,
      }));
      setLookupFeedback({
        kind: "created-uploader",
        bvid: lookupFeedback.bvid,
        pageCount: lookupFeedback.pageCount,
        pubDate: lookupFeedback.pubDate,
        uploaderName: created.name,
      });
      if (onUploadersChange) {
        await onUploadersChange();
      } else {
        const latest = await listUploaders().catch(() => null);
        if (latest) setLocalUploaders(latest);
      }
    } catch (err) {
      setQuickCreateError(extractErrorMessage(err));
    } finally {
      setQuickCreatingUploader(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const normalized = normalizeBvid(form.bvid);
    if (!normalized) {
      setFormError("请输入有效的 B 站 BV 号或稿件链接（如 BV1xx411c7mD）");
      return;
    }
    const trimmedTitle = form.title.trim();
    const trimmedUploader = form.uploaderName.trim();
    if (!trimmedTitle || !trimmedUploader) {
      if (modalMode === "create" && !showManualFields) {
        setFormError(
          "请先点击「拉取稿件信息」自动补全标题与 UP 主，或展开「手动填写」自行录入。",
        );
      } else if (!trimmedTitle) {
        setFormError("请填写录播稿件标题");
      } else {
        setFormError("请填写 UP 主名称");
      }
      return;
    }

    const trimmedCover = form.coverUrl.trim();
    if (
      trimmedCover &&
      !/^https?:\/\//i.test(trimmedCover) &&
      !trimmedCover.startsWith("/")
    ) {
      setFormError("视频封面 URL 需为 http(s) 链接或站内相对路径");
      return;
    }

    setSaving(true);
    setFormError(null);
    setSectionNotice(null);
    try {
      const payload = {
        bvid: normalized,
        title: trimmedTitle,
        uploaderName: trimmedUploader,
        uploaderUid: form.uploaderUid.trim() || null,
        uploaderId: form.uploaderId || null,
        coverUrl: trimmedCover || null,
        sourceType: form.sourceType,
        availability: form.availability,
        pages: form.pages,
      };
      if (modalMode === "edit" && editingId) {
        await updateSource(editingId, payload);
        setSectionNotice(`已更新录播源 ${normalized}。`);
        closeModal();
        await onSourcesChange(editingId);
      } else {
        const created = await createSource(streamId, payload);
        setSectionNotice(`已新增录播源 ${normalized}，并自动切换为当前查看源。`);
        closeModal();
        await onSourcesChange(created.id);
      }
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (source: VideoSourceDto) => {
    setBusyId(source.id);
    setSectionError(null);
    setSectionNotice(null);
    try {
      await deleteSource(source.id);
      setConfirmDeleteId(null);
      if (editingId === source.id) {
        closeModal();
      }
      setSectionNotice(
        `已删除录播源 ${source.bvid}（其下属强绑定时间轴已一并移除）。`,
      );
      await onSourcesChange();
    } catch (err) {
      setSectionError(extractErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickAvailability = async (
    source: VideoSourceDto,
    next: SourceAvailability,
  ) => {
    setBusyId(source.id);
    setSectionError(null);
    setSectionNotice(null);
    try {
      await updateSource(source.id, { availability: next });
      setSectionNotice(
        `已将 ${source.bvid} 可用状态更新为「${AVAILABILITY_META[next].label}」。`,
      );
      await onSourcesChange(source.id);
    } catch (err) {
      setSectionError(extractErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncSource = async (source: VideoSourceDto) => {
    setSyncingId(source.id);
    setSectionError(null);
    setSectionNotice(null);
    try {
      const updated = await syncSource(source.id);
      setSectionNotice(
        `已刷新录播源「${updated.bvid}」的视频封面与元数据（共 ${updated.pages.length} P）。`,
      );
      await onSourcesChange(updated.id);
    } catch (err) {
      setSectionError(extractErrorMessage(err));
    } finally {
      setSyncingId(null);
    }
  };

  const unmatchedUidAvailable =
    lookupFeedback?.kind === "unmatched" &&
    Boolean(
      normalizeBilibiliUid(
        form.uploaderUid.trim() || lookupFeedback.uploaderUid.trim(),
      ),
    );

  const canDirectSaveCreate =
    modalMode === "create" &&
    Boolean(normalizedPreview) &&
    Boolean(form.title.trim()) &&
    Boolean(form.uploaderName.trim());

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3
              id="stream-sources-heading"
              className="text-base font-semibold ui-display-heading"
            >
              多录播源选择区
            </h3>
            <span className="ui-badge font-mono">{sources.length} 个源</span>
          </div>
          <p className="text-xs text-ink-muted mt-0.5">
            点击任一录播源卡片即可切换下方时间轴视图；前台按「可用 &gt; 已报障 &gt; 已失效」与「官方录播 &gt; 民间录播 &gt; 补档 &gt; 切片」客观平等排序。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link to="/admin/uploaders" className="ui-btn-ghost ui-btn-sm">
            维护录播员库 ↗
          </Link>
          <button
            type="button"
            onClick={openCreate}
            className="ui-btn-primary ui-btn-sm"
          >
            + 添加录播源
          </button>
        </div>
      </div>

      {sectionNotice && (
        <div
          role="status"
          className="ui-alert-ok flex items-center justify-between gap-2"
        >
          <span>{sectionNotice}</span>
          <button
            type="button"
            onClick={() => setSectionNotice(null)}
            className="text-xs underline cursor-pointer shrink-0"
          >
            关闭
          </button>
        </div>
      )}

      {sectionError && (
        <div role="alert" className="ui-alert-danger">
          {sectionError}
        </div>
      )}

      {/* 录播源选择条 / 卡片 */}
      {sortedSources.length === 0 ? (
        <div className="ui-panel p-6 text-center space-y-2.5">
          <p className="text-sm font-medium text-ink">本场尚未添加录播源</p>
          <p className="text-xs text-ink-muted max-w-lg mx-auto">
            时间轴节点强绑定至具体录播源。点击「+ 添加录播源」，贴入 BV 号即可自动拉取稿件与分 P 信息。
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={openCreate}
              className="ui-btn-primary ui-btn-sm"
            >
              + 添加首条录播源
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {sortedSources.map((source) => {
            const availMeta = AVAILABILITY_META[source.availability];
            const isSelected = source.id === activeSourceId;
            const isSyncing = syncingId === source.id;
            const isBusy = busyId === source.id || isSyncing;
            const isConfirming = confirmDeleteId === source.id;
            const segCount = segmentCountsBySource.get(source.id) ?? 0;
            const linkedUploader = source.uploaderId
              ? uploaderMap.get(source.uploaderId) ?? null
              : null;
            const spaceUid = source.uploaderUid || linkedUploader?.uid || null;

            let bilibiliHref: string | null = null;
            try {
              bilibiliHref = buildBilibiliUrl(source.bvid);
            } catch {
              bilibiliHref = null;
            }

            return (
              <div
                key={source.id}
                role="button"
                tabIndex={0}
                data-selected={isSelected}
                onClick={() => onSelectSource(source.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectSource(source.id);
                  }
                }}
                className={[
                  "ui-source-selectable px-3.5 py-2.5 pl-4 flex flex-col gap-2.5 sm:flex-row sm:items-center text-left cursor-pointer ui-focus-ring",
                  source.availability === "broken" ? "opacity-80" : "",
                ].join(" ")}
              >
                {/* 左侧：紧凑 16:9 视频封面缩略图 */}
                <WorkPosterThumb
                  coverUrl={source.coverUrl}
                  title={source.title}
                  categoryLabel={siteConfig.sourceTypes[source.sourceType].label}
                  size="sm"
                  className="sm:w-28"
                />

                {/* 右侧：两行紧凑信息与操作区 */}
                <div className="min-w-0 flex-1 space-y-1.5">
                  {/* 第 1 行：来源类型 + 可用态 + BV 号 + 分 P + 节点数 + 操作按钮 */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {isSelected && (
                        <span className="ui-badge ui-badge-ok">当前时间轴</span>
                      )}
                      <span className="ui-badge ui-badge-accent">
                        {siteConfig.sourceTypes[source.sourceType].label}
                      </span>
                      <span className={availMeta.badgeClass}>
                        {availMeta.label}
                      </span>
                      <span className="ui-timestamp">{source.bvid}</span>
                      {source.pages.length > 0 && (
                        <span className="ui-badge font-mono">
                          共 {source.pages.length} P
                        </span>
                      )}
                      <span className="ui-badge font-mono">
                        {segCount} 条节点
                      </span>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {bilibiliHref && (
                        <a
                          href={bilibiliHref}
                          target="_blank"
                          rel="noreferrer"
                          className="ui-btn-secondary ui-btn-sm"
                        >
                          打开 B 站 ↗
                        </a>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSyncSource(source)}
                        className="ui-btn-secondary ui-btn-sm"
                      >
                        {isSyncing ? "刷新中..." : "刷新"}
                      </button>

                      {source.availability !== "active" ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleQuickAvailability(source, "active")
                          }
                          className="ui-btn-ghost ui-btn-sm"
                        >
                          标为可用
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleQuickAvailability(source, "broken")
                          }
                          className="ui-btn-ghost ui-btn-sm"
                        >
                          标为失效
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEdit(source)}
                        className="ui-btn-secondary ui-btn-sm"
                      >
                        编辑
                      </button>

                      {isConfirming ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(source)}
                            className="ui-btn-danger ui-btn-sm"
                          >
                            {busyId === source.id ? "..." : "确认"}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="ui-btn-ghost ui-btn-sm"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(source.id)}
                          className="ui-btn-ghost ui-btn-sm text-status-danger"
                        >
                          删除
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 第 2 行：稿件标题 + UP 主头像与空间链接 */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs min-w-0">
                    <span
                      className={[
                        "text-sm font-medium text-ink truncate max-w-full sm:max-w-[58%]",
                        source.availability === "broken"
                          ? "line-through text-ink-muted"
                          : "",
                      ].join(" ")}
                      title={source.title}
                    >
                      {source.title}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-ink-muted shrink-0">
                      <UploaderAvatar
                        url={
                          source.uploaderAvatarUrl ??
                          linkedUploader?.avatarUrl ??
                          null
                        }
                        name={source.uploaderName}
                        size="xs"
                      />
                      <span className="text-ink-secondary">
                        {source.uploaderName}
                      </span>
                    </span>
                    {linkedUploader && (
                      <span className="text-[11px] text-accent shrink-0">
                        {linkedUploader.name === source.uploaderName
                          ? "· 已归档录播员"
                          : `· 录播员库：${linkedUploader.name}`}
                      </span>
                    )}
                    {spaceUid && (
                      <a
                        href={buildBilibiliSpaceUrl(spaceUid)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="font-mono text-ink-secondary hover:text-accent hover:underline shrink-0"
                      >
                        UID {spaceUid} ↗
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 添加 / 编辑录播源弹窗 */}
      <AdminModal
        open={modalMode !== "closed"}
        onClose={closeModal}
        title={modalMode === "edit" ? "编辑录播源" : "添加录播源"}
        subtitle={
          modalMode === "edit"
            ? "修改当前录播源信息，或点击重新拉取刷新最新分 P 与标题。"
            : "只需粘贴 BV 号或 B 站链接点击拉取，即可自动识别标题、UP 主、分 P 与录播员。"
        }
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={closeModal}
              disabled={saving}
              className="ui-btn-ghost"
            >
              取消
            </button>
            <button
              type="submit"
              form="source-modal-form"
              disabled={
                saving || (modalMode === "create" && !canDirectSaveCreate)
              }
              className="ui-btn-primary"
            >
              {saving
                ? "保存中..."
                : modalMode === "edit"
                  ? "保存修改"
                  : "确认添加录播源"}
            </button>
          </>
        }
      >
        <form
          id="source-modal-form"
          onSubmit={handleSubmit}
          className="space-y-4"
        >
          {formError && (
            <div role="alert" className="ui-alert-danger">
              {formError}
            </div>
          )}

          {/* 主入口：BV 号输入框 + 拉取按钮 */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="modal-src-bvid" className="ui-label mb-0">
                BV 号或 B 站稿件链接 *
              </label>
              {form.bvid.trim() && (
                <span
                  className={
                    normalizedPreview
                      ? "ui-badge ui-badge-ok font-mono"
                      : "ui-badge ui-badge-danger"
                  }
                >
                  {normalizedPreview
                    ? `已识别：${normalizedPreview}`
                    : "未识别到有效 BV 号"}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                id="modal-src-bvid"
                type="text"
                required
                autoFocus={modalMode === "create"}
                placeholder="贴入 BV1xx411c7mD 或 https://www.bilibili.com/video/BV..."
                value={form.bvid}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, bvid: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    modalMode === "create" &&
                    !canDirectSaveCreate
                  ) {
                    e.preventDefault();
                    void handleLookupBilibili();
                  }
                }}
                className="ui-input font-mono flex-1"
              />
              <button
                type="button"
                disabled={lookingUp || !form.bvid.trim()}
                onClick={() => void handleLookupBilibili()}
                className="ui-btn-secondary shrink-0"
              >
                {lookingUp
                  ? "拉取中..."
                  : modalMode === "edit"
                    ? "重新拉取信息"
                    : "拉取稿件信息"}
              </button>
            </div>

            {modalMode === "create" && !showManualFields && (
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setShowManualFields(true)}
                  className="text-xs text-ink-muted hover:text-ink underline cursor-pointer"
                >
                  或展开手动填写标题 / UP 主
                </button>
              </div>
            )}
          </div>

          {/* 拉取失败降级提示 */}
          {lookupFeedback && lookupFeedback.kind === "error" && (
            <div role="alert" className="ui-alert-warn">
              自动拉取失败：{lookupFeedback.message}
            </div>
          )}

          {/* 拉取成功：清爽只读稿件信息卡 + 录播员匹配反馈 */}
          {lookupFeedback && lookupFeedback.kind !== "error" && (
            <div className="space-y-2.5">
              {modalMode === "create" && hasFetchedMetadata && !showManualFields && (
                <div className="ui-panel p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="ui-timestamp">{form.bvid}</span>
                      <span className="ui-badge font-mono">
                        共 {form.pages.length} P
                      </span>
                      {formatPubDate(lookupFeedback.pubDate) && (
                        <span className="text-[11px] font-mono text-ink-muted">
                          投稿：{formatPubDate(lookupFeedback.pubDate)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowManualFields(true)}
                      className="text-xs text-accent hover:underline cursor-pointer"
                    >
                      微调字段
                    </button>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                    {form.coverUrl.trim() && (
                      <WorkPosterThumb
                        coverUrl={form.coverUrl}
                        title={form.title}
                        categoryLabel={
                          siteConfig.sourceTypes[form.sourceType].label
                        }
                        size="md"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className="text-sm font-semibold text-ink leading-snug break-words">
                        {form.title}
                      </p>

                      <div className="flex flex-wrap items-center gap-2.5 text-xs text-ink-secondary">
                        <UploaderAvatar
                          url={fetchedAvatarUrl}
                          name={form.uploaderName}
                          size="sm"
                        />
                        <div className="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span className="font-medium text-ink">
                            {form.uploaderName}
                          </span>
                          {form.uploaderUid && (
                            <span className="font-mono text-ink-muted">
                              UID {form.uploaderUid}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {form.pages.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {form.pages.slice(0, 6).map((p) => (
                        <span
                          key={p.page}
                          className="text-[11px] font-mono px-2 py-0.5 rounded-control border border-line bg-surface text-ink-secondary"
                          title={p.part}
                        >
                          P{p.page}
                          {p.part
                            ? ` ${p.part.slice(0, 14)}${p.part.length > 14 ? "…" : ""}`
                            : ""}
                          {p.durationSec > 0
                            ? ` (${formatSeconds(p.durationSec)})`
                            : ""}
                        </span>
                      ))}
                      {form.pages.length > 6 && (
                        <span className="text-[11px] text-ink-muted px-1">
                          等共 {form.pages.length} P
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {lookupFeedback.kind === "matched" && (
                <div role="status" className="ui-alert-ok">
                  已自动匹配录播员：{lookupFeedback.uploaderName}（UID{" "}
                  {lookupFeedback.uploaderUid}），并套用来源类型「
                  {lookupFeedback.sourceTypeLabel}」。
                </div>
              )}

              {lookupFeedback.kind === "unmatched" && (
                <div
                  role="status"
                  className="ui-alert-warn flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                >
                  <span>
                    未在录播员库中命中 {lookupFeedback.uploaderName}
                    ，已暂归为「补档」。
                  </span>
                  {unmatchedUidAvailable && (
                    <button
                      type="button"
                      disabled={quickCreatingUploader}
                      onClick={() => void handleQuickCreateUploader()}
                      className="ui-btn-secondary ui-btn-sm self-start sm:self-auto shrink-0"
                    >
                      {quickCreatingUploader
                        ? "建档中..."
                        : "顺手建档为录播员"}
                    </button>
                  )}
                </div>
              )}

              {lookupFeedback.kind === "created-uploader" && (
                <div role="status" className="ui-alert-ok">
                  已顺手建档录播员「{lookupFeedback.uploaderName}
                  」，并自动关联至当前录播源。
                </div>
              )}

              {quickCreateError && (
                <div role="alert" className="ui-alert-danger">
                  顺手建档失败：{quickCreateError}
                </div>
              )}
            </div>
          )}

          {/* 来源类型与录播员快捷选择（拉取成功后或手动/编辑态展示） */}
          {(hasFetchedMetadata || showManualFields || modalMode === "edit") && (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
              <div className="sm:col-span-7">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="modal-src-uploader-select"
                    className="ui-label mb-0"
                  >
                    关联录播员库（选填）
                  </label>
                  {selectedUploader?.uid && (
                    <a
                      href={buildBilibiliSpaceUrl(selectedUploader.uid)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-accent hover:underline"
                    >
                      打开 TA 的空间 ↗
                    </a>
                  )}
                </div>
                <select
                  id="modal-src-uploader-select"
                  value={form.uploaderId ?? ""}
                  onChange={(e) => handleSelectUploader(e.target.value)}
                  disabled={loadingUploaders}
                  className="ui-select"
                >
                  <option value="">不关联（手动填写 / 临时补档）</option>
                  {sortedUploaders.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} · {siteConfig.sourceTypes[u.defaultSourceType].label}
                      {u.status === "retired" ? "（停更）" : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-5">
                <label htmlFor="modal-src-type" className="ui-label">
                  来源类型
                </label>
                <select
                  id="modal-src-type"
                  value={form.sourceType}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      sourceType: e.target.value as SourceType,
                    }))
                  }
                  className="ui-select"
                >
                  {SOURCE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {siteConfig.sourceTypes[type].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* 兜底手填 / 编辑态完整字段 */}
          {(showManualFields || modalMode === "edit") && (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 pt-2 border-t border-line">
              <div className="sm:col-span-12">
                <label htmlFor="modal-src-title" className="ui-label">
                  录播稿件标题 *
                </label>
                <input
                  id="modal-src-title"
                  type="text"
                  required
                  placeholder="例如：【明前奶绿】2025-03-14 直播全程录播"
                  value={form.title}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, title: e.target.value }))
                  }
                  className="ui-input"
                />
              </div>

              <div className="sm:col-span-5">
                <label htmlFor="modal-src-uploader" className="ui-label">
                  UP 主名称 *
                </label>
                <input
                  id="modal-src-uploader"
                  type="text"
                  required
                  placeholder="例如：奶绿民间录播"
                  value={form.uploaderName}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      uploaderName: e.target.value,
                    }))
                  }
                  className="ui-input"
                />
              </div>

              <div className="sm:col-span-4">
                <label htmlFor="modal-src-uid" className="ui-label">
                  UP 主 UID（选填）
                </label>
                <input
                  id="modal-src-uid"
                  type="text"
                  inputMode="numeric"
                  placeholder="数字 UID"
                  value={form.uploaderUid}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      uploaderUid: e.target.value,
                    }))
                  }
                  className="ui-input font-mono"
                />
              </div>

              <div className="sm:col-span-3">
                <label htmlFor="modal-src-avail" className="ui-label">
                  可用状态
                </label>
                <select
                  id="modal-src-avail"
                  value={form.availability}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      availability: e.target.value as SourceAvailability,
                    }))
                  }
                  className="ui-select"
                >
                  {SOURCE_AVAILABILITIES.map((avail) => (
                    <option key={avail} value={avail}>
                      {AVAILABILITY_META[avail].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-12">
                <div className="ui-panel p-3 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <WorkPosterThumb
                    coverUrl={form.coverUrl}
                    title={form.title}
                    categoryLabel="视频封面"
                    size="sm"
                    className="sm:w-28"
                  />
                  <div className="flex-1 min-w-0">
                    <label htmlFor="modal-src-cover" className="ui-label">
                      视频封面 URL（选填，16:9，拉取 BV 时自动填充）
                    </label>
                    <input
                      id="modal-src-cover"
                      type="url"
                      placeholder="https://..."
                      value={form.coverUrl}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          coverUrl: e.target.value,
                        }))
                      }
                      className="ui-input font-mono text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </form>
      </AdminModal>
    </div>
  );
}
