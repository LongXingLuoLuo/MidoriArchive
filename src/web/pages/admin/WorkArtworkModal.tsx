import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Check, ImageOff, Loader2, Search, Trash2 } from "lucide-react";
import { resolveArtworkDisplayUrl } from "@/shared/mediaProxy";
import type {
  WorkArtworkLookupResult,
  WorkArtworkOption,
  WorkDto,
} from "@/shared/types";
import { lookupWorkArtwork, updateWork } from "@/web/api/admin";
import { Badge, Button, Input, Skeleton, toast } from "@/web/components/ui";
import { useInViewLoad } from "@/web/hooks/useInViewLoad";
import { cn } from "@/web/lib/utils";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import {
  WORK_ARTWORK_PROVIDER_LABEL,
  extractErrorMessage,
  getWorkCategoryLabel,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

interface WorkArtworkModalProps {
  work: WorkDto | null;
  onClose: () => void;
  onUpdated: (updated: WorkDto) => void;
}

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
  const { ref, shouldLoad } = useInViewLoad();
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
      onClick={onSelect}
      className={cn(
        "flex flex-col text-left rounded-control border overflow-hidden cursor-pointer transition-colors duration-150",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        failed && "opacity-60 cursor-not-allowed",
        isCurrent
          ? "border-accent bg-accent-soft/30"
          : "border-line bg-surface hover:border-line-strong",
      )}
    >
      <div
        ref={ref}
        className={cn(
          "relative w-full bg-surface-muted border-b border-line overflow-hidden",
          aspectClass,
        )}
      >
        {failed ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-center text-ink-muted">
            <ImageOff className="size-5 opacity-70" strokeWidth={1.75} aria-hidden="true" />
            <span className="text-xs">加载失败</span>
          </div>
        ) : shouldLoad ? (
          <img
            src={resolveArtworkDisplayUrl(option.url) ?? undefined}
            alt={option.label}
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : null}

        {isCurrent && !applying ? (
          <div className="pointer-events-none absolute right-2 bottom-2 z-10">
            <Badge variant="success" className="ui-poster-overlay">
              <Check className="size-3" strokeWidth={2.25} aria-hidden="true" />
              当前使用
            </Badge>
          </div>
        ) : null}

        {applying ? (
          <div className="absolute inset-0 z-20 ui-poster-overlay flex items-center justify-center">
            <Badge variant="accent">
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              应用中
            </Badge>
          </div>
        ) : null}
      </div>

      <div className="px-2.5 py-2 flex items-center justify-between gap-2 text-xs min-w-0">
        <span className="text-ink-secondary truncate" title={option.label}>
          {WORK_ARTWORK_PROVIDER_LABEL[option.provider]} · {option.label}
        </span>
        {resolution ? (
          <span className="font-mono tabular-nums text-ink-muted shrink-0">
            {resolution}
          </span>
        ) : null}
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

  // 折叠手动贴链接
  const [showManual, setShowManual] = useState(false);
  const [manualCoverUrl, setManualCoverUrl] = useState("");
  const [manualPosterUrl, setManualPosterUrl] = useState("");
  const [manualErrors, setManualErrors] = useState<{
    cover?: string;
    poster?: string;
  }>({});
  const [savingManual, setSavingManual] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const workId = work?.id ?? null;

  const fetchArtwork = useCallback(async (id: string, q?: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setLookupError(null);
    try {
      const data = await lookupWorkArtwork(id, q, controller.signal);
      setResult(data);
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) return;
      setLookupError(extractErrorMessage(err));
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!workId) return;
    setTab("landscape");
    setCustomQuery("");
    setResult(null);
    setLookupError(null);
    setShowManual(false);
    setManualErrors({});
    void fetchArtwork(workId);
    return () => {
      const active = abortRef.current;
      abortRef.current = null;
      active?.abort();
      setLoading(false);
    };
  }, [workId, fetchArtwork]);

  useEffect(() => {
    if (!work) return;
    setManualCoverUrl(work.coverUrl ?? "");
    setManualPosterUrl(work.posterUrl ?? "");
  }, [work]);

  const handleResearch = (e: FormEvent) => {
    e.preventDefault();
    if (!work) return;
    void fetchArtwork(work.id, customQuery.trim() || undefined);
  };

  const handleSelectOption = async (option: WorkArtworkOption) => {
    if (!work || applyingUrl || clearingSlot || savingManual) return;
    const isLandscape = tab === "landscape";
    const currentUrl = isLandscape ? work.coverUrl : work.posterUrl;
    if (currentUrl === option.url) return;

    setApplyingUrl(option.url);
    try {
      const updated = await updateWork(
        work.id,
        isLandscape ? { coverUrl: option.url } : { posterUrl: option.url },
      );
      onUpdated(updated);
      toast.success(
        isLandscape
          ? `已切换 16:9 横图（${WORK_ARTWORK_PROVIDER_LABEL[option.provider]}）`
          : `已切换 2:3 竖图（${WORK_ARTWORK_PROVIDER_LABEL[option.provider]}）`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setApplyingUrl(null);
    }
  };

  const handleClearSlot = async (slot: "landscape" | "portrait") => {
    if (!work || applyingUrl || clearingSlot || savingManual) return;
    setClearingSlot(slot);
    try {
      const updated = await updateWork(
        work.id,
        slot === "landscape" ? { coverUrl: null } : { posterUrl: null },
      );
      onUpdated(updated);
      toast.success(slot === "landscape" ? "已清空 16:9 横图" : "已清空 2:3 竖图");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setClearingSlot(null);
    }
  };

  const handleSaveManual = async (e: FormEvent) => {
    e.preventDefault();
    if (!work) return;
    const nextCover = manualCoverUrl.trim();
    const nextPoster = manualPosterUrl.trim();
    const errors: { cover?: string; poster?: string } = {};

    if (
      nextCover &&
      !/^https?:\/\//i.test(nextCover) &&
      !nextCover.startsWith("/")
    ) {
      errors.cover = "横图 URL 需为 http(s) 链接或站内相对路径";
    }
    if (
      nextPoster &&
      !/^https?:\/\//i.test(nextPoster) &&
      !nextPoster.startsWith("/")
    ) {
      errors.poster = "竖图 URL 需为 http(s) 链接或站内相对路径";
    }

    if (Object.keys(errors).length > 0) {
      setManualErrors(errors);
      return;
    }

    setManualErrors({});
    setSavingManual(true);
    try {
      const updated = await updateWork(work.id, {
        coverUrl: nextCover || null,
        posterUrl: nextPoster || null,
      });
      onUpdated(updated);
      setShowManual(false);
      toast.success("已保存手动图片链接");
    } catch (err) {
      toast.error(extractErrorMessage(err));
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
      subtitle="点选候选图立即生效，自动按作品名与别名跨源检索并过滤重复图片。"
      size="lg"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="link"
            size="sm"
            disabled={isBusy}
            onClick={() => setShowManual((prev) => !prev)}
            className="text-xs text-ink-muted hover:text-accent"
          >
            {showManual ? "收起手动贴链接" : "手动贴图片链接"}
          </Button>
          <Button variant="outline" disabled={isBusy} onClick={onClose}>
            完成关闭
          </Button>
        </div>
      }
    >
      {work ? (
        <div className="space-y-4">
          {/* 当前横竖双图预览 */}
          <div className="rounded-control border border-line bg-surface-muted p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-ink">
                    16:9 横图
                  </span>
                  <Badge variant={work.coverUrl ? "success" : "default"}>
                    {work.coverUrl ? "已设置" : "未设置"}
                  </Badge>
                </div>
                <p className="text-xs text-ink-muted">
                  缺横图时自动用竖图虚化兜底。
                </p>
                {work.coverUrl ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => void handleClearSlot("landscape")}
                    className="h-7 px-2 text-status-danger hover:text-status-danger"
                  >
                    {clearingSlot === "landscape" ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    清空横图
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-3 min-w-0 sm:border-l sm:border-line sm:pl-3.5">
              <WorkPosterThumb
                orientation="portrait"
                posterUrl={work.posterUrl}
                coverUrl={work.coverUrl}
                title={work.title}
                categoryLabel="未设竖图"
                size="md"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-ink">
                    2:3 竖图
                  </span>
                  <Badge variant={work.posterUrl ? "success" : "default"}>
                    {work.posterUrl ? "已设置" : "未设置"}
                  </Badge>
                </div>
                <p className="text-xs text-ink-muted">用于详情竖版海报展示，未设竖图时自动用横图居中裁切兜底。</p>
                {work.posterUrl ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => void handleClearSlot("portrait")}
                    className="h-7 px-2 text-status-danger hover:text-status-danger"
                  >
                    {clearingSlot === "portrait" ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    清空竖图
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          {/* 折叠手动贴图 */}
          {showManual ? (
            <form
              onSubmit={handleSaveManual}
              className="rounded-control border border-line-accent bg-surface-muted/60 p-3.5 space-y-3"
              noValidate
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="artwork-manual-cover"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    16:9 横图 URL（选填）
                  </label>
                  <Input
                    id="artwork-manual-cover"
                    type="url"
                    placeholder="https://..."
                    aria-invalid={Boolean(manualErrors.cover)}
                    value={manualCoverUrl}
                    onChange={(e) => {
                      setManualCoverUrl(e.target.value);
                      if (manualErrors.cover) {
                        setManualErrors((prev) => ({ ...prev, cover: undefined }));
                      }
                    }}
                    className="font-mono text-xs"
                  />
                  {manualErrors.cover ? (
                    <p className="text-xs text-status-danger">{manualErrors.cover}</p>
                  ) : null}
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="artwork-manual-poster"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    2:3 竖图 URL（选填）
                  </label>
                  <Input
                    id="artwork-manual-poster"
                    type="url"
                    placeholder="https://..."
                    aria-invalid={Boolean(manualErrors.poster)}
                    value={manualPosterUrl}
                    onChange={(e) => {
                      setManualPosterUrl(e.target.value);
                      if (manualErrors.poster) {
                        setManualErrors((prev) => ({
                          ...prev,
                          poster: undefined,
                        }));
                      }
                    }}
                    className="font-mono text-xs"
                  />
                  {manualErrors.poster ? (
                    <p className="text-xs text-status-danger">
                      {manualErrors.poster}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={savingManual}
                  onClick={() => setShowManual(false)}
                >
                  取消
                </Button>
                <Button type="submit" size="sm" disabled={savingManual}>
                  {savingManual ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  保存手动链接
                </Button>
              </div>
            </form>
          ) : null}

          {/* 改词重新搜图栏 */}
          <form
            onSubmit={handleResearch}
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <div className="relative flex-1 min-w-0">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="自定义关键词重新搜图"
                value={customQuery}
                onChange={(e) => setCustomQuery(e.target.value)}
                placeholder="默认按作品名检索，可输入英文/日文原名重搜..."
                className="pl-9"
              />
            </div>
            <Button
              type="submit"
              variant="outline"
              disabled={loading}
              className="shrink-0"
            >
              {loading ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="size-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              重新搜图
            </Button>
          </form>

          {result && !result.tmdbConfigured ? (
            <p className="text-xs text-status-warn">
              当前未配置 TMDB Token，已从 Steam / AniList / Bangumi 拉取候选图。
            </p>
          ) : null}

          {result && result.warnings.length > 0 ? (
            <div className="space-y-0.5 text-xs text-status-warn">
              {result.warnings.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
          ) : null}

          {/* 横竖选图墙 */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="候选图方向切换"
                className="inline-flex items-center gap-1 rounded-control border border-line bg-surface-muted p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "landscape"}
                  onClick={() => setTab("landscape")}
                  className={cn(
                    "px-3 py-1 text-xs rounded-control cursor-pointer transition-colors tabular-nums",
                    tab === "landscape"
                      ? "bg-surface text-ink font-medium shadow-card"
                      : "text-ink-secondary hover:text-ink",
                  )}
                >
                  横图 16:9（{landscapes.length}）
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "portrait"}
                  onClick={() => setTab("portrait")}
                  className={cn(
                    "px-3 py-1 text-xs rounded-control cursor-pointer transition-colors tabular-nums",
                    tab === "portrait"
                      ? "bg-surface text-ink font-medium shadow-card"
                      : "text-ink-secondary hover:text-ink",
                  )}
                >
                  竖图 2:3（{portraits.length}）
                </button>
              </div>

              <span className="text-xs text-ink-muted">
                {getWorkCategoryLabel(work.category)} · 点击图片即刻替换
              </span>
            </div>

            {loading ? (
              <div
                className={
                  tab === "landscape"
                    ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
                    : "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3"
                }
              >
                {Array.from({ length: 6 }).map((_, idx) => (
                  <Skeleton
                    key={idx}
                    className={
                      tab === "landscape"
                        ? "w-full aspect-video"
                        : "w-full aspect-[2/3]"
                    }
                  />
                ))}
              </div>
            ) : lookupError ? (
              <div className="rounded-control border border-line bg-surface-muted/60 p-8 text-center space-y-3">
                <p className="text-sm text-ink-secondary">{lookupError}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void fetchArtwork(work.id, customQuery.trim() || undefined)
                  }
                >
                  重试
                </Button>
              </div>
            ) : activeOptions.length === 0 ? (
              <div className="rounded-control border border-line bg-surface-muted/60 p-8 text-center space-y-1.5">
                <p className="text-sm font-medium text-ink">
                  暂无{tab === "landscape" ? " 16:9 横图" : " 2:3 竖图"}候选
                </p>
                <p className="text-xs text-ink-muted">
                  可尝试输入英文或日文原名重搜，或手动贴入图片链接。
                </p>
                {tab === "landscape" && portraits.length > 0 ? (
                  <Button variant="outline" size="sm" onClick={() => setTab("portrait")}>
                    查看 {portraits.length} 张 2:3 竖图候选
                  </Button>
                ) : tab === "portrait" && landscapes.length > 0 ? (
                  <Button variant="outline" size="sm" onClick={() => setTab("landscape")}>
                    查看 {landscapes.length} 张 16:9 横图候选
                  </Button>
                ) : null}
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
      ) : null}
    </AdminModal>
  );
}
