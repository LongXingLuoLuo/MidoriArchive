import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { siteConfig } from "@/config/site.config";
import { normalizeBvid } from "@/shared/bilibili";
import type {
  BilibiliVideoLookupResult,
  StreamCategory,
  StreamStatus,
  TagDto,
} from "@/shared/types";
import {
  createSource,
  createStream,
  deleteStream,
  listStreams,
  listTags,
  lookupBilibiliVideo,
  updateStreamStatus,
  type AdminStreamListItem,
} from "@/web/api/admin";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import {
  STREAM_CATEGORIES,
  STREAM_STATUS_META,
  extractErrorMessage,
  formatStreamWorkBadge,
  getBeijingDateFromIso,
  getStreamCategoryLabel,
  getTodayBeijingDate,
} from "@/web/pages/admin/adminUtils";

const STATUS_TABS: readonly { value: StreamStatus | ""; label: string }[] = [
  { value: "draft", label: "草稿" },
  { value: "", label: "全部场次" },
  { value: "published", label: "已发布" },
  { value: "archived", label: "已归档" },
];

export function StreamsManager() {
  const navigate = useNavigate();

  const [statusFilter, setStatusFilter] = useState<StreamStatus | "">("draft");
  const [categoryFilter, setCategoryFilter] = useState<StreamCategory | "">("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");

  const [streams, setStreams] = useState<AdminStreamListItem[]>([]);
  const [tags, setTags] = useState<TagDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 新建场次弹窗状态
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [quickBvid, setQuickBvid] = useState("");
  const [lookingUpBvid, setLookingUpBvid] = useState(false);
  const [quickBvidError, setQuickBvidError] = useState<string | null>(null);
  const [stagedSource, setStagedSource] =
    useState<BilibiliVideoLookupResult | null>(null);

  const [streamDate, setStreamDate] = useState(() => getTodayBeijingDate());
  const [startTime, setStartTime] = useState("");
  const [title, setTitle] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<
    StreamCategory[]
  >([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // 行内快捷操作状态
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadStreams = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listStreams({
        status: statusFilter,
        category: categoryFilter,
        q: appliedQuery,
      });
      setStreams(items);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter, appliedQuery]);

  useEffect(() => {
    void loadStreams();
  }, [loadStreams]);

  useEffect(() => {
    let active = true;
    listTags()
      .then((items) => {
        if (active) setTags(items);
      })
      .catch(() => {
        // 标签加载失败不阻塞场次列表展示
      });
    return () => {
      active = false;
    };
  }, []);

  const openCreateModal = () => {
    setQuickBvid("");
    setQuickBvidError(null);
    setStagedSource(null);
    setStreamDate(getTodayBeijingDate());
    setStartTime("");
    setTitle("");
    setSelectedCategories([]);
    setSelectedTagIds([]);
    setCreateError(null);
    setCreateModalOpen(true);
  };

  const closeCreateModal = () => {
    if (creating) return;
    setCreateModalOpen(false);
    setCreateError(null);
    setQuickBvidError(null);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput.trim());
  };

  const handleResetFilters = () => {
    setStatusFilter("");
    setCategoryFilter("");
    setSearchInput("");
    setAppliedQuery("");
  };

  const toggleCreateCategory = (category: StreamCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(category)
        ? prev.filter((item) => item !== category)
        : [...prev, category],
    );
  };

  const toggleCreateTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId],
    );
  };

  const handleQuickLookupBvid = async () => {
    const raw = quickBvid.trim();
    if (!raw) {
      setQuickBvidError("请先粘贴主录播 BV 号或 B 站链接");
      return;
    }
    const normalized = normalizeBvid(raw);
    if (!normalized) {
      setQuickBvidError("未识别到有效的 BV 号或 B 站视频链接（如 BV1xx411c7mD）");
      return;
    }

    setLookingUpBvid(true);
    setQuickBvidError(null);
    try {
      const result = await lookupBilibiliVideo(normalized);
      setQuickBvid(result.bvid);
      setStagedSource(result);
      setTitle(result.title);
      const beijingDate = getBeijingDateFromIso(result.pubDate);
      if (beijingDate) {
        setStreamDate(beijingDate);
      }
    } catch (err) {
      setQuickBvidError(
        `${extractErrorMessage(err)}（你仍可直接手动填写下方基础信息创建场次）`,
      );
    } finally {
      setLookingUpBvid(false);
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedDate = streamDate.trim();
    if (!trimmedDate) {
      setCreateError("请填写直播日期（北京时间 YYYY-MM-DD）");
      return;
    }
    if (!trimmedTitle) {
      setCreateError("请填写场次标题");
      return;
    }
    const trimmedStartTime = startTime.trim();
    if (trimmedStartTime && !/^\d{2}:\d{2}$/.test(trimmedStartTime)) {
      setCreateError("开播时间格式需为 HH:mm（例如 20:00）");
      return;
    }

    setCreating(true);
    setCreateError(null);
    try {
      const created = await createStream({
        streamDate: trimmedDate,
        startTime: trimmedStartTime || undefined,
        title: trimmedTitle,
        categories: selectedCategories,
        status: "draft",
        tagIds: selectedTagIds.length > 0 ? selectedTagIds : undefined,
      });

      if (stagedSource) {
        try {
          await createSource(created.id, {
            bvid: stagedSource.bvid,
            title: stagedSource.title,
            uploaderName: stagedSource.uploaderName,
            uploaderUid: stagedSource.uploaderUid || null,
            uploaderId: stagedSource.matchedUploader?.id ?? null,
            coverUrl: stagedSource.coverUrl,
            sourceType: stagedSource.suggestedSourceType,
            pages: stagedSource.pages,
          });
        } catch {
          // 即使首条录播源附加失败，场次已创建，继续进入编辑器补充即可
        }
      }

      navigate(`/admin/streams/${created.id}`);
    } catch (err) {
      setCreateError(extractErrorMessage(err));
      setCreating(false);
    }
  };

  const handleQuickStatus = async (
    stream: AdminStreamListItem,
    nextStatus: StreamStatus,
  ) => {
    setBusyId(stream.id);
    setNotice(null);
    setError(null);
    try {
      await updateStreamStatus(stream.id, nextStatus);
      setNotice(
        `已将「${stream.title}」状态更新为「${STREAM_STATUS_META[nextStatus].label}」。`,
      );
      await loadStreams();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteStream = async (stream: AdminStreamListItem) => {
    setBusyId(stream.id);
    setNotice(null);
    setError(null);
    try {
      await deleteStream(stream.id);
      setConfirmDeleteId(null);
      setNotice(`已删除场次「${stream.title}」及其下属录播源与时间轴节点。`);
      setStreams((prev) => prev.filter((item) => item.id !== stream.id));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* 顶部工具栏：筛选 + 搜索 + 新建按钮 */}
      <section className="ui-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="按场次状态筛选"
              className="inline-flex flex-wrap items-center gap-1 rounded-control border border-line bg-surface-muted p-1"
            >
              {STATUS_TABS.map((tab) => {
                const active = statusFilter === tab.value;
                return (
                  <button
                    key={tab.value || "all"}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatusFilter(tab.value)}
                    className={[
                      "px-3 py-1 text-xs rounded-control cursor-pointer transition-colors duration-150 ui-focus-ring",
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

            <div className="w-44">
              <label htmlFor="stream-category-filter" className="sr-only">
                按直播分类筛选
              </label>
              <select
                id="stream-category-filter"
                value={categoryFilter}
                onChange={(e) =>
                  setCategoryFilter(e.target.value as StreamCategory | "")
                }
                className="ui-select py-1.5 text-xs"
              >
                <option value="">全部直播分类</option>
                {STREAM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {getStreamCategoryLabel(cat)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="ui-btn-primary shrink-0"
          >
            + 新建场次
          </button>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="flex-1">
            <label htmlFor="stream-search" className="sr-only">
              搜索场次关键词
            </label>
            <input
              id="stream-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索场次标题、日期、关联作品或标签关键词..."
              className="ui-input"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="submit" className="ui-btn-secondary">
              搜索
            </button>
            {(statusFilter || categoryFilter || appliedQuery || searchInput) && (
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
      </section>

      {/* 状态提示 */}
      {notice && (
        <div
          role="status"
          className="ui-alert-ok flex items-center justify-between gap-3"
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
          className="ui-alert-danger flex items-center justify-between gap-3"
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

      {/* 场次列表 */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted px-1">
          <span>
            {loading
              ? "正在加载场次列表..."
              : `共 ${streams.length} 场直播记录`}
          </span>
          <span>排序：北京时间（Asia/Shanghai）开播倒序</span>
        </div>

        {loading ? (
          <div className="ui-card p-8 text-center text-sm text-ink-muted">
            正在读取场次数据...
          </div>
        ) : streams.length === 0 ? (
          <div className="ui-card p-8 sm:p-10 text-center space-y-3">
            <p className="text-base font-medium text-ink">
              {statusFilter === "draft" && !categoryFilter && !appliedQuery
                ? "暂无草稿场次"
                : "暂无符合条件的直播场次"}
            </p>
            <p className="text-xs sm:text-sm text-ink-muted">
              {statusFilter || categoryFilter || appliedQuery
                ? "你可以清空筛选条件，或直接新建一条直播场次。"
                : "点击上方「+ 新建场次」，贴入主录播 BV 号即可一步完成建场与首源录入。"}
            </p>
            <div className="pt-1 flex justify-center gap-2.5">
              {statusFilter === "draft" ? (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="ui-btn-secondary"
                >
                  查看全部场次
                </button>
              ) : (statusFilter || categoryFilter || appliedQuery) && (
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
                + 新建场次
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {streams.map((stream) => {
              const statusMeta = STREAM_STATUS_META[stream.status];
              const isBusy = busyId === stream.id;
              const isConfirmingDelete = confirmDeleteId === stream.id;

              return (
                <article
                  key={stream.id}
                  className="ui-card p-4 sm:p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start min-w-0 flex-1">
                    {stream.coverUrl && (
                      <Link
                        to={`/admin/streams/${stream.id}`}
                        className="shrink-0 block rounded-control ui-focus-ring"
                      >
                        <WorkPosterThumb
                          coverUrl={stream.coverUrl}
                          title={stream.title}
                          categoryLabel="直播录播"
                          size="md"
                        />
                      </Link>
                    )}

                    <div className="space-y-2.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="ui-timestamp">
                          {stream.streamDate}
                          {stream.startTime ? ` ${stream.startTime}` : ""}
                        </span>
                        <span className={statusMeta.badgeClass}>
                          {statusMeta.label}
                        </span>
                        <span className="ui-badge font-mono">
                          {stream.sourceCount} 个录播源
                        </span>
                        <span className="ui-badge font-mono">
                          {stream.segmentCount} 条时间轴
                        </span>
                      </div>

                      <h3 className="text-base font-semibold text-ink leading-snug break-words">
                        <Link
                          to={`/admin/streams/${stream.id}`}
                          className="hover:text-accent transition-colors ui-focus-ring rounded-control"
                        >
                          {stream.title}
                        </Link>
                      </h3>

                      {(stream.categories.length > 0 ||
                        stream.works.length > 0 ||
                        stream.tags.length > 0) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {stream.categories.map((cat) => (
                            <span
                              key={cat}
                              className="ui-badge ui-badge-accent"
                            >
                              {getStreamCategoryLabel(cat)}
                            </span>
                          ))}

                          {stream.works.map((sw) => {
                            const progressText = formatStreamWorkBadge(
                              sw.episodeEnd,
                              sw.progressNote,
                            );
                            return (
                              <span
                                key={sw.workId}
                                className="ui-badge ui-badge-ok"
                              >
                                <span>《{sw.work.title}》</span>
                                {progressText && (
                                  <span className="font-mono opacity-85">
                                    · {progressText}
                                  </span>
                                )}
                              </span>
                            );
                          })}

                          {stream.tags.map((tag) => (
                            <span key={tag.id} className="ui-badge">
                              #{tag.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 右侧操作按钮区 */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0 border-t border-line pt-3 lg:border-t-0 lg:pt-0">
                    <Link
                      to={`/admin/streams/${stream.id}`}
                      className="ui-btn-primary ui-btn-sm"
                    >
                      进入编校
                    </Link>

                    {stream.status !== "published" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleQuickStatus(stream, "published")}
                        className="ui-btn-secondary ui-btn-sm"
                      >
                        发布上线
                      </button>
                    )}

                    {stream.status !== "draft" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleQuickStatus(stream, "draft")}
                        className="ui-btn-secondary ui-btn-sm"
                      >
                        退回草稿
                      </button>
                    )}

                    {stream.status !== "archived" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleQuickStatus(stream, "archived")}
                        className="ui-btn-ghost ui-btn-sm"
                      >
                        归档
                      </button>
                    )}

                    {isConfirmingDelete ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteStream(stream)}
                          className="ui-btn-danger ui-btn-sm"
                        >
                          {isBusy ? "删除中..." : "确认删除"}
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
                        onClick={() => setConfirmDeleteId(stream.id)}
                        className="ui-btn-ghost ui-btn-sm text-status-danger"
                      >
                        删除
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 新建场次弹窗（支持贴主录播 BV 一步新建） */}
      <AdminModal
        open={createModalOpen}
        onClose={closeCreateModal}
        title="新建直播场次"
        subtitle="贴入主录播 BV 号可自动带出标题、日期并同步创建首条录播源，创建后直接进入编校工作台。"
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={closeCreateModal}
              disabled={creating}
              className="ui-btn-ghost"
            >
              取消
            </button>
            <button
              type="submit"
              form="create-stream-modal-form"
              disabled={creating}
              className="ui-btn-primary"
            >
              {creating
                ? stagedSource
                  ? "创建场次并写入首源..."
                  : "创建中..."
                : stagedSource
                  ? "创建场次并添加首条录播源"
                  : "创建并进入编校"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {/* 快捷通道：贴主录播 BV 号拉取填充 */}
          <div className="ui-panel p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="quick-create-bvid"
                className="ui-label mb-0 text-ink"
              >
                快捷贴主录播 BV 号（选填）
              </label>
              <span className="text-[11px] text-ink-muted">
                自动填充标题、日期并暂存为首条录播源
              </span>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                id="quick-create-bvid"
                type="text"
                value={quickBvid}
                onChange={(e) => setQuickBvid(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleQuickLookupBvid();
                  }
                }}
                placeholder="贴入 BV1xx411c7mD 或 B 站视频链接"
                className="ui-input font-mono flex-1"
              />
              <button
                type="button"
                disabled={lookingUpBvid || !quickBvid.trim()}
                onClick={() => void handleQuickLookupBvid()}
                className="ui-btn-secondary shrink-0"
              >
                {lookingUpBvid ? "拉取中..." : "拉取并填充"}
              </button>
            </div>

            {quickBvidError && (
              <div role="alert" className="ui-alert-warn text-xs">
                {quickBvidError}
              </div>
            )}

            {stagedSource && (
              <div
                role="status"
                className="ui-alert-ok text-xs flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {stagedSource.coverUrl && (
                    <WorkPosterThumb
                      coverUrl={stagedSource.coverUrl}
                      title={stagedSource.title}
                      categoryLabel={
                        siteConfig.sourceTypes[stagedSource.suggestedSourceType]
                          .label
                      }
                      size="sm"
                    />
                  )}
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-medium">
                      已暂存首条录播源：{stagedSource.bvid}（
                      {
                        siteConfig.sourceTypes[stagedSource.suggestedSourceType]
                          .label
                      }
                      ，含 {stagedSource.pages.length} P）
                    </p>
                    <p className="opacity-90 truncate">
                      UP 主：{stagedSource.uploaderName}
                      {stagedSource.matchedUploader
                        ? ` · 已命中录播员库「${stagedSource.matchedUploader.name}」`
                        : ""}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStagedSource(null)}
                  className="text-xs underline cursor-pointer self-start sm:self-auto shrink-0"
                >
                  仅建场不建源
                </button>
              </div>
            )}
          </div>

          {createError && (
            <div role="alert" className="ui-alert-danger">
              {createError}
            </div>
          )}

          <form
            id="create-stream-modal-form"
            onSubmit={handleCreateSubmit}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
              <div className="sm:col-span-5">
                <label htmlFor="new-stream-date" className="ui-label">
                  直播日期（北京时间）*
                </label>
                <input
                  id="new-stream-date"
                  type="date"
                  required
                  value={streamDate}
                  onChange={(e) => setStreamDate(e.target.value)}
                  className="ui-input font-mono"
                />
              </div>

              <div className="sm:col-span-3">
                <label htmlFor="new-stream-time" className="ui-label">
                  开播时间（选填）
                </label>
                <input
                  id="new-stream-time"
                  type="text"
                  inputMode="numeric"
                  placeholder="20:00"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="ui-input font-mono"
                />
              </div>

              <div className="sm:col-span-12">
                <label htmlFor="new-stream-title" className="ui-label">
                  场次标题 *
                </label>
                <input
                  id="new-stream-title"
                  type="text"
                  required
                  placeholder="例如：周五杂谈 + 一起看第 4 集"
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
                      onClick={() => toggleCreateCategory(cat)}
                      className="ui-chip-toggle"
                    >
                      <span>{active ? "✓" : "+"}</span>
                      <span>{getStreamCategoryLabel(cat)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="ui-label mb-0">
                  绑定标签（选填，已选 {selectedTagIds.length} 个）
                </span>
                <Link
                  to="/admin/tags"
                  className="text-xs text-accent hover:underline"
                >
                  维护标签 ↗
                </Link>
              </div>
              {tags.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((tag) => {
                    const active = selectedTagIds.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        data-active={active}
                        onClick={() => toggleCreateTag(tag.id)}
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
                  暂无已有标签，进入场次编校页后可直接输入回车快速创建。
                </p>
              )}
            </div>
          </form>
        </div>
      </AdminModal>
    </div>
  );
}
