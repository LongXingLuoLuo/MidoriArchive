import { useCallback, useEffect, useState, type FormEvent } from "react";
import { siteConfig } from "@/config/site.config";
import {
  buildBilibiliSpaceUrl,
  normalizeBilibiliUid,
} from "@/shared/bilibili";
import type { TrackedUpDto, TrackedUpRole } from "@/shared/types";
import {
  AdminApiError,
  addBlocklistEntry,
  createTrackedUp,
  deleteTrackedUp,
  listTrackedUps,
  syncTrackedUp,
  updateTrackedUp,
} from "@/web/api/admin";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import {
  TRACKED_UP_ROLES,
  TRACKED_UP_ROLE_META,
  extractErrorMessage,
} from "@/web/pages/admin/adminUtils";

export function TrackedUpsManager() {
  const [roleFilter, setRoleFilter] = useState<TrackedUpRole | "">("");
  const [activeFilter, setActiveFilter] = useState<"" | "1" | "0">("");

  const [items, setItems] = useState<TrackedUpDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 顶部快速添加表单
  const [uidInput, setUidInput] = useState("");
  const [roleInput, setRoleInput] = useState<TrackedUpRole>("archiver");
  const [fallbackName, setFallbackName] = useState("");
  const [showFallbackName, setShowFallbackName] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // 行内操作态
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);

  // 快捷拉黑弹窗
  const [blockTarget, setBlockTarget] = useState<TrackedUpDto | null>(null);
  const [blockReason, setBlockReason] = useState("");
  const [blocking, setBlocking] = useState(false);
  const [blockError, setBlockError] = useState<string | null>(null);

  const loadTrackedUps = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listTrackedUps({
        role: roleFilter,
        isActive:
          activeFilter === "" ? "" : activeFilter === "1",
      });
      setItems(data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [roleFilter, activeFilter]);

  useEffect(() => {
    void loadTrackedUps();
  }, [loadTrackedUps]);

  const normalizedUid = uidInput.trim()
    ? normalizeBilibiliUid(uidInput)
    : null;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!normalizedUid) {
      setCreateError(
        "请输入有效的 B 站 UID（纯数字）或空间链接（https://space.bilibili.com/数字）",
      );
      return;
    }

    setCreating(true);
    setCreateError(null);
    setNotice(null);
    try {
      const created = await createTrackedUp({
        uid: normalizedUid,
        role: roleInput,
        ...(fallbackName.trim() ? { name: fallbackName.trim() } : {}),
        isActive: true,
        showInThanks: true,
      });
      setUidInput("");
      setFallbackName("");
      setShowFallbackName(false);
      setNotice(
        `已添加${siteConfig.trackedUpRoles[created.role].label}「${created.name}」（UID ${created.uid}）。`,
      );
      await loadTrackedUps();
    } catch (err) {
      if (
        err instanceof AdminApiError &&
        (err.status === 404 || err.status === 502)
      ) {
        setShowFallbackName(true);
      }
      setCreateError(extractErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const handleToggleField = async (
    up: TrackedUpDto,
    field: "isActive" | "showInThanks",
  ) => {
    const nextValue = !up[field];
    setBusyUid(up.uid);
    setError(null);
    setNotice(null);
    setItems((prev) =>
      prev.map((row) =>
        row.uid === up.uid ? { ...row, [field]: nextValue } : row,
      ),
    );
    try {
      const updated = await updateTrackedUp(up.uid, { [field]: nextValue });
      setItems((prev) =>
        prev.map((row) => (row.uid === up.uid ? updated : row)),
      );
      setNotice(
        field === "isActive"
          ? `已${nextValue ? "开启" : "暂停"}对「${updated.name}」的自动巡检。`
          : `已${nextValue ? "开启" : "隐藏"}「${updated.name}」在关于页的致谢展示。`,
      );
      if (field === "isActive" && activeFilter !== "") {
        await loadTrackedUps();
      }
    } catch (err) {
      setItems((prev) => prev.map((row) => (row.uid === up.uid ? up : row)));
      setError(extractErrorMessage(err));
    } finally {
      setBusyUid(null);
    }
  };

  const handleRoleChange = async (up: TrackedUpDto, nextRole: TrackedUpRole) => {
    if (up.role === nextRole) return;
    setBusyUid(up.uid);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateTrackedUp(up.uid, { role: nextRole });
      setItems((prev) =>
        prev.map((row) => (row.uid === up.uid ? updated : row)),
      );
      setNotice(
        `已将「${updated.name}」的角色切换为${siteConfig.trackedUpRoles[nextRole].label}。`,
      );
      if (roleFilter && roleFilter !== nextRole) {
        await loadTrackedUps();
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusyUid(null);
    }
  };

  const handleSync = async (up: TrackedUpDto) => {
    setBusyUid(up.uid);
    setError(null);
    setNotice(null);
    try {
      const updated = await syncTrackedUp(up.uid);
      setItems((prev) =>
        prev.map((row) => (row.uid === up.uid ? updated : row)),
      );
      setNotice(`已同步「${updated.name}」的最新 B 站昵称与头像。`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusyUid(null);
    }
  };

  const handleDelete = async (up: TrackedUpDto) => {
    setBusyUid(up.uid);
    setError(null);
    setNotice(null);
    try {
      await deleteTrackedUp(up.uid);
      setConfirmDeleteUid(null);
      setItems((prev) => prev.filter((row) => row.uid !== up.uid));
      setNotice(`已从跟踪名单移除「${up.name}」（UID ${up.uid}）。`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusyUid(null);
    }
  };

  const handleBlockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!blockTarget) return;
    setBlocking(true);
    setBlockError(null);
    setNotice(null);
    try {
      const res = await addBlocklistEntry({
        targetType: "uid",
        targetValue: blockTarget.uid,
        reason: blockReason.trim() || "UP 主拒绝收录或停用",
      });
      setBlockTarget(null);
      setBlockReason("");
      setNotice(
        `已拉黑 UID ${res.item.targetValue}（停用跟踪 ${res.cleaned.trackedUpsDisabled}、清理录播 ${res.cleaned.videosRemoved}、清理切片 ${res.cleaned.clipsRemoved}，作品与场次档案已保留）。`,
      );
      await loadTrackedUps();
    } catch (err) {
      setBlockError(extractErrorMessage(err));
    } finally {
      setBlocking(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 顶部快速贴 UID 添加卡片 */}
      <section className="ui-card p-4 sm:p-5 space-y-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold ui-display-heading">
            跟踪 UP 名单
          </h2>
          <p className="text-xs text-ink-muted">
            维护定时采集巡检的完整录播员与固定切片员；贴入 B 站 UID 或空间链接即可自动拉取缓存昵称与头像，不设权重等级。
          </p>
        </div>

        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-5">
              <label htmlFor="tracked-uid-input" className="ui-label">
                B 站 UID 或空间链接 *
              </label>
              <input
                id="tracked-uid-input"
                type="text"
                value={uidInput}
                onChange={(e) => {
                  setUidInput(e.target.value);
                  setCreateError(null);
                }}
                placeholder="例如：123456 或 https://space.bilibili.com/123456"
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="tracked-role-input" className="ui-label">
                角色分工
              </label>
              <select
                id="tracked-role-input"
                value={roleInput}
                onChange={(e) => setRoleInput(e.target.value as TrackedUpRole)}
                className="ui-select"
              >
                {TRACKED_UP_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {TRACKED_UP_ROLE_META[r].description}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={creating || !uidInput.trim()}
                className="ui-btn-primary w-full"
              >
                {creating ? "拉取入库中..." : "+ 拉取并添加"}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {uidInput.trim() &&
                (normalizedUid ? (
                  <span className="ui-badge ui-badge-ok font-mono">
                    已识别 UID：{normalizedUid}
                  </span>
                ) : (
                  <span className="text-status-danger">
                    无法识别 UID，请输入纯数字或 B 站主页链接
                  </span>
                ))}
            </div>

            <button
              type="button"
              onClick={() => setShowFallbackName((prev) => !prev)}
              className="text-ink-muted hover:text-accent underline cursor-pointer"
            >
              {showFallbackName
                ? "收起兜底昵称"
                : "B 站接口异常？填写兜底昵称"}
            </button>
          </div>

          {showFallbackName && (
            <div className="ui-panel p-3 sm:max-w-md">
              <label htmlFor="tracked-fallback-name" className="ui-label">
                兜底昵称（仅在自动拉取 B 站资料失败时使用）
              </label>
              <input
                id="tracked-fallback-name"
                type="text"
                value={fallbackName}
                onChange={(e) => setFallbackName(e.target.value)}
                placeholder="手动输入 UP 主昵称"
                className="ui-input"
              />
            </div>
          )}

          {createError && (
            <div role="alert" className="ui-alert-danger text-xs">
              {createError}
            </div>
          )}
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
            onClick={() => void loadTrackedUps()}
            className="ui-btn-secondary ui-btn-sm shrink-0"
          >
            重试
          </button>
        </div>
      )}

      {/* 筛选栏 + 列表 */}
      <section className="space-y-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between px-1">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="按角色筛选跟踪 UP"
              className="inline-flex items-center gap-1 rounded-control border border-line bg-surface-muted p-1"
            >
              <button
                type="button"
                onClick={() => setRoleFilter("")}
                className={[
                  "px-2.5 py-1 text-xs rounded-control cursor-pointer transition-colors ui-focus-ring",
                  roleFilter === ""
                    ? "bg-surface text-ink font-medium shadow-card"
                    : "text-ink-secondary hover:text-ink",
                ].join(" ")}
              >
                全部角色
              </button>
              {TRACKED_UP_ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => setRoleFilter(role)}
                  className={[
                    "px-2.5 py-1 text-xs rounded-control cursor-pointer transition-colors ui-focus-ring",
                    roleFilter === role
                      ? "bg-surface text-ink font-medium shadow-card"
                      : "text-ink-secondary hover:text-ink",
                  ].join(" ")}
                >
                  {siteConfig.trackedUpRoles[role].label}
                </button>
              ))}
            </div>

            <select
              aria-label="按巡检状态筛选"
              value={activeFilter}
              onChange={(e) =>
                setActiveFilter(e.target.value as "" | "1" | "0")
              }
              className="ui-select-compact"
            >
              <option value="">全部巡检状态</option>
              <option value="1">巡检开启</option>
              <option value="0">已暂停巡检</option>
            </select>
          </div>

          <span className="text-xs text-ink-muted">
            {loading ? "加载中..." : `共 ${items.length} 位跟踪 UP`}
          </span>
        </div>

        {loading ? (
          <div className="ui-card p-8 text-center text-sm text-ink-muted">
            正在加载跟踪 UP 名单...
          </div>
        ) : items.length === 0 ? (
          <div className="ui-card p-8 sm:p-10 text-center space-y-2">
            <p className="text-base font-medium text-ink">
              暂无符合条件的跟踪 UP
            </p>
            <p className="text-xs sm:text-sm text-ink-muted">
              在上方贴入 B 站录播员或切片员 UID 即可一键拉取资料入库。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {items.map((up) => {
              const isBusy = busyUid === up.uid;
              const isConfirming = confirmDeleteUid === up.uid;
              return (
                <article
                  key={up.uid}
                  className="ui-card p-4 sm:p-5 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <UploaderAvatar
                      url={up.avatarUrl}
                      name={up.name}
                      size="md"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <a
                          href={buildBilibiliSpaceUrl(up.uid)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-base font-semibold text-ink hover:text-accent transition-colors truncate"
                        >
                          {up.name} ↗
                        </a>
                        <span className={TRACKED_UP_ROLE_META[up.role].badgeClass}>
                          {TRACKED_UP_ROLE_META[up.role].label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="ui-timestamp">UID {up.uid}</span>
                        <select
                          aria-label={`切换「${up.name}」角色`}
                          value={up.role}
                          disabled={isBusy}
                          onChange={(e) =>
                            void handleRoleChange(
                              up,
                              e.target.value as TrackedUpRole,
                            )
                          }
                          className="ui-select-compact"
                        >
                          {TRACKED_UP_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {siteConfig.trackedUpRoles[r].label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* 行内快捷开关：巡检开关 & 关于页致谢开关 */}
                  <div className="ui-panel px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={up.isActive}
                        disabled={isBusy}
                        onChange={() => void handleToggleField(up, "isActive")}
                        className="ui-checkbox"
                      />
                      <span className={up.isActive ? "text-ink font-medium" : "text-ink-muted"}>
                        自动巡检{up.isActive ? "开启" : "已暂停"}
                      </span>
                    </label>

                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={up.showInThanks}
                        disabled={isBusy}
                        onChange={() =>
                          void handleToggleField(up, "showInThanks")
                        }
                        className="ui-checkbox"
                      />
                      <span
                        className={
                          up.showInThanks ? "text-ink font-medium" : "text-ink-muted"
                        }
                      >
                        关于页致谢{up.showInThanks ? "展示" : "已隐藏"}
                      </span>
                    </label>
                  </div>

                  {/* 操作按钮栏 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSync(up)}
                      className="ui-btn-secondary ui-btn-sm"
                    >
                      {isBusy ? "处理中..." : "刷新昵称头像"}
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setBlockTarget(up);
                          setBlockReason("");
                          setBlockError(null);
                        }}
                        className="ui-btn-secondary ui-btn-sm text-status-warn"
                      >
                        拉黑
                      </button>

                      {isConfirming ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(up)}
                            className="ui-btn-danger ui-btn-sm"
                          >
                            确认删除
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteUid(null)}
                            className="ui-btn-ghost ui-btn-sm"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteUid(up.uid)}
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

      {/* 快捷拉黑确认弹窗 */}
      <AdminModal
        open={Boolean(blockTarget)}
        onClose={() => {
          if (!blocking) setBlockTarget(null);
        }}
        title={blockTarget ? `拉黑 UP 主 · ${blockTarget.name}` : "拉黑 UP 主"}
        subtitle="将写入防复抓黑名单，自动停用巡检与致谢展示，并清理其名下全部录播、切片与课代表目录（保留作品与场次档案）。"
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={blocking}
              onClick={() => setBlockTarget(null)}
              className="ui-btn-ghost"
            >
              取消
            </button>
            <button
              type="submit"
              form="quick-block-up-form"
              disabled={blocking}
              className="ui-btn-danger"
            >
              {blocking ? "执行拉黑清理中..." : "确认拉黑并清理"}
            </button>
          </>
        }
      >
        {blockTarget && (
          <form
            id="quick-block-up-form"
            onSubmit={handleBlockSubmit}
            className="space-y-4"
          >
            {blockError && (
              <div role="alert" className="ui-alert-danger text-xs">
                {blockError}
              </div>
            )}

            <div className="ui-panel p-3 flex items-center gap-3">
              <UploaderAvatar
                url={blockTarget.avatarUrl}
                name={blockTarget.name}
                size="sm"
              />
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-ink truncate">
                  {blockTarget.name}
                </p>
                <p className="font-mono text-ink-muted">
                  UID {blockTarget.uid}
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="quick-block-reason" className="ui-label">
                拉黑原因（选填，便于留档备查）
              </label>
              <input
                id="quick-block-reason"
                type="text"
                autoFocus
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                placeholder="例如：UP 主来信要求拒绝收录（Opt-out）"
                className="ui-input"
              />
            </div>
          </form>
        )}
      </AdminModal>
    </div>
  );
}
