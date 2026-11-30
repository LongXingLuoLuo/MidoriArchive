import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  ClipFilterConfig,
  WorkArtworkProvider,
  WorkCategory,
  WorkLookupConfig,
} from "@/shared/types";
import {
  getClipFilterSettings,
  getStreamQuickTags,
  getWorkLookupSettings,
  resetClipFilterSettings,
  resetStreamQuickTags,
  resetWorkLookupSettings,
  saveClipFilterSettings,
  saveStreamQuickTags,
  saveWorkLookupSettings,
  type SettingResponse,
} from "@/web/api/admin";
import {
  WORK_ARTWORK_PROVIDER_LABEL,
  WORK_CATEGORIES,
  WORK_LOOKUP_PROVIDER_LABEL,
  extractErrorMessage,
  formatBeijingDateTime,
  getWorkCategoryLabel,
} from "@/web/pages/admin/adminUtils";

interface ClipFormState {
  minDurationSec: string;
  maxDurationSec: string;
  minViews: string;
  maxPerWork: string;
  maxPerStream: string;
  excludeKeywords: string[];
}

function clipConfigToForm(config: ClipFilterConfig): ClipFormState {
  return {
    minDurationSec:
      config.minDurationSec != null ? String(config.minDurationSec) : "",
    maxDurationSec:
      config.maxDurationSec != null ? String(config.maxDurationSec) : "",
    minViews: config.minViews != null ? String(config.minViews) : "",
    maxPerWork: config.maxPerWork != null ? String(config.maxPerWork) : "",
    maxPerStream:
      config.maxPerStream != null ? String(config.maxPerStream) : "",
    excludeKeywords: [...(config.excludeKeywords ?? [])],
  };
}

function parseOptionalInt(
  raw: string,
  label: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 0) {
    return { ok: false, error: `${label}需为大于等于 0 的整数，或留空` };
  }
  return { ok: true, value: n };
}

const ARTWORK_PROVIDERS: readonly WorkArtworkProvider[] = [
  "bangumi",
  "tmdb",
  "steam",
  "anilist",
];

