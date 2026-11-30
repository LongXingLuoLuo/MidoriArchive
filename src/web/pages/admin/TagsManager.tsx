import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { TagDto } from "@/shared/types";
import {
  createTag,
  deleteTag,
  listTags,
  updateTag,
} from "@/web/api/admin";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { extractErrorMessage } from "@/web/pages/admin/adminUtils";

export function TagsManager() {
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");

  const [tags, setTags] = useState<TagDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 顶部快捷新建状态
  const [quickName, setQuickName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // 弹窗编辑状态
  const [editingTag, setEditingTag] = useState<TagDto | null>(null);
  const [editName, setEditName] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // 删除状态
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadTags = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listTags({
        q: appliedQuery || undefined,
      });
      setTags(items);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [appliedQuery]);

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  const handleQuickCreate = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = quickName.trim();
    if (!trimmed) {
      setCreateError("请输入新标签名称");
      return;
    }
    setCreating(true);
    setCreateError(null);
    setNotice(null);
    try {
      const created = await createTag({ name: trimmed });
      setQuickName("");
      setNotice(`已创建标签「${created.name}」。`);
      await loadTags();
    } catch (err) {
      setCreateError(extractErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (tag: TagDto) => {
    setEditingTag(tag);
    setEditName(tag.name);
    setEditError(null);
  };

  const closeEditModal = () => {
    setEditingTag(null);
    setEditName("");
    setEditError(null);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingTag) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      setEditError("请输入标签名称");
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    setNotice(null);
    try {
      const updated = await updateTag(editingTag.id, { name: trimmed });
      setNotice(`已更新标签「${updated.name}」。`);
      closeEditModal();
      await loadTags();
    } catch (err) {
      setEditError(extractErrorMessage(err));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (tag: TagDto) => {
    setDeletingId(tag.id);
    setError(null);
    setNotice(null);
    try {
      await deleteTag(tag.id);
      setConfirmDeleteId(null);
      if (editingTag?.id === tag.id) {
        closeEditModal();
      }
      setNotice(`已删除标签「${tag.name}」。`);
      setTags((prev) => prev.filter((item) => item.id !== tag.id));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput.trim());
  };

  const handleResetFilters = () => {
    setSearchInput("");
    setAppliedQuery("");
  };

  return (
    <div className="space-y-6">
      {/* 顶部极简快捷创建与搜索栏 */}
      <section className="ui-card p-4 sm:p-5 space-y-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold ui-display-heading">
            标签词表
          </h2>
          <p className="text-xs text-ink-muted">
            扁平化自由标签（系统自动生成唯一标识），可在场次编辑器中随时回车创建并绑定。
          </p>
        </div>

        <form
          onSubmit={handleQuickCreate}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="flex-1">
            <label htmlFor="quick-tag-name" className="sr-only">
              输入新标签名
            </label>
            <input
              id="quick-tag-name"
              type="text"
              value={quickName}
              onChange={(e) => {
                setQuickName(e.target.value);
                if (createError) setCreateError(null);
              }}
              placeholder="输入新标签名，按回车或点击按钮直接创建（如：深夜杂谈、生日回、高能）..."
              className="ui-input"
            />
          </div>
          <button
            type="submit"
            disabled={creating || !quickName.trim()}
            className="ui-btn-primary shrink-0"
          >
            {creating ? "创建中..." : "+ 创建标签"}
          </button>
        </form>

        {createError && (
          <div role="alert" className="ui-alert-danger">
            {createError}
          </div>
        )}

        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center pt-3 border-t border-line"
        >
          <div className="flex-1">
            <label htmlFor="tag-search" className="sr-only">
              搜索已有标签
            </label>
            <input
              id="tag-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="筛选已有标签名称..."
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
            onClick={() => void loadTags()}
            className="ui-btn-secondary ui-btn-sm shrink-0"
          >
            重试
          </button>
        </div>
      )}

      {/* 扁平标签列表 */}
      <section className="space-y-3">
        <div className="flex items-center justify-between text-xs text-ink-muted px-1">
          <span>
            {loading ? "正在加载标签列表..." : `共 ${tags.length} 个标签`}
          </span>
          <span>修改标签名称后将自动同步关联场次的搜索索引</span>
        </div>

        {loading ? (
          <div className="ui-card p-8 text-center text-sm text-ink-muted">
            正在读取标签列表...
          </div>
        ) : tags.length === 0 ? (
          <div className="ui-card p-8 text-center space-y-2">
            <p className="text-base font-medium text-ink">暂无符合条件的标签</p>
            <p className="text-xs text-ink-muted">
              {appliedQuery
                ? "可清空筛选条件查看全部标签，或在上方快捷输入框直接新建。"
                : "在上方输入框输入标签名回车即可快速创建第一个标签。"}
            </p>
          </div>
        ) : (
          <div className="ui-card p-4 sm:p-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {tags.map((tag) => {
                const isDeleting = deletingId === tag.id;
                const isConfirming = confirmDeleteId === tag.id;

                return (
                  <div
                    key={tag.id}
                    className="ui-panel p-3 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">
                        {tag.name}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDelete(tag)}
                            className="ui-btn-danger ui-btn-sm"
                          >
                            {isDeleting ? "..." : "确认"}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="ui-btn-ghost ui-btn-sm"
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => openEditModal(tag)}
                            className="ui-btn-secondary ui-btn-sm"
                          >
                            编辑
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(tag.id)}
                            className="ui-btn-ghost ui-btn-sm text-status-danger"
                          >
                            删除
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 重命名标签弹窗 */}
      <AdminModal
        open={Boolean(editingTag)}
        onClose={closeEditModal}
        title="编辑标签名称"
        subtitle="保存后所有已绑定该标签的直播场次将同步显示新名称。"
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={closeEditModal}
              disabled={savingEdit}
              className="ui-btn-ghost"
            >
              取消
            </button>
            <button
              type="submit"
              form="edit-tag-form"
              disabled={savingEdit}
              className="ui-btn-primary"
            >
              {savingEdit ? "保存中..." : "保存修改"}
            </button>
          </>
        }
      >
        <form id="edit-tag-form" onSubmit={handleEditSubmit} className="space-y-3">
          {editError && (
            <div role="alert" className="ui-alert-danger">
              {editError}
            </div>
          )}
          <div>
            <label htmlFor="modal-edit-tag-name" className="ui-label">
              标签名称 *
            </label>
            <input
              id="modal-edit-tag-name"
              type="text"
              required
              autoFocus
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="ui-input"
            />
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
