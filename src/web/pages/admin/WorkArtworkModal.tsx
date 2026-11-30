import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  WorkArtworkLookupResult,
  WorkArtworkOption,
  WorkArtworkProvider,
  WorkDto,
} from "@/shared/types";
import { lookupWorkArtwork, updateWork } from "@/web/api/admin";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import {
  extractErrorMessage,
  getWorkCategoryLabel,
} from "@/web/pages/admin/adminUtils";

interface WorkArtworkModalProps {
  work: WorkDto | null;
  onClose: () => void;
  onUpdated: (updated: WorkDto) => void;
}

const ARTWORK_PROVIDER_LABEL: Record<WorkArtworkProvider, string> = {
  tmdb: "TMDB",
  steam: "Steam",
  anilist: "AniList",
  bangumi: "Bangumi",
};

function ArtworkOptionCard({
  option,
  orientation,
  isCurrent,
  applying,
  disabled,
  onSelect,
}: {
  option: WorkArtworkOption;
  orientation: "landscape" | "portrait";
  isCurrent: boolean;
  applying: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const aspectClass =
    orientation === "portrait" ? "aspect-[2/3]" : "aspect-video";
  const resolution =
    option.width !== null && option.height !== null
      ? `${option.width}×${option.height}`
      : null;

  return (
    <button
      type="button"
      disabled={disabled || failed}
      data-selected={isCurrent}
      data-disabled={failed}
      onClick={onSelect}
      className="ui-source-selectable flex flex-col text-left cursor-pointer ui-focus-ring overflow-hidden"
    >
      <div
        className={`relative w-full ${aspectClass} bg-surface-muted border-b border-line overflow-hidden`}
      >
        {failed ? (
          <div className="h-full w-full flex items-center justify-center text-xs text-ink-muted px-2 text-center">
            预览加载失败
          </div>
        ) : (
          <img
            src={option.url}
            alt={option.label}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover"
          />
        )}

        <div className="absolute top-2 left-2 z-10">
          <span className="ui-badge ui-poster-overlay">
            {ARTWORK_PROVIDER_LABEL[option.provider]}
          </span>
        </div>

        {isCurrent && (
          <div className="absolute top-2 right-2 z-10">
            <span className="ui-badge ui-badge-ok ui-poster-overlay">
              当前使用
            </span>
          </div>
        )}

        {applying && (
          <div className="absolute inset-0 z-20 ui-poster-overlay flex items-center justify-center">
            <span className="ui-badge ui-badge-accent">应用中...</span>
          </div>
        )}
      </div>

      <div className="px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] min-w-0">
        <span className="text-ink-secondary truncate" title={option.label}>
          {option.label}
        </span>
        {resolution && (
          <span className="font-mono text-ink-muted shrink-0">
            {resolution}
          </span>
        )}
      </div>
    </button>
  );
}

export function WorkArtworkModal({
  work,
  onClose,
  onUpdated,
}: WorkArtworkModalProps) {
  const [tab, setTab] = useState<"landscape" | "portrait">("landscape");
  const [customQuery, setCustomQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [result, setResult] = useState<WorkArtworkLookupResult | null>(null);

  const [applyingUrl, setApplyingUrl] = useState<string | null>(null);
  const [clearingSlot, setClearingSlot] = useState<
    "landscape" | "portrait" | null
  >(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // 底部淡色折叠手动贴链接
  const [showManual, setShowManual] = useState(false);
  const [manualCoverUrl, setManualCoverUrl] = useState("");
  const [manualPosterUrl, setManualPosterUrl] = useState("");
  const [savingManual, setSavingManual] = useState(false);

  const workId = work?.id ?? null;

  const fetchArtwork = useCallback(async (id: string, q?: string) => {
    setLoading(true);
    setLookupError(null);
    try {
      const data = await lookupWorkArtwork(id, q);
      setResult(data);
    } catch (err) {
      setLookupError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!workId) return;
    setTab("landscape");
    setCustomQuery("");
    setResult(null);
    setLookupError(null);
    setActionNotice(null);
    setActionError(null);
    setShowManual(false);
    void fetchArtwork(workId);
  }, [workId, fetchArtwork]);

  useEffect(() => {
    if (!work) return;
    setManualCoverUrl(work.coverUrl ?? "");
    setManualPosterUrl(work.posterUrl ?? "");
  }, [work]);

  const handleResearch = (e: FormEvent) => {
    e.preventDefault();
    if (!work) return;
    setActionNotice(null);
    void fetchArtwork(work.id, customQuery.trim() || undefined);
  };

  const handleSelectOption = async (option: WorkArtworkOption) => {
    if (!work || applyingUrl || clearingSlot || savingManual) return;
    const isLandscape = tab === "landscape";
    const currentUrl = isLandscape ? work.coverUrl : work.posterUrl;
    if (currentUrl === option.url) return;

    setApplyingUrl(option.url);
    setActionError(null);
    setActionNotice(null);
    try {
      const updated = await updateWork(
        work.id,
        isLandscape ? { coverUrl: option.url } : { posterUrl: option.url },
      );
      onUpdated(updated);
      setActionNotice(
        isLandscape
          ? `已切换 16:9 横图（${ARTWORK_PROVIDER_LABEL[option.provider]}）。`
          : `已切换 2:3 竖图（${ARTWORK_PROVIDER_LABEL[option.provider]}）。`,
      );
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      setApplyingUrl(null);
    }
  };

  const handleClearSlot = async (slot: "landscape" | "portrait") => {
    if (!work || applyingUrl || clearingSlot || savingManual) return;
    setClearingSlot(slot);
    setActionError(null);
    setActionNotice(null);
    try {
      const updated = await updateWork(
        work.id,
        slot === "landscape" ? { coverUrl: null } : { posterUrl: null },
      );
      onUpdated(updated);
      setActionNotice(
        slot === "landscape" ? "已清空 16:9 横图。" : "已清空 2:3 竖图。",
      );
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      setClearingSlot(null);
    }
  };

  const handleSaveManual = async (e: FormEvent) => {
    e.preventDefault();
    if (!work) return;
    const nextCover = manualCoverUrl.trim();
    const nextPoster = manualPosterUrl.trim();

    if (
      nextCover &&
      !/^https?:\/\//i.test(nextCover) &&
      !nextCover.startsWith("/")
    ) {
      setActionError("横图 URL 需为 http(s) 链接或站内相对路径");
      return;
    }
    if (
      nextPoster &&
      !/^https?:\/\//i.test(nextPoster) &&
      !nextPoster.startsWith("/")
    ) {
      setActionError("竖图 URL 需为 http(s) 链接或站内相对路径");
      return;
    }

    setSavingManual(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const updated = await updateWork(work.id, {
        coverUrl: nextCover || null,
        posterUrl: nextPoster || null,
      });
      onUpdated(updated);
      setActionNotice("已保存手动图片链接。");
      setShowManual(false);
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      setSavingManual(false);
    }
  };

  const landscapes = result?.landscapes ?? [];
  const portraits = result?.portraits ?? [];
  const activeOptions = tab === "landscape" ? landscapes : portraits;
  const isBusy = Boolean(applyingUrl || clearingSlot || savingManual);

  return (
    <AdminModal
      open={Boolean(work)}
      onClose={isBusy ? () => {} : onClose}
      title={work ? `更换作品图 · 《${work.title}》` : "更换作品图"}
      subtitle="点选任意候选图立即生效，支持分别维护 16:9 横图与 2:3 竖版海报，不改动作品文字元数据。"
      size="lg"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setShowManual((prev) => !prev)}
            className="text-xs text-ink-muted hover:text-accent underline cursor-pointer"
          >
            {showManual ? "收起手动贴图链接" : "手动贴图片链接"}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="ui-btn-secondary"
          >
            完成关闭
          </button>
        </div>
      }
    >
      {work && (
        <div className="space-y-4">
          {/* 顶部：当前横竖双图实时对比预览条 */}
          <div className="ui-panel p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* 当前 16:9 横图 */}
            <div className="flex items-center gap-3 min-w-0">
              <WorkPosterThumb
                orientation="landscape"
                coverUrl={work.coverUrl}
                posterUrl={null}
                title={work.title}
                categoryLabel="未设横图"
                size="md"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-ink">
                    16:9 横图
                  </span>
                  <span
                    className={
                      work.coverUrl ? "ui-badge ui-badge-ok" : "ui-badge"
                    }
                  >
                    {work.coverUrl ? "已设置" : "未设置"}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted leading-relaxed">
                  用于横版作品卡与横幅；留空时自动用竖图虚化兜底。
                </p>
                {work.coverUrl && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleClearSlot("landscape")}
                    className="text-xs text-status-danger hover:underline cursor-pointer"
                  >
                    {clearingSlot === "landscape" ? "清空中..." : "清空横图"}
                  </button>
                )}
              </div>
            </div>

            {/* 当前 2:3 竖图 */}
            <div className="flex items-center gap-3 min-w-0 sm:border-l sm:border-line sm:pl-3.5">
              <WorkPosterThumb
                orientation="portrait"
                posterUrl={work.posterUrl}
                coverUrl={null}
                title={work.title}
                categoryLabel="未设竖图"
                size="md"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-ink">
                    2:3 竖图
                  </span>
                  <span
                    className={
                      work.posterUrl ? "ui-badge ui-badge-ok" : "ui-badge"
                    }
                  >
                    {work.posterUrl ? "已设置" : "未设置"}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted leading-relaxed">
                  用于详情竖版海报与未来竖版视图，原图零裁切。
                </p>
                {work.posterUrl && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleClearSlot("portrait")}
                    className="text-xs text-status-danger hover:underline cursor-pointer"
                  >
                    {clearingSlot === "portrait" ? "清空中..." : "清空竖图"}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 折叠区：手动贴图片链接 */}
          {showManual && (
            <form
              onSubmit={handleSaveManual}
              className="ui-panel p-3.5 space-y-3 border-line-accent"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="artwork-manual-cover" className="ui-label">
                    16:9 横图 URL（选填）
                  </label>
                  <input
                    id="artwork-manual-cover"
                    type="url"
                    placeholder="https://..."
                    value={manualCoverUrl}
                    onChange={(e) => setManualCoverUrl(e.target.value)}
                    className="ui-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="artwork-manual-poster" className="ui-label">
                    2:3 竖图 URL（选填）
                  </label>
                  <input
                    id="artwork-manual-poster"
                    type="url"
                    placeholder="https://..."
                    value={manualPosterUrl}
                    onChange={(e) => setManualPosterUrl(e.target.value)}
                    className="ui-input font-mono text-xs"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingManual}
                  onClick={() => setShowManual(false)}
                  className="ui-btn-ghost ui-btn-sm"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={savingManual}
                  className="ui-btn-primary ui-btn-sm"
                >
                  {savingManual ? "保存中..." : "保存手动链接"}
                </button>
              </div>
            </form>
          )}

          {/* 可改词重新搜图栏 */}
          <form
            onSubmit={handleResearch}
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <div className="flex-1 min-w-0">
              <label htmlFor="artwork-research-q" className="sr-only">
                自定义关键词重新搜图
              </label>
              <input
                id="artwork-research-q"
                type="search"
                value={customQuery}
                onChange={(e) => setCustomQuery(e.target.value)}
                placeholder="按当前作品名自动检索，可输入英文/日文原名重搜"
                className="ui-input"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="ui-btn-secondary shrink-0"
            >
              {loading ? "搜图中..." : "重新搜图"}
            </button>
          </form>

          {/* 操作提示与非阻断告警 */}
          {actionNotice && (
            <div
              role="status"
              className="ui-alert-ok text-xs flex items-center justify-between gap-2"
            >
              <span>{actionNotice}</span>
              <button
                type="button"
                onClick={() => setActionNotice(null)}
                className="underline cursor-pointer shrink-0"
              >
                关闭
              </button>
            </div>
          )}

          {(actionError || lookupError) && (
            <div role="alert" className="ui-alert-danger text-xs">
              {actionError ?? lookupError}
            </div>
          )}

          {result && !result.tmdbConfigured && (
            <div className="ui-alert-warn text-xs">
              当前环境未配置 TMDB Token，已自动从 Steam / AniList / Bangumi 拉取候选图。
            </div>
          )}

          {result && result.warnings.length > 0 && (
            <div className="ui-alert-warn text-xs space-y-0.5">
              {result.warnings.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
          )}

          {/* 双页签选图墙 */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="候选图方向切换"
                className="inline-flex flex-wrap items-center gap-1 rounded-control border border-line bg-surface-muted p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "landscape"}
                  onClick={() => setTab("landscape")}
                  className={[
                    "px-3 py-1.5 text-xs rounded-control cursor-pointer transition-colors ui-focus-ring",
                    tab === "landscape"
                      ? "bg-surface text-ink font-medium shadow-card"
                      : "text-ink-secondary hover:text-ink",
                  ].join(" ")}
                >
                  横图 16:9（{landscapes.length}）
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "portrait"}
                  onClick={() => setTab("portrait")}
                  className={[
                    "px-3 py-1.5 text-xs rounded-control cursor-pointer transition-colors ui-focus-ring",
                    tab === "portrait"
                      ? "bg-surface text-ink font-medium shadow-card"
                      : "text-ink-secondary hover:text-ink",
                  ].join(" ")}
                >
                  竖图 2:3（{portraits.length}）
                </button>
              </div>

              <span className="text-[11px] text-ink-muted">
                当前分类：{getWorkCategoryLabel(work.category)} · 点击图片即刻替换
              </span>
            </div>

            {loading ? (
              <div className="ui-panel p-8 text-center text-sm text-ink-muted">
                正在从多数据源检索高清候选图...
              </div>
            ) : activeOptions.length === 0 ? (
              <div className="ui-panel p-8 text-center space-y-2">
                <p className="text-sm font-medium text-ink">
                  暂无{tab === "landscape" ? " 16:9 横图" : " 2:3 竖图"}候选
                </p>
                <p className="text-xs text-ink-muted">
                  可尝试在上方输入英文或日文原名重新搜图，或点击左下角「手动贴图片链接」。
                </p>
              </div>
            ) : (
              <div
                className={
                  tab === "landscape"
                    ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[44vh] overflow-y-auto pr-1"
                    : "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 max-h-[44vh] overflow-y-auto pr-1"
                }
              >
                {activeOptions.map((option) => {
                  const currentUrl =
                    tab === "landscape" ? work.coverUrl : work.posterUrl;
                  return (
                    <ArtworkOptionCard
                      key={`${tab}-${option.provider}-${option.url}`}
                      option={option}
                      orientation={tab}
                      isCurrent={currentUrl === option.url}
                      applying={applyingUrl === option.url}
                      disabled={isBusy}
                      onSelect={() => void handleSelectOption(option)}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </AdminModal>
  );
}
