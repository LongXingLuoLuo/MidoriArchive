import { useCallback, useEffect, useState, type FormEvent } from "react";
import { siteConfig } from "@/config/site.config";
import {
  buildBilibiliSpaceUrl,
  normalizeBilibiliUid,
} from "@/shared/bilibili";
import type {
  SourceType,
  UploaderDto,
  UploaderStatus,
} from "@/shared/types";
import {
  AdminApiError,
  createUploader,
  deleteUploader,
  listUploaders,
  syncUploader,
  updateUploader,
} from "@/web/api/admin";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import {
  SOURCE_TYPES,
  UPLOADER_STATUSES,
  UPLOADER_STATUS_META,
  extractErrorMessage,
  sortUploadersList,
} from "@/web/pages/admin/adminUtils";

interface UploaderFormState {
  uid: string;
  defaultSourceType: SourceType;
  status: UploaderStatus;
  isTracked: boolean;
}

const EMPTY_UPLOADER_FORM: UploaderFormState = {
  uid: "",
  defaultSourceType: "archive_group",
  status: "active",
  isTracked: true,
};

const STATUS_TABS: readonly { value: UploaderStatus | ""; label: string }[] = [
  { value: "", label: "全部" },
  { value: "active", label: "活跃" },
  { value: "retired", label: "停更" },
];

function uploaderToForm(uploader: UploaderDto): UploaderFormState {
  return {
    uid: uploader.uid,
    defaultSourceType: uploader.defaultSourceType,
    status: uploader.status,
    isTracked: uploader.isTracked,
  };
}

