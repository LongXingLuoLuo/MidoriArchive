import { useCallback, useEffect, useState, type FormEvent } from "react";
import { siteConfig } from "@/config/site.config";
import {
  buildBilibiliSpaceUrl,
  normalizeBilibiliUid,
} from "@/shared/bilibili";
import type { ContributorDto } from "@/shared/types";
import {
  AdminApiError,
  createContributor,
  deleteContributor,
  listContributors,
  syncContributor,
  updateContributor,
} from "@/web/api/admin";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { extractErrorMessage } from "@/web/pages/admin/adminUtils";

interface ContributorFormState {
  uid: string;
  name: string;
  role: string;
  contributionNote: string;
  linkUrl: string;
}

const EMPTY_FORM: ContributorFormState = {
  uid: "",
  name: "",
  role: siteConfig.contributorRolePresets[0],
  contributionNote: "",
  linkUrl: "",
};

function contributorToForm(item: ContributorDto): ContributorFormState {
  return {
    uid: item.uid ?? "",
    name: item.name,
    role: item.role,
    contributionNote: item.contributionNote ?? "",
    linkUrl: item.linkUrl ?? "",
  };
}

export function ContributorsManager() {
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");

  const [contributors, setContributors] = useState<ContributorDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 新建 / 编辑弹窗状态
  const [modalMode, setModalMode] = useState<"closed" | "create" | "edit">(
    "closed",
  );
  const [editingItem, setEditingItem] = useState<ContributorDto | null>(null);
  const [form, setForm] = useState<ContributorFormState>(EMPTY_FORM);
  const [showManualFields, setShowManualFields] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // 同步 & 删除状态
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadContributors = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listContributors(appliedQuery || undefined);
      setContributors(items);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [appliedQuery]);

  useEffect(() => {
    void loadContributors();
  }, [loadContributors]);

  const openCreate = () => {
    setModalMode("create");
    setEditingItem(null);
    setForm(EMPTY_FORM);
    setShowManualFields(false);
    setFormError(null);
  };

  const openEdit = (item: ContributorDto) => {
    setModalMode("edit");
    setEditingItem(item);
    setForm(contributorToForm(item));
    setShowManualFields(true);
    setFormError(null);
  };

  const closeModal = () => {
    if (saving) return;
    setModalMode("closed");
    setEditingItem(null);
    setShowManualFields(false);
    setFormError(null);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput.trim());
  };

  const handleResetFilters = () => {
    setSearchInput("");
    setAppliedQuery("");
  };

  const trimmedUid = form.uid.trim();
  const normalizedUid = trimmedUid ? normalizeBilibiliUid(trimmedUid) : null;
  const trimmedName = form.name.trim();
  const trimmedRole = form.role.trim();
  const trimmedLink = form.linkUrl.trim();
  const isCreateMode = modalMode === "create";
  const willAutoFetch =
    isCreateMode && Boolean(normalizedUid) && !trimmedName;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    if (trimmedUid && !normalizedUid) {
      setFormError(
        "无法识别 B 站 UID 或空间链接，请输入纯数字或 https://space.bilibili.com/数字 链接",
      );
      return;
    }
    if (!trimmedRole) {
      setFormError("请填写或选择贡献角色");
      return;
    }
    if (trimmedLink && !/^https?:\/\//i.test(trimmedLink)) {
      setFormError("主页链接需以 http:// 或 https:// 开头");
      return;
    }
    if (isCreateMode && !normalizedUid && !trimmedName) {
      setShowManualFields(true);
      setFormError(
        "请填写 B 站 UID（自动拉取头像与昵称），或展开下方手动填写非 B 站贡献者名称",
      );
      return;
    }
    if (modalMode === "edit" && !trimmedName) {
      setFormError("请填写贡献者昵称");
      return;
    }

    setSaving(true);
    setFormError(null);
    setNotice(null);
    try {
      const basePayload = {
        uid: normalizedUid,
        role: trimmedRole,
        contributionNote: form.contributionNote.trim() || null,
        linkUrl: trimmedLink || null,
      };
      if (modalMode === "edit" && editingItem) {
        const updated = await updateContributor(editingItem.id, {
          ...basePayload,
          name: trimmedName,
        });
        setNotice(`已更新贡献者「${updated.name}」。`);
      } else {
        const created = await createContributor(
          trimmedName ? { ...basePayload, name: trimmedName } : basePayload,
        );
        setNotice(
          willAutoFetch
            ? `已自动拉取 B 站资料并添加贡献者「${created.name}」。`
            : `已添加贡献者「${created.name}」。`,
        );
      }
      closeModal();
      await loadContributors();
    } catch (err) {
      if (
        err instanceof AdminApiError &&
        (err.status === 404 || err.status === 502)
      ) {
        setShowManualFields(true);
      }
      setFormError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSync = async (item: ContributorDto) => {
    if (!item.uid) return;
    setSyncingId(item.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await syncContributor(item.id);
      setContributors((prev) =>
        prev.map((c) => (c.id === updated.id ? updated : c)),
      );
      setNotice(`已同步「${updated.name}」的最新 B 站头像与昵称。`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSyncingId(null);
    }
  };

  const handleDelete = async (item: ContributorDto) => {
    setDeletingId(item.id);
    setError(null);
    setNotice(null);
    try {
      await deleteContributor(item.id);
      setConfirmDeleteId(null);
      if (editingItem?.id === item.id) {
        closeModal();
      }
      setNotice(`已从感谢名单移除「${item.name}」。`);
      setContributors((prev) => prev.filter((c) => c.id !== item.id));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* 顶部搜索与新增栏 */}
      <section className="ui-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <h2 className="text-base font-semibold ui-display-heading">
              贡献者与特别鸣谢
            </h2>
            <p className="text-xs text-ink-muted">
              维护前台「关于」页展示的原看剧整理专栏作者、资料提供、测试、课代表、视觉、开发与特别鸣谢名单。
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="ui-btn-primary shrink-0"
          >
            + 新增贡献者
          </button>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="flex-1">
            <label htmlFor="contributor-search" className="sr-only">
              搜索贡献者昵称、UID、角色或说明
            </label>
            <input
              id="contributor-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索贡献者昵称、B 站 UID、角色或贡献说明..."
              className="ui-input"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="submit" className="ui-btn-secondary">
              搜索
            </button>
            {(appliedQuery || searchInput) && (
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
            onClick={() => void loadContributors()}
            className="ui-btn-secondary ui-btn-sm shrink-0"
          >
            重试
          </button>
        </div>
      )}

      {/* 贡献者列表 */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted px-1">
          <span>
            {loading
              ? "正在加载感谢名单..."
              : `共 ${contributors.length} 位贡献者`}
          </span>
          <span>名单实时同步展示于公开页面 /about</span>
        </div>

        {loading ? (
          <div className="ui-card p-8 text-center text-sm text-ink-muted">
            正在读取感谢名单...
          </div>
        ) : contributors.length === 0 ? (
          <div className="ui-card p-8 sm:p-10 text-center space-y-3">
            <p className="text-base font-medium text-ink">
              暂无符合条件的贡献者记录
            </p>
            <p className="text-xs sm:text-sm text-ink-muted">
              {appliedQuery
                ? "你可以清空搜索关键词，或新增一位贡献者。"
                : "点击上方「+ 新增贡献者」，贴入 B 站 UID 即可自动拉取头像与昵称。"}
            </p>
            <div className="pt-1 flex justify-center gap-2.5">
              {appliedQuery && (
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
                + 新增贡献者
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {contributors.map((item) => {
              const isSyncing = syncingId === item.id;
              const isDeleting = deletingId === item.id;
              const isBusy = isSyncing || isDeleting;
              const isConfirming = confirmDeleteId === item.id;
              const profileHref =
                item.linkUrl ||
                (item.uid ? buildBilibiliSpaceUrl(item.uid) : null);

              return (
                <article
                  key={item.id}
                  className="ui-card p-4 sm:p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3 min-w-0">
                    <div className="flex items-start gap-3 min-w-0">
                      <UploaderAvatar
                        url={item.avatarUrl}
                        name={item.name}
                        size="md"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-base font-semibold text-ink break-words leading-snug">
                            {item.name}
                          </h3>
                          <span className="ui-badge ui-badge-accent">
                            {item.role}
                          </span>
                        </div>
                        {item.uid && (
                          <span className="ui-timestamp">UID {item.uid}</span>
                        )}
                      </div>
                    </div>

                    {item.contributionNote && (
                      <p className="text-xs text-ink-secondary leading-relaxed">
                        {item.contributionNote}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
                    <div>
                      {profileHref && (
                        <a
                          href={profileHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ui-btn-secondary ui-btn-sm"
                        >
                          {item.linkUrl ? "访问主页 ↗" : "B 站主页 ↗"}
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.uid && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSync(item)}
                          className="ui-btn-secondary ui-btn-sm"
                        >
                          {isSyncing ? "同步中..." : "同步"}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEdit(item)}
                        className="ui-btn-secondary ui-btn-sm"
                      >
                        编辑
                      </button>

                      {isConfirming ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(item)}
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
                          onClick={() => setConfirmDeleteId(item.id)}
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

      {/* 新增 / 编辑贡献者弹窗 */}
      <AdminModal
        open={modalMode !== "closed"}
        onClose={closeModal}
        title={modalMode === "edit" ? "编辑贡献者" : "新增贡献者"}
        subtitle={
          modalMode === "edit"
            ? "修改贡献者角色、贡献说明、主页链接或关联 UID。"
            : "贴入 B 站 UID 或主页链接即可自动拉取头像与昵称，也可切换手动录入非 B 站贡献者。"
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
              form="contributor-modal-form"
              disabled={saving}
              className="ui-btn-primary"
            >
              {saving
                ? willAutoFetch
                  ? "拉取资料并保存中..."
                  : "保存中..."
                : modalMode === "edit"
                  ? "保存修改"
                  : willAutoFetch
                    ? "保存（自动拉取 B 站头像与昵称）"
                    : "确认新增贡献者"}
            </button>
          </>
        }
      >
        <form
          id="contributor-modal-form"
          onSubmit={handleSubmit}
          className="space-y-4"
        >
          {modalMode === "edit" && editingItem && (
            <div className="ui-panel px-3.5 py-2.5 flex items-center gap-3">
              <UploaderAvatar
                url={editingItem.avatarUrl}
                name={editingItem.name}
                size="sm"
              />
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-ink truncate">
                  {editingItem.name}
                </p>
                <p className="text-ink-muted">
                  {editingItem.uid
                    ? `已绑定 UID ${editingItem.uid}（可在列表点「同步」刷新最新头像与昵称）`
                    : "手动录入贡献者"}
                </p>
              </div>
            </div>
          )}

          {formError && (
            <div role="alert" className="ui-alert-danger space-y-1">
              <p>{formError}</p>
              {isCreateMode && showManualFields && (
                <p className="text-xs opacity-90">
                  已保留当前输入，你可以直接填写下方名称与链接后再次提交。
                </p>
              )}
            </div>
          )}

          {/* 1. B 站 UID 或空间链接 */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label htmlFor="contrib-uid" className="ui-label mb-0">
                B 站 UID 或空间链接{isCreateMode ? "" : "（选填）"}
              </label>
              {normalizedUid && (
                <a
                  href={buildBilibiliSpaceUrl(normalizedUid)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-accent hover:underline"
                >
                  打开主页 ↗
                </a>
              )}
            </div>
            <input
              id="contrib-uid"
              type="text"
              autoFocus={isCreateMode}
              placeholder="纯数字 UID 或 https://space.bilibili.com/123456"
              value={form.uid}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, uid: e.target.value }))
              }
              className="ui-input font-mono"
            />
            {trimmedUid ? (
              normalizedUid ? (
                <div className="mt-1.5">
                  <span className="ui-badge ui-badge-ok font-mono">
                    已识别 UID：{normalizedUid}
                  </span>
                </div>
              ) : (
                <p className="text-[11px] text-status-danger mt-1 leading-relaxed">
                  格式无法识别，请输入纯数字 UID 或 B 站空间链接（如 https://space.bilibili.com/123456）。
                </p>
              )
            ) : (
              <p className="text-[11px] text-ink-muted mt-1 leading-relaxed">
                填写后保存时将自动拉取 B 站头像与昵称，并生成空间直达链接。
              </p>
            )}
          </div>

          {/* 2. 贡献角色 + 快捷预设 */}
          <div className="space-y-2">
            <div>
              <label htmlFor="contrib-role" className="ui-label">
                贡献角色 *
              </label>
              <input
                id="contrib-role"
                type="text"
                required
                placeholder="例如：专栏整理 / 资料提供 / 测试 / 课代表"
                value={form.role}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, role: e.target.value }))
                }
                className="ui-input"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {siteConfig.contributorRolePresets.map((preset) => {
                const active = form.role.trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    data-active={active}
                    onClick={() =>
                      setForm((prev) => ({ ...prev, role: preset }))
                    }
                    className="ui-chip-toggle"
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. 贡献说明（选填） */}
          <div>
            <label htmlFor="contrib-note" className="ui-label">
              贡献说明（选填）
            </label>
            <input
              id="contrib-note"
              type="text"
              placeholder="例如：原 B 站看剧整理专栏作者 / 提供早期补档线索"
              value={form.contributionNote}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  contributionNote: e.target.value,
                }))
              }
              className="ui-input"
            />
          </div>

          {/* 淡色折叠兜底：非 B 站贡献者或拉取失败手动填名称与主页 */}
          {isCreateMode && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowManualFields((prev) => !prev)}
                className="text-xs text-ink-muted hover:text-accent underline cursor-pointer"
              >
                {showManualFields
                  ? "收起手动名称与主页链接"
                  : "非 B 站贡献者或拉取失败？手动填写名称与主页链接"}
              </button>
            </div>
          )}

          {(showManualFields || modalMode === "edit") && (
            <div className="ui-panel p-3.5 space-y-3">
              <div>
                <label htmlFor="contrib-name" className="ui-label">
                  贡献者名称{modalMode === "edit" ? " *" : "（手动填写时必填）"}
                </label>
                <input
                  id="contrib-name"
                  type="text"
                  required={modalMode === "edit"}
                  placeholder="留空则按上方 UID 自动拉取 B 站昵称"
                  value={form.name}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  className="ui-input"
                />
              </div>

              <div>
                <label htmlFor="contrib-link" className="ui-label">
                  自定义主页链接（选填，留空且有 UID 时自动使用 B 站空间）
                </label>
                <input
                  id="contrib-link"
                  type="url"
                  placeholder="https://github.com/... 或其他个人主页"
                  value={form.linkUrl}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, linkUrl: e.target.value }))
                  }
                  className="ui-input font-mono text-xs"
                />
              </div>
            </div>
          )}
        </form>
      </AdminModal>
    </div>
  );
}