export function SettingsManager() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // 1. 直播快捷标签
  const [quickTagsMeta, setQuickTagsMeta] =
    useState<SettingResponse<string[]> | null>(null);
  const [quickTagsDraft, setQuickTagsDraft] = useState<string[]>([]);
  const [newTagInput, setNewTagInput] = useState("");
  const [savingTags, setSavingTags] = useState(false);
  const [tagsNotice, setTagsNotice] = useState<string | null>(null);
  const [tagsError, setTagsError] = useState<string | null>(null);

  // 2. 切片自动收录过滤配置
  const [clipMeta, setClipMeta] =
    useState<SettingResponse<ClipFilterConfig> | null>(null);
  const [clipForm, setClipForm] = useState<ClipFormState>(() =>
    clipConfigToForm({}),
  );
  const [newKeywordInput, setNewKeywordInput] = useState("");
  const [savingClip, setSavingClip] = useState(false);
  const [clipNotice, setClipNotice] = useState<string | null>(null);
  const [clipError, setClipError] = useState<string | null>(null);

  // 3. 外部作品库检索配置
  const [lookupMeta, setLookupMeta] =
    useState<SettingResponse<WorkLookupConfig> | null>(null);
  const [savingLookup, setSavingLookup] = useState(false);
  const [lookupNotice, setLookupNotice] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [tagsRes, clipRes, lookupRes] = await Promise.all([
        getStreamQuickTags(),
        getClipFilterSettings(),
        getWorkLookupSettings(),
      ]);
      setQuickTagsMeta(tagsRes);
      setQuickTagsDraft(tagsRes.config);
      setClipMeta(clipRes);
      setClipForm(clipConfigToForm(clipRes.config));
      setLookupMeta(lookupRes);
    } catch (err) {
      setLoadError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // ==================== 1. 直播快捷标签操作 ====================
  const handleAddQuickTag = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = newTagInput.trim();
    if (!cleaned) return;
    if (quickTagsDraft.includes(cleaned)) {
      setTagsError(`标签「${cleaned}」已存在`);
      return;
    }
    setTagsError(null);
    setQuickTagsDraft((prev) => [...prev, cleaned]);
    setNewTagInput("");
  };

  const handleRemoveQuickTag = (tag: string) => {
    setQuickTagsDraft((prev) => prev.filter((item) => item !== tag));
  };

  const handleSaveQuickTags = async () => {
    setSavingTags(true);
    setTagsError(null);
    setTagsNotice(null);
    try {
      const res = await saveStreamQuickTags(quickTagsDraft);
      setQuickTagsMeta(res);
      setQuickTagsDraft(res.config);
      setTagsNotice("已保存直播快捷筛选标签，审核收件箱与前台将实时生效。");
    } catch (err) {
      setTagsError(extractErrorMessage(err));
    } finally {
      setSavingTags(false);
    }
  };

  const handleResetQuickTags = async () => {
    setSavingTags(true);
    setTagsError(null);
    setTagsNotice(null);
    try {
      const res = await resetStreamQuickTags();
      setQuickTagsMeta(res);
      setQuickTagsDraft(res.config);
      setTagsNotice("已恢复默认直播快捷筛选标签。");
    } catch (err) {
      setTagsError(extractErrorMessage(err));
    } finally {
      setSavingTags(false);
    }
  };

  // ==================== 2. 切片过滤配置操作 ====================
  const handleAddKeyword = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = newKeywordInput.trim();
    if (!cleaned) return;
    if (clipForm.excludeKeywords.includes(cleaned)) {
      setClipError(`排除关键词「${cleaned}」已存在`);
      return;
    }
    setClipError(null);
    setClipForm((prev) => ({
      ...prev,
      excludeKeywords: [...prev.excludeKeywords, cleaned],
    }));
    setNewKeywordInput("");
  };

  const handleSaveClipFilter = async (e: FormEvent) => {
    e.preventDefault();
    const minDur = parseOptionalInt(clipForm.minDurationSec, "最小时长");
    if (!minDur.ok) return setClipError(minDur.error);
    const maxDur = parseOptionalInt(clipForm.maxDurationSec, "最大时长");
    if (!maxDur.ok) return setClipError(maxDur.error);
    if (
      minDur.value !== null &&
      maxDur.value !== null &&
      minDur.value > maxDur.value
    ) {
      return setClipError("最小时长不能大于最大时长");
    }
    const minViews = parseOptionalInt(clipForm.minViews, "最低播放量");
    if (!minViews.ok) return setClipError(minViews.error);
    const maxPerWork = parseOptionalInt(clipForm.maxPerWork, "单作品上限");
    if (!maxPerWork.ok) return setClipError(maxPerWork.error);
    const maxPerStream = parseOptionalInt(clipForm.maxPerStream, "单场次上限");
    if (!maxPerStream.ok) return setClipError(maxPerStream.error);

    setSavingClip(true);
    setClipError(null);
    setClipNotice(null);
    try {
      const payload: ClipFilterConfig = {
        minDurationSec: minDur.value,
        maxDurationSec: maxDur.value,
        minViews: minViews.value,
        maxPerWork: maxPerWork.value,
        maxPerStream: maxPerStream.value,
        excludeKeywords: clipForm.excludeKeywords,
      };
      const res = await saveClipFilterSettings(payload);
      setClipMeta(res);
      setClipForm(clipConfigToForm(res.config));
      setClipNotice("已保存切片自动收录动态过滤配置。");
    } catch (err) {
      setClipError(extractErrorMessage(err));
    } finally {
      setSavingClip(false);
    }
  };

  const handleResetClipFilter = async () => {
    setSavingClip(true);
    setClipError(null);
    setClipNotice(null);
    try {
      const res = await resetClipFilterSettings();
      setClipMeta(res);
      setClipForm(clipConfigToForm(res.config));
      setClipNotice("已重置为默认无门槛动态配置。");
    } catch (err) {
      setClipError(extractErrorMessage(err));
    } finally {
      setSavingClip(false);
    }
  };

  // ==================== 3. 外部作品库检索配置操作 ====================
  const handleToggleProvider = async (provider: WorkArtworkProvider) => {
    if (!lookupMeta) return;
    setSavingLookup(true);
    setLookupError(null);
    setLookupNotice(null);
    try {
      const nextEnabled = !lookupMeta.config.providers[provider].enabled;
      const res = await saveWorkLookupSettings({
        providers: { [provider]: { enabled: nextEnabled } },
      });
      setLookupMeta(res);
      setLookupNotice(
        `已${nextEnabled ? "启用" : "停用"} ${WORK_ARTWORK_PROVIDER_LABEL[provider]} 数据源。`,
      );
    } catch (err) {
      setLookupError(extractErrorMessage(err));
    } finally {
      setSavingLookup(false);
    }
  };

  const handleToggleTmdbEnrich = async () => {
    if (!lookupMeta) return;
    setSavingLookup(true);
    setLookupError(null);
    setLookupNotice(null);
    try {
      const next = !lookupMeta.config.enrichTmdbTvEpisodes;
      const res = await saveWorkLookupSettings({ enrichTmdbTvEpisodes: next });
      setLookupMeta(res);
      setLookupNotice(
        `已${next ? "开启" : "关闭"} TMDB 剧集总集数自动补全。`,
      );
    } catch (err) {
      setLookupError(extractErrorMessage(err));
    } finally {
      setSavingLookup(false);
    }
  };

  const handleResetWorkLookup = async () => {
    setSavingLookup(true);
    setLookupError(null);
    setLookupNotice(null);
    try {
      const res = await resetWorkLookupSettings();
      setLookupMeta(res);
      setLookupNotice("已恢复外部作品库检索默认配置。");
    } catch (err) {
      setLookupError(extractErrorMessage(err));
    } finally {
      setSavingLookup(false);
    }
  };

  if (loading) {
    return (
      <div className="ui-card p-8 text-center text-sm text-ink-muted">
        正在读取动态站点配置...
      </div>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className="ui-alert-danger flex items-center justify-between gap-2">
        <span>{loadError}</span>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="ui-btn-secondary ui-btn-sm shrink-0"
        >
          重试
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 卡片 1：直播快捷标签（stream_quick_tags） */}
      <section className="ui-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold ui-display-heading">
                直播快捷筛选标签
              </h2>
              <span className="ui-badge font-mono">stream_quick_tags</span>
              {quickTagsMeta?.customized ? (
                <span className="ui-badge ui-badge-accent">已自定义</span>
              ) : (
                <span className="ui-badge">系统默认</span>
              )}
            </div>
            <p className="text-xs text-ink-muted">
              用于审核收件箱一键打标与前台「直播记录」非作品常驻场次筛选，不绑死代码枚举。
            </p>
          </div>
          {quickTagsMeta?.updatedAt && (
            <span className="text-[11px] font-mono text-ink-muted">
              更新于 {formatBeijingDateTime(quickTagsMeta.updatedAt)}
            </span>
          )}
        </div>

        {tagsNotice && <div role="status" className="ui-alert-ok text-xs">{tagsNotice}</div>}
        {tagsError && <div role="alert" className="ui-alert-danger text-xs">{tagsError}</div>}

        <div className="flex flex-wrap gap-2">
          {quickTagsDraft.length === 0 ? (
            <span className="text-xs text-ink-muted">当前无快捷标签</span>
          ) : (
            quickTagsDraft.map((tag) => (
              <span
                key={tag}
                className="ui-badge ui-badge-accent inline-flex items-center gap-1.5"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  disabled={savingTags}
                  aria-label={`移除标签 ${tag}`}
                  onClick={() => handleRemoveQuickTag(tag)}
                  className="text-xs opacity-75 hover:opacity-100 cursor-pointer"
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>

        <form
          onSubmit={handleAddQuickTag}
          className="flex flex-col gap-2 sm:flex-row sm:items-center"
        >
          <input
            type="text"
            value={newTagInput}
            onChange={(e) => setNewTagInput(e.target.value)}
            placeholder="输入新快捷标签名称（例如：生日回 / 联动）"
            className="ui-input sm:max-w-xs"
          />
          <button
            type="submit"
            disabled={savingTags || !newTagInput.trim()}
            className="ui-btn-secondary shrink-0"
          >
            + 添加到列表
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
          <button
            type="button"
            disabled={savingTags}
            onClick={() => void handleResetQuickTags()}
            className="ui-btn-ghost ui-btn-sm"
          >
            恢复默认标签
          </button>
          <button
            type="button"
            disabled={savingTags}
            onClick={() => void handleSaveQuickTags()}
            className="ui-btn-primary"
          >
            {savingTags ? "保存中..." : "保存标签配置"}
          </button>
        </div>
      </section>

      {/* 卡片 2：切片自动收录过滤规则（clip_filter_config） */}
      <section className="ui-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold ui-display-heading">
                切片自动收录过滤参数
              </h2>
              <span className="ui-badge font-mono">clip_filter_config</span>
              {clipMeta?.customized ? (
                <span className="ui-badge ui-badge-accent">已自定义</span>
              ) : (
                <span className="ui-badge">系统默认（不限门槛）</span>
              )}
            </div>
            <p className="text-xs text-ink-muted leading-relaxed">
              所有参数均为全动态可选，留空表示不做硬性限制——不写死播放量门槛，采集脚本按实际社区生态随时微调。
            </p>
          </div>
          {clipMeta?.updatedAt && (
            <span className="text-[11px] font-mono text-ink-muted">
              更新于 {formatBeijingDateTime(clipMeta.updatedAt)}
            </span>
          )}
        </div>

        {clipNotice && <div role="status" className="ui-alert-ok text-xs">{clipNotice}</div>}
        {clipError && <div role="alert" className="ui-alert-danger text-xs">{clipError}</div>}

        <form onSubmit={handleSaveClipFilter} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label htmlFor="clip-min-dur" className="ui-label">
                最小时长（秒，留空不限）
              </label>
              <input
                id="clip-min-dur"
                type="number"
                min={0}
                step={1}
                placeholder="不限"
                value={clipForm.minDurationSec}
                onChange={(e) =>
                  setClipForm((prev) => ({
                    ...prev,
                    minDurationSec: e.target.value,
                  }))
                }
                className="ui-input font-mono"
              />
            </div>

            <div>
              <label htmlFor="clip-max-dur" className="ui-label">
                最大时长（秒，留空不限）
              </label>
              <input
                id="clip-max-dur"
                type="number"
                min={0}
                step={1}
                placeholder="不限"
                value={clipForm.maxDurationSec}
                onChange={(e) =>
                  setClipForm((prev) => ({
                    ...prev,
                    maxDurationSec: e.target.value,
                  }))
                }
                className="ui-input font-mono"
              />
            </div>

            <div>
              <label htmlFor="clip-min-views" className="ui-label">
                最低播放量参考（留空不设门槛）
              </label>
              <input
                id="clip-min-views"
                type="number"
                min={0}
                step={1}
                placeholder="不限"
                value={clipForm.minViews}
                onChange={(e) =>
                  setClipForm((prev) => ({ ...prev, minViews: e.target.value }))
                }
                className="ui-input font-mono"
              />
            </div>

            <div>
              <label htmlFor="clip-max-work" className="ui-label">
                单作品保留上限（条，留空不限）
              </label>
              <input
                id="clip-max-work"
                type="number"
                min={0}
                step={1}
                placeholder="不限"
                value={clipForm.maxPerWork}
                onChange={(e) =>
                  setClipForm((prev) => ({
                    ...prev,
                    maxPerWork: e.target.value,
                  }))
                }
                className="ui-input font-mono"
              />
            </div>

            <div>
              <label htmlFor="clip-max-stream" className="ui-label">
                单场次保留上限（条，留空不限）
              </label>
              <input
                id="clip-max-stream"
                type="number"
                min={0}
                step={1}
                placeholder="不限"
                value={clipForm.maxPerStream}
                onChange={(e) =>
                  setClipForm((prev) => ({
                    ...prev,
                    maxPerStream: e.target.value,
                  }))
                }
                className="ui-input font-mono"
              />
            </div>
          </div>

          <div className="ui-panel p-3.5 space-y-2.5">
            <p className="text-xs font-medium text-ink">排除噪音关键词</p>
            <div className="flex flex-wrap gap-1.5">
              {clipForm.excludeKeywords.length === 0 ? (
                <span className="text-xs text-ink-muted">暂未配置排除词</span>
              ) : (
                clipForm.excludeKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="ui-badge inline-flex items-center gap-1.5"
                  >
                    <span>{kw}</span>
                    <button
                      type="button"
                      disabled={savingClip}
                      onClick={() =>
                        setClipForm((prev) => ({
                          ...prev,
                          excludeKeywords: prev.excludeKeywords.filter(
                            (x) => x !== kw,
                          ),
                        }))
                      }
                      aria-label={`移除排除词 ${kw}`}
                      className="text-xs opacity-75 hover:opacity-100 cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="text"
                value={newKeywordInput}
                onChange={(e) => setNewKeywordInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddKeyword(e);
                  }
                }}
                placeholder="输入要过滤的标题噪音词后回车或点击添加..."
                className="ui-input sm:max-w-xs"
              />
              <button
                type="button"
                disabled={savingClip || !newKeywordInput.trim()}
                onClick={handleAddKeyword}
                className="ui-btn-secondary ui-btn-sm shrink-0"
              >
                + 添加排除词
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
            <button
              type="button"
              disabled={savingClip}
              onClick={() => void handleResetClipFilter()}
              className="ui-btn-ghost ui-btn-sm"
            >
              恢复默认（清空全部门槛）
            </button>
            <button
              type="submit"
              disabled={savingClip}
              className="ui-btn-primary"
            >
              {savingClip ? "保存中..." : "保存切片过滤配置"}
            </button>
          </div>
        </form>
      </section>

      {/* 卡片 3：外部作品库检索配置（work_lookup_config 概要与快捷控制） */}
      {lookupMeta && (
        <section className="ui-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold ui-display-heading">
                  外部作品库检索配置
                </h2>
                <span className="ui-badge font-mono">work_lookup_config</span>
                {lookupMeta.customized ? (
                  <span className="ui-badge ui-badge-accent">已自定义</span>
                ) : (
                  <span className="ui-badge">系统默认</span>
                )}
              </div>
              <p className="text-xs text-ink-muted">
                控制「作品微调」与「审核收件箱」外部检索所调用的数据源开关、分类优先顺序与 TMDB 集数补全。
              </p>
            </div>
            {lookupMeta.updatedAt && (
              <span className="text-[11px] font-mono text-ink-muted">
                更新于 {formatBeijingDateTime(lookupMeta.updatedAt)}
              </span>
            )}
          </div>

          {lookupNotice && (
            <div role="status" className="ui-alert-ok text-xs">
              {lookupNotice}
            </div>
          )}
          {lookupError && (
            <div role="alert" className="ui-alert-danger text-xs">
              {lookupError}
            </div>
          )}

          {/* 数据源开关概览 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {ARTWORK_PROVIDERS.map((provider) => {
              const cfg = lookupMeta.config.providers[provider];
              return (
                <div key={provider} className="ui-panel p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">
                      {WORK_ARTWORK_PROVIDER_LABEL[provider]}
                    </span>
                    <button
                      type="button"
                      disabled={savingLookup}
                      data-active={cfg.enabled}
                      onClick={() => void handleToggleProvider(provider)}
                      className="ui-chip-toggle"
                    >
                      {cfg.enabled ? "已启用" : "已停用"}
                    </button>
                  </div>
                  <div className="text-[11px] text-ink-muted space-y-0.5 font-mono">
                    <p>最大返回：{cfg.maxResults} 条</p>
                    <p className="truncate" title={cfg.apiBaseUrl ?? "官方默认"}>
                      API：{cfg.apiBaseUrl ?? "官方默认"}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 分类检索优先级概览 + TMDB 开关 */}
          <div className="ui-panel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-medium text-ink">
                5 类作品检索源优先级
              </span>
              <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={lookupMeta.config.enrichTmdbTvEpisodes}
                  disabled={savingLookup}
                  onChange={() => void handleToggleTmdbEnrich()}
                  className="ui-checkbox"
                />
                <span>TMDB 剧集自动补全总集数</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
              {(["all", ...WORK_CATEGORIES] as Array<WorkCategory | "all">).map(
                (cat) => (
                  <div
                    key={cat}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-control bg-surface border border-line"
                  >
                    <span className="text-ink-secondary shrink-0">
                      {cat === "all" ? "全部分类" : getWorkCategoryLabel(cat)}
                    </span>
                    <span className="font-mono text-[11px] text-ink truncate">
                      {lookupMeta.config.categoryProviders[cat]
                        .map((p) => WORK_LOOKUP_PROVIDER_LABEL[p])
                        .join(" → ")}
                    </span>
                  </div>
                ),
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
            <span className="text-xs text-ink-muted">
              排序策略：含集数权重 {lookupMeta.config.ranking.hasEpisodesWeight} · 双图权重{" "}
              {lookupMeta.config.ranking.hasDualArtworkWeight} · 降权无关噪音
              {lookupMeta.config.ranking.demoteUnmatchedNoise ? "开启" : "关闭"}
            </span>
            <button
              type="button"
              disabled={savingLookup}
              onClick={() => void handleResetWorkLookup()}
              className="ui-btn-secondary ui-btn-sm shrink-0"
            >
              恢复默认检索配置
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
