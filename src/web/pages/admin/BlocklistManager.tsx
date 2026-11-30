import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  buildBilibiliSpaceUrl,
  buildBilibiliUrl,
  normalizeBilibiliUid,
  normalizeBvid,
} from "@/shared/bilibili";
import type { BlocklistEntryDto, BlocklistTargetType } from "@/shared/types";
import {
  addBlocklistEntry,
  listBlocklist,
  removeBlocklistEntry,
  type BlocklistCleanupStats,
} from "@/web/api/admin";
import {
  extractErrorMessage,
  formatBeijingDateTime,
} from "@/web/pages/admin/adminUtils";

interface LastCleanupBanner {
  targetType: BlocklistTargetType;
  targetValue: string;
  cleaned: BlocklistCleanupStats;
}

export function BlocklistManager() {
  const [typeFilter, setTypeFilter] = useState<BlocklistTargetType | "">("");
  const [entries, setEntries] = useState<BlocklistEntryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 拉黑表单
  const [targetType, setTargetType] = useState<BlocklistTargetType>("uid");
  const [targetInput, setTargetInput] = useState("");
  const [reasonInput, setReasonInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // 最近一次联动清理统计卡片
  const [lastCleanup, setLastCleanup] = useState<LastCleanupBanner | null>(
    null,
  );

  // 解除拉黑状态
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listBlocklist(typeFilter);
      setEntries(items);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [typeFilter]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  const normalizedValue = targetInput.trim()
    ? targetType === "uid"
      ? normalizeBilibiliUid(targetInput)
      : normalizeBvid(targetInput)
    : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!normalizedValue) {
      setFormError(
        targetType === "uid"
          ? "请输入有效的 B 站 UID（纯数字）或空间链接"
          : "请输入有效的 BV 号（如 BV1xx411c7mD）或 B 站视频链接",
      );
      return;
    }

    setSubmitting(true);
    setFormError(null);
    setNotice(null);
    try {
      const res = await addBlocklistEntry({
        targetType,
        targetValue: normalizedValue,
        reason: reasonInput.trim() || null,
      });
      setLastCleanup({
        targetType: res.item.targetType,
        targetValue: res.item.targetValue,
        cleaned: res.cleaned,
      });
      setTargetInput("");
      setReasonInput("");
      await loadEntries();
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async (entry: BlocklistEntryDto) => {
    const key = `${entry.targetType}:${entry.targetValue}`;
    setRemovingKey(key);
    setError(null);
    setNotice(null);
    try {
      await removeBlocklistEntry(entry.targetType, entry.targetValue);
      setConfirmKey(null);
      setEntries((prev) =>
        prev.filter(
          (row) =>
            !(
              row.targetType === entry.targetType &&
              row.targetValue === entry.targetValue
            ),
        ),
      );
      setNotice(
        `已解除 ${entry.targetType.toUpperCase()} ${entry.targetValue} 的黑名单限制。`,
      );
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setRemovingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* 顶部一键拉黑与联动清理表单 */}
      <section className="ui-card p-4 sm:p-5 space-y-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold ui-display-heading">
              黑名单与 Opt-out 防线
            </h2>
            <span className="ui-badge ui-badge-warn">原子级联动清理</span>
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">
            用于响应 UP 主拒绝收录（Opt-out）请求或屏蔽噪音稿件。提交后将在同一事务中停用跟踪与致谢、移除对应贡献者、清理关联录播/切片/课代表目录，并永久防复抓；
            <strong className="text-ink font-medium">
              作品与直播场次档案本身会完整保留。
            </strong>
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-3">
              <label htmlFor="block-type" className="ui-label">
                目标类型
              </label>
              <select
                id="block-type"
                value={targetType}
                onChange={(e) => {
                  setTargetType(e.target.value as BlocklistTargetType);
                  setFormError(null);
                }}
                className="ui-select"
              >
                <option value="uid">UID（屏蔽整位 UP 主）</option>
                <option value="bvid">BVID（屏蔽单个稿件）</option>
              </select>
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="block-value" className="ui-label">
                {targetType === "uid"
                  ? "B 站 UID 或空间链接 *"
                  : "BV 号或 B 站视频链接 *"}
              </label>
              <input
                id="block-value"
                type="text"
                value={targetInput}
                onChange={(e) => {
                  setTargetInput(e.target.value);
                  setFormError(null);
                }}
                placeholder={
                  targetType === "uid"
                    ? "123456 或 space.bilibili.com/123456"
                    : "BV1xx411c7mD 或 bilibili.com/video/BV..."
                }
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="block-reason" className="ui-label">
                原因说明（选填）
              </label>
              <input
                id="block-reason"
                type="text"
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                placeholder="例如：UP 主 Opt-out / 噪音切片"
                className="ui-input"
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={submitting || !targetInput.trim()}
                className="ui-btn-danger w-full"
              >
                {submitting ? "清理中..." : "一键拉黑"}
              </button>
            </div>
          </div>

          {targetInput.trim() && (
            <div className="text-xs">
              {normalizedValue ? (
                <span className="ui-badge ui-badge-warn font-mono">
                  将拉黑 {targetType.toUpperCase()}：{normalizedValue}
                </span>
              ) : (
                <span className="text-status-danger">
                  {targetType === "uid"
                    ? "无法识别 UID，请输入纯数字或 B 站空间链接"
                    : "无法识别 BV 号，请输入 BV 开头的 12 位编号或 B 站视频链接"}
                </span>
              )}
            </div>
          )}

          {formError && (
            <div role="alert" className="ui-alert-danger text-xs">
              {formError}
            </div>
          )}
        </form>
      </section>

      {/* 本次联动清理统计卡片 */}
      {lastCleanup && (
        <section
          role="status"
          className="ui-card p-4 sm:p-5 border-line-accent space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="ui-badge ui-badge-ok">拉黑与联动清理已完成</span>
              <span className="ui-timestamp">
                {lastCleanup.targetType.toUpperCase()} ·{" "}
                {lastCleanup.targetValue}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLastCleanup(null)}
              className="text-xs text-ink-muted hover:text-ink underline cursor-pointer"
            >
              收起统计
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="ui-panel p-3 text-center space-y-0.5">
              <p className="text-lg font-semibold font-mono text-ink">
                {lastCleanup.cleaned.trackedUpsDisabled}
              </p>
              <p className="text-[11px] text-ink-muted">停用跟踪 UP</p>
            </div>
            <div className="ui-panel p-3 text-center space-y-0.5">
              <p className="text-lg font-semibold font-mono text-ink">
                {lastCleanup.cleaned.contributorsRemoved}
              </p>
              <p className="text-[11px] text-ink-muted">移除贡献者</p>
            </div>
            <div className="ui-panel p-3 text-center space-y-0.5">
              <p className="text-lg font-semibold font-mono text-ink">
                {lastCleanup.cleaned.videosRemoved}
              </p>
              <p className="text-[11px] text-ink-muted">清理录播源</p>
            </div>
            <div className="ui-panel p-3 text-center space-y-0.5">
              <p className="text-lg font-semibold font-mono text-ink">
                {lastCleanup.cleaned.clipsRemoved}
              </p>
              <p className="text-[11px] text-ink-muted">清理切片</p>
            </div>
            <div className="ui-panel p-3 text-center space-y-0.5 col-span-2 sm:col-span-1">
              <p className="text-lg font-semibold font-mono text-ink">
                {lastCleanup.cleaned.chapterNotesCleared}
              </p>
              <p className="text-[11px] text-ink-muted">清空课代表目录</p>
            </div>
          </div>

          <p className="text-xs text-ink-secondary">
            已永久写入黑名单拦截后续采集；所有已收录的
            <strong className="text-ink font-medium">
              作品与直播场次档案均已完整保留
            </strong>
            ，不会因缺源而被误删。
          </p>
        </section>
      )}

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
            onClick={() => void loadEntries()}
            className="ui-btn-secondary ui-btn-sm shrink-0"
          >
            重试
          </button>
        </div>
      )}

      {/* 黑名单记录列表 */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div
            role="group"
            aria-label="按目标类型筛选黑名单"
            className="inline-flex items-center gap-1 rounded-control border border-line bg-surface-muted p-1"
          >
            {(
              [
                { value: "", label: "全部类型" },
                { value: "uid", label: "UID" },
                { value: "bvid", label: "BVID" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value || "all"}
                type="button"
                onClick={() => setTypeFilter(opt.value)}
                className={[
                  "px-2.5 py-1 text-xs rounded-control cursor-pointer transition-colors ui-focus-ring",
                  typeFilter === opt.value
                    ? "bg-surface text-ink font-medium shadow-card"
                    : "text-ink-secondary hover:text-ink",
                ].join(" ")}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span className="text-xs text-ink-muted">
            {loading ? "加载中..." : `共 ${entries.length} 条黑名单记录`}
          </span>
        </div>

        {loading ? (
          <div className="ui-card p-8 text-center text-sm text-ink-muted">
            正在读取黑名单记录...
          </div>
        ) : entries.length === 0 ? (
          <div className="ui-card p-8 sm:p-10 text-center space-y-2">
            <p className="text-base font-medium text-ink">当前黑名单为空</p>
            <p className="text-xs sm:text-sm text-ink-muted">
              收到 UP 主拒绝收录反馈或需屏蔽无关稿件时，可在上方按 UID 或 BV 号一键加入。
            </p>
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table">
              <thead>
                <tr>
                  <th>类型</th>
                  <th>目标值</th>
                  <th>拉黑原因</th>
                  <th>记录时间</th>
                  <th className="text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => {
                  const key = `${entry.targetType}:${entry.targetValue}`;
                  const isRemoving = removingKey === key;
                  const isConfirming = confirmKey === key;
                  const externalHref =
                    entry.targetType === "uid"
                      ? buildBilibiliSpaceUrl(entry.targetValue)
                      : buildBilibiliUrl(entry.targetValue);

                  return (
                    <tr key={key}>
                      <td>
                        <span
                          className={
                            entry.targetType === "uid"
                              ? "ui-badge ui-badge-danger font-mono"
                              : "ui-badge ui-badge-warn font-mono"
                          }
                        >
                          {entry.targetType.toUpperCase()}
                        </span>
                      </td>
                      <td>
                        <a
                          href={externalHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-xs text-accent hover:underline"
                        >
                          {entry.targetValue} ↗
                        </a>
                      </td>
                      <td className="text-xs text-ink-secondary max-w-xs break-words">
                        {entry.reason || "—"}
                      </td>
                      <td className="text-xs font-mono text-ink-muted whitespace-nowrap">
                        {formatBeijingDateTime(entry.createdAt)}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <button
                              type="button"
                              disabled={isRemoving}
                              onClick={() => void handleRemove(entry)}
                              className="ui-btn-primary ui-btn-sm"
                            >
                              {isRemoving ? "解除中..." : "确认解除"}
                            </button>
                            <button
                              type="button"
                              disabled={isRemoving}
                              onClick={() => setConfirmKey(null)}
                              className="ui-btn-ghost ui-btn-sm"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isRemoving}
                            onClick={() => setConfirmKey(key)}
                            className="ui-btn-secondary ui-btn-sm"
                          >
                            解除拉黑
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