export function UploadersManager() {
  const [statusFilter, setStatusFilter] = useState<UploaderStatus | "">("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");

  const [uploaders, setUploaders] = useState<UploaderDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 弹窗表单状态
  const [modalMode, setModalMode] = useState<"closed" | "create" | "edit">(
    "closed",
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingCachedName, setEditingCachedName] = useState<string>("");
  const [form, setForm] = useState<UploaderFormState>(EMPTY_UPLOADER_FORM);
  const [showFallbackName, setShowFallbackName] = useState(false);
  const [fallbackName, setFallbackName] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // 同步 & 删除状态
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadUploaders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listUploaders({
        status: statusFilter,
        q: appliedQuery,
      });
      setUploaders(sortUploadersList(items));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, appliedQuery]);

  useEffect(() => {
    void loadUploaders();
  }, [loadUploaders]);

  const openCreate = () => {
    setModalMode("create");
    setEditingId(null);
    setEditingCachedName("");
    setForm(EMPTY_UPLOADER_FORM);
    setShowFallbackName(false);
    setFallbackName("");
    setFormError(null);
  };

  const openEdit = (uploader: UploaderDto) => {
    setModalMode("edit");
    setEditingId(uploader.id);
    setEditingCachedName(uploader.name);
    setForm(uploaderToForm(uploader));
    setShowFallbackName(false);
    setFallbackName("");
    setFormError(null);
  };

  const closeModal = () => {
    setModalMode("closed");
    setEditingId(null);
    setEditingCachedName("");
    setShowFallbackName(false);
    setFallbackName("");
    setFormError(null);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput.trim());
  };

  const handleResetFilters = () => {
    setStatusFilter("");
    setSearchInput("");
    setAppliedQuery("");
  };

  const trimmedFormUid = form.uid.trim();
  const normalizedFormUid = trimmedFormUid
    ? normalizeBilibiliUid(trimmedFormUid)
    : null;
  const trimmedFallbackName = fallbackName.trim();
  const isCreateMode = modalMode === "create";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!trimmedFormUid) {
      setFormError("请填写 B 站 UID 或空间链接");
      return;
    }
    if (!normalizedFormUid) {
      setFormError(
        "无法识别 B 站 UID 或空间链接，请输入纯数字或 https://space.bilibili.com/数字 链接",
      );
      return;
    }

    setSaving(true);
    setFormError(null);
    setNotice(null);
    try {
      const basePayload = {
        uid: normalizedFormUid,
        defaultSourceType: form.defaultSourceType,
        status: form.status,
        isTracked: form.isTracked,
      };
      if (modalMode === "edit" && editingId) {
        const updated = await updateUploader(
          editingId,
          showFallbackName && trimmedFallbackName
            ? { ...basePayload, name: trimmedFallbackName }
            : basePayload,
        );
        setNotice(`已更新录播员「${updated.name}」。`);
      } else {
        const created = await createUploader(
          showFallbackName && trimmedFallbackName
            ? { ...basePayload, name: trimmedFallbackName }
            : basePayload,
        );
        setNotice(
          showFallbackName && trimmedFallbackName
            ? `已使用兜底名称创建录播员「${created.name}」。`
            : `已自动获取 B 站名称并创建录播员「${created.name}」。`,
        );
      }
      closeModal();
      await loadUploaders();
    } catch (err) {
      if (
        err instanceof AdminApiError &&
        (err.status === 404 || err.status === 502)
      ) {
        setShowFallbackName(true);
      }
      setFormError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSync = async (uploader: UploaderDto) => {
    setSyncingId(uploader.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await syncUploader(uploader.id);
      setUploaders((prev) =>
        sortUploadersList(
          prev.map((item) => (item.id === updated.id ? updated : item)),
        ),
      );
      setNotice(`已同步录播员「${updated.name}」的最新 B 站头像与昵称。`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSyncingId(null);
    }
  };

  const handleDelete = async (uploader: UploaderDto) => {
    setDeletingId(uploader.id);
    setError(null);
    setNotice(null);
    try {
      await deleteUploader(uploader.id);
      setConfirmDeleteId(null);
      if (editingId === uploader.id) {
        closeModal();
      }
      setNotice(
        `已删除录播员「${uploader.name}」（已关联录播源已保留历史 UP 主名称快照，未删除任何录播源）。`,
      );
      setUploaders((prev) => prev.filter((item) => item.id !== uploader.id));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const activeCount = uploaders.filter((u) => u.status === "active").length;
  const trackedCount = uploaders.filter((u) => u.isTracked).length;

  return (
    <div className="space-y-6">
      {/* 筛选与新建顶栏 */}
      <section className="ui-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div
            role="tablist"
            aria-label="按录播员状态筛选"
            className="inline-flex flex-wrap items-center gap-1 rounded-control border border-line bg-surface-muted p-1 self-start"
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

          <button
            type="button"
            onClick={openCreate}
            className="ui-btn-primary"
          >
            + 新建录播员
          </button>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="flex-1">
            <label htmlFor="uploader-search" className="sr-only">
              搜索录播员 B 站昵称或 UID
            </label>
            <input
              id="uploader-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索录播员 B 站昵称或 UID..."
              className="ui-input"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="submit" className="ui-btn-secondary">
              搜索
            </button>
            {(statusFilter || appliedQuery || searchInput) && (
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
            onClick={() => void loadUploaders()}
            className="ui-btn-secondary ui-btn-sm shrink-0"
          >
            重试
          </button>
        </div>
      )}

      {/* 录播员列表 */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted px-1">
          <span>
            {loading
              ? "正在加载录播员列表..."
              : `共 ${uploaders.length} 位录播员（活跃 ${activeCount} · 自动巡检 ${trackedCount}）`}
          </span>
          <span>在场次编辑器贴入 BV 号时将按 UID 自动匹配</span>
        </div>

        {loading ? (
          <div className="ui-card p-8 text-center text-sm text-ink-muted">
            正在读取录播员数据...
          </div>
        ) : uploaders.length === 0 ? (
          <div className="ui-card p-8 sm:p-10 text-center space-y-3">
            <p className="text-base font-medium text-ink">
              暂无符合条件的录播员记录
            </p>
            <p className="text-xs sm:text-sm text-ink-muted">
              {statusFilter || appliedQuery
                ? "你可以清空当前筛选条件，或新建一位录播员。"
                : "点击上方「+ 新建录播员」，贴入 UID 或 B 站主页链接即可快速建档。"}
            </p>
            <div className="pt-1 flex justify-center gap-2.5">
              {(statusFilter || appliedQuery) && (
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
                onClick={openCreate}
                className="ui-btn-primary"
              >
                + 新建录播员
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {uploaders.map((uploader) => {
              const statusMeta = UPLOADER_STATUS_META[uploader.status];
              const isSyncing = syncingId === uploader.id;
              const isDeleting = deletingId === uploader.id;
              const isBusy = isSyncing || isDeleting;
              const isConfirming = confirmDeleteId === uploader.id;

              return (
                <article
                  key={uploader.id}
                  className={[
                    "ui-card p-4 sm:p-5 flex flex-col justify-between gap-4",
                    uploader.status === "retired" ? "opacity-85" : "",
                  ].join(" ")}
                >
                  <div className="space-y-3 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={statusMeta.badgeClass}>
                        {statusMeta.label}
                      </span>
                      <span className="ui-badge ui-badge-accent">
                        {siteConfig.sourceTypes[uploader.defaultSourceType].label}
                      </span>
                      {uploader.isTracked ? (
                        <span className="ui-badge ui-badge-ok">自动巡检</span>
                      ) : (
                        <span className="ui-badge">未巡检</span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 min-w-0">
                      <UploaderAvatar
                        url={uploader.avatarUrl}
                        name={uploader.name}
                        size="md"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="text-base font-semibold text-ink break-words leading-snug">
                          {uploader.name}
                        </h3>
                        <span className="ui-timestamp">UID {uploader.uid}</span>
                      </div>
                    </div>

                    {isConfirming && (
                      <div
                        role="alert"
                        className="ui-alert-warn text-xs space-y-1"
                      >
                        <p className="font-medium">
                          确认删除录播员「{uploader.name}」？
                        </p>
                        <p>
                          已关联录播源将保留历史 UP 主名称快照，不会删除录播源。
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
                    <a
                      href={buildBilibiliSpaceUrl(uploader.uid)}
                      target="_blank"
                      rel="noreferrer"
                      className="ui-btn-secondary ui-btn-sm"
                    >
                      B 站主页 ↗
                    </a>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSync(uploader)}
                        className="ui-btn-secondary ui-btn-sm"
                      >
                        {isSyncing ? "同步中..." : "同步"}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEdit(uploader)}
                        className="ui-btn-secondary ui-btn-sm"
                      >
                        编辑
                      </button>

                      {isConfirming ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(uploader)}
                            className="ui-btn-danger ui-btn-sm"
                          >
                            {isDeleting ? "删除中..." : "确认删除"}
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
                          onClick={() => setConfirmDeleteId(uploader.id)}
                          className="ui-btn-ghost ui-btn-sm text-status-danger"
                        >
                          删除
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 新建 / 编辑录播员弹窗 */}
      <AdminModal
        open={modalMode !== "closed"}
        onClose={closeModal}
        title={modalMode === "edit" ? "编辑录播员" : "新建录播员"}
        subtitle={
          modalMode === "edit"
            ? "调整录播员 UID、来源类型、活跃状态与自动巡检标记。"
            : "粘贴 B 站 UID 或主页链接即可登记，保存时由后端自动拉取并缓存 B 站原名。"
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
              form="uploader-modal-form"
              disabled={saving}
              className="ui-btn-primary"
            >
              {saving
                ? isCreateMode && !trimmedFallbackName
                  ? "拉取名称并保存中..."
                  : "保存中..."
                : modalMode === "edit"
                  ? "保存修改"
                  : showFallbackName && trimmedFallbackName
                    ? "使用兜底名称保存"
                    : "保存录播员（自动获取 B 站名称）"}
            </button>
          </>
        }
      >
        <form
          id="uploader-modal-form"
          onSubmit={handleSubmit}
          className="space-y-4"
        >
          {modalMode === "edit" && editingCachedName && (
            <div className="ui-panel px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-ink-muted">当前缓存名称：</span>
                <span className="font-semibold text-ink break-words">
                  {editingCachedName}
                </span>
              </div>
              <span className="text-ink-muted">
                B 站名称由后端自动缓存与同步
              </span>
            </div>
          )}

          {formError && (
            <div role="alert" className="ui-alert-danger space-y-1">
              <p>{formError}</p>
              {showFallbackName && (
                <p className="text-xs opacity-90">
                  已保留当前输入；若 B 站接口临时风控，可填写下方「临时兜底名称」后重新保存。
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-12">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label htmlFor="uploader-uid" className="ui-label mb-0">
                  B 站 UID 或空间链接 *
                </label>
                {normalizedFormUid && (
                  <a
                    href={buildBilibiliSpaceUrl(normalizedFormUid)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-accent hover:underline"
                  >
                    打开主页 ↗
                  </a>
                )}
              </div>
              <input
                id="uploader-uid"
                type="text"
                required
                autoFocus
                placeholder="纯数字 UID 或 https://space.bilibili.com/123456"
                value={form.uid}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, uid: e.target.value }))
                }
                className="ui-input font-mono"
              />
              {trimmedFormUid ? (
                normalizedFormUid ? (
                  <div className="flex flex-wrap items-center gap-2 mt-1.5">
                    <span className="ui-badge ui-badge-ok font-mono">
                      已识别 UID：{normalizedFormUid}
                    </span>
                  </div>
                ) : (
                  <p className="text-[11px] text-status-danger mt-1 leading-relaxed">
                    格式无法识别，请输入纯数字 UID 或 B 站空间链接（如 https://space.bilibili.com/123456）。
                  </p>
                )
              ) : (
                <p className="text-[11px] text-ink-muted mt-1 leading-relaxed">
                  支持直接粘贴 B 站个人空间 URL，系统会自动提取纯数字 UID。
                </p>
              )}
            </div>

            <div className="sm:col-span-6">
              <label htmlFor="uploader-source-type" className="ui-label">
                来源类型
              </label>
              <select
                id="uploader-source-type"
                value={form.defaultSourceType}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    defaultSourceType: e.target.value as SourceType,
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

            <div className="sm:col-span-6">
              <label htmlFor="uploader-status" className="ui-label">
                状态
              </label>
              <select
                id="uploader-status"
                value={form.status}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    status: e.target.value as UploaderStatus,
                  }))
                }
                className="ui-select"
              >
                {UPLOADER_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {UPLOADER_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label
            htmlFor="uploader-tracked"
            className="ui-panel p-3.5 flex items-start gap-3 cursor-pointer"
          >
            <input
              id="uploader-tracked"
              type="checkbox"
              checked={form.isTracked}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  isTracked: e.target.checked,
                }))
              }
              className="ui-checkbox mt-0.5 shrink-0"
            />
            <span className="space-y-0.5">
              <span className="block text-xs font-medium text-ink">
                纳入 Phase 2 自动巡检
              </span>
              <span className="block text-[11px] text-ink-muted leading-relaxed">
                启用后，后续定时巡检将自动跟进该录播员的新投稿并同步最新 B 站昵称。
              </span>
            </span>
          </label>

          {showFallbackName && (
            <div className="ui-alert-warn space-y-2">
              <label
                htmlFor="uploader-fallback-name"
                className="block text-xs font-medium"
              >
                临时兜底名称（拉取失败时选填）
              </label>
              <input
                id="uploader-fallback-name"
                type="text"
                placeholder="例如：明前奶绿录播组（留空则再次尝试自动拉取）"
                value={fallbackName}
                onChange={(e) => setFallbackName(e.target.value)}
                className="ui-input"
              />
            </div>
          )}
        </form>
      </AdminModal>
    </div>
  );
}
