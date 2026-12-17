import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Link2,
  Loader2,
  Moon,
  RotateCcw,
  Sun,
} from "lucide-react";
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Skeleton,
  toast,
} from "@/web/components/ui";
import { useTheme } from "@/web/hooks/useTheme";
import { cn } from "@/web/lib/utils";
import {
  downloadPosterBlob,
  renderRecapPoster,
  type RenderedRecapPoster,
} from "./recapShareCanvas";
import {
  buildRecapPosterFilename,
  buildRecapShareText,
  copyTextToClipboard,
  type RecapShareContext,
  type RecapShareTheme,
} from "./recapShareUtils";

export interface RecapShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shareContext: RecapShareContext | null;
}

type CopiedKind = "text" | "link" | null;

function toShareTheme(theme: string): RecapShareTheme {
  return theme === "dark" ? "dark" : "light";
}

/** 年度成绩单海报预览与导出弹窗 */
export function RecapShareDialog({
  open,
  onOpenChange,
  shareContext,
}: RecapShareDialogProps) {
  const { theme: siteTheme } = useTheme();
  const [posterTheme, setPosterTheme] = useState<RecapShareTheme>(() =>
    toShareTheme(siteTheme),
  );
  const [poster, setPoster] = useState<RenderedRecapPoster | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [copied, setCopied] = useState<CopiedKind>(null);

  const wasOpenRef = useRef(false);
  const renderSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  // 每次重新打开弹窗时默认同步当前站点主题
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setPosterTheme(toShareTheme(siteTheme));
      setRenderError(null);
    }
    wasOpenRef.current = open;
  }, [open, siteTheme]);

  // 清理复制反馈定时器
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // 按当前年份数据与所选海报主题生成 3:4 预览图（带竞态序号取消）
  useEffect(() => {
    if (!open || !shareContext) return;

    const seq = ++renderSeqRef.current;
    let cancelled = false;
    setRendering(true);
    setRenderError(null);

    renderRecapPoster({
      ctx: shareContext,
      theme: posterTheme,
    })
      .then((result) => {
        if (cancelled || seq !== renderSeqRef.current) return;
        setPoster(result);
        setRendering(false);
      })
      .catch(() => {
        if (cancelled || seq !== renderSeqRef.current) return;
        setRenderError("海报生成失败，请稍后重试。");
        setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, shareContext, posterTheme, retryTick]);

  // 切换年份或关闭后清理旧年份残留预览
  const year = shareContext?.data.year;
  useEffect(() => {
    setPoster(null);
    setRenderError(null);
  }, [year]);

  const markCopied = useCallback((kind: Exclude<CopiedKind, null>) => {
    setCopied(kind);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(null);
      copyTimerRef.current = null;
    }, 2000);
  }, []);

  const handleDownload = useCallback(() => {
    if (!poster || !shareContext) return;
    const filename = buildRecapPosterFilename(
      shareContext.data.year,
      posterTheme,
    );
    downloadPosterBlob(poster.blob, filename);
    toast.success("已开始保存高清年度海报");
  }, [poster, shareContext, posterTheme]);

  const handleCopyText = useCallback(async () => {
    if (!shareContext) return;
    const ok = await copyTextToClipboard(buildRecapShareText(shareContext));
    if (ok) {
      markCopied("text");
      toast.success("已复制年度分享文案");
    } else {
      toast.error("复制失败，请检查浏览器剪贴板权限");
    }
  }, [shareContext, markCopied]);

  const handleCopyLink = useCallback(async () => {
    if (!shareContext) return;
    const ok = await copyTextToClipboard(shareContext.shareUrl);
    if (ok) {
      markCopied("link");
      toast.success("已复制年度报告链接");
    } else {
      toast.error("复制失败，请手动复制地址栏链接");
    }
  }, [shareContext, markCopied]);

  if (!shareContext) return null;

  const displayYear = shareContext.data.year;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="2xl" className="max-w-[740px]">
        <DialogHeader>
          <DialogTitle>
            <span className="font-mono tabular-nums">{displayYear}</span>{" "}
            年度成绩单海报
          </DialogTitle>
          <DialogDescription>
            可切换亮/暗纸面风格并保存高清图片，或顺手复制分享文案与链接。
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="py-4 sm:py-5">
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_236px] gap-4 sm:gap-5 md:gap-6 items-start">
            {/* 左侧：9:16 海报预览舞台（高度受视口约束，避免主按钮掉出首屏） */}
            <div className="flex justify-center">
              <div
                className={cn(
                  "relative h-[min(48vh,360px)] md:h-[min(66vh,520px)] aspect-[9/16] max-w-full",
                  "overflow-hidden rounded-card border border-line bg-surface-muted/70 shadow-card",
                )}
              >
                {renderError ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 px-5 text-center">
                    <AlertCircle
                      className="size-5 text-status-danger"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <p className="text-xs text-ink-secondary leading-relaxed">
                      {renderError}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setRetryTick((n) => n + 1)}
                    >
                      <RotateCcw
                        className="size-3.5"
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                      <span>重新生成</span>
                    </Button>
                  </div>
                ) : poster ? (
                  <>
                    <img
                      src={poster.dataUrl}
                      alt={`${displayYear} 年度成绩单海报预览`}
                      className={cn(
                        "block h-full w-full object-contain transition-opacity duration-150",
                        rendering && "opacity-60",
                      )}
                    />
                    {rendering && (
                      <div
                        aria-live="polite"
                        className="absolute inset-0 flex items-center justify-center bg-canvas/35"
                      >
                        <span className="inline-flex items-center gap-1.5 rounded-pill border border-line bg-surface px-3 py-1 text-xs text-ink shadow-card">
                          <Loader2
                            className="size-3.5 animate-spin text-accent"
                            aria-hidden="true"
                          />
                          <span>正在切换风格…</span>
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <div
                    aria-label="正在生成海报预览"
                    className="flex h-full w-full flex-col justify-between p-5"
                  >
                    <div className="space-y-2.5">
                      <Skeleton className="h-3 w-20" />
                      <Skeleton className="h-7 w-40" />
                      <Skeleton className="h-3 w-32" />
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <Skeleton className="h-14 w-full rounded-control" />
                      <Skeleton className="h-14 w-full rounded-control" />
                      <Skeleton className="h-14 w-full rounded-control" />
                      <Skeleton className="h-14 w-full rounded-control" />
                    </div>
                    <div className="space-y-2">
                      <Skeleton className="h-2.5 w-full" />
                      <Skeleton className="h-2.5 w-4/5" />
                      <Skeleton className="h-2.5 w-2/3" />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 右侧：风格切换与导出操作区 */}
            <div className="flex flex-col gap-3.5 sm:gap-4 md:pt-1">
              {/* 暖纸亮色 / 夜读暗色 两段式切换 */}
              <div className="space-y-1.5">
                <span
                  id="recap-poster-theme-label"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  海报纸面风格
                </span>
                <div
                  role="radiogroup"
                  aria-labelledby="recap-poster-theme-label"
                  className="grid grid-cols-2 gap-1 rounded-control border border-line bg-surface-muted p-0.5"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={posterTheme === "light"}
                    onClick={() => setPosterTheme("light")}
                    className={cn(
                      "inline-flex h-8 items-center justify-center gap-1.5 rounded-[5px] px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer",
                      "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                      posterTheme === "light"
                        ? "bg-surface text-ink shadow-card"
                        : "text-ink-secondary hover:text-ink",
                    )}
                  >
                    <Sun
                      className="size-3.5 shrink-0"
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />
                    <span>暖纸亮色</span>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={posterTheme === "dark"}
                    onClick={() => setPosterTheme("dark")}
                    className={cn(
                      "inline-flex h-8 items-center justify-center gap-1.5 rounded-[5px] px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer",
                      "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                      posterTheme === "dark"
                        ? "bg-surface text-ink shadow-card"
                        : "text-ink-secondary hover:text-ink",
                    )}
                  >
                    <Moon
                      className="size-3.5 shrink-0"
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />
                    <span>夜读暗色</span>
                  </button>
                </div>
              </div>

              {/* 主操作：保存高清海报 */}
              <Button
                type="button"
                size="lg"
                className="w-full"
                disabled={rendering || !poster}
                onClick={handleDownload}
              >
                {rendering ? (
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Download
                    className="size-3.5"
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                )}
                <span>保存高清海报 (PNG)</span>
              </Button>

              {/* 辅助操作：复制文案 / 复制链接 */}
              <div className="pt-3 border-t border-line space-y-2">
                <div className="grid grid-cols-2 md:grid-cols-1 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={handleCopyText}
                  >
                    {copied === "text" ? (
                      <Check
                        className="size-3.5 text-accent"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    ) : (
                      <Copy
                        className="size-3.5"
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                    )}
                    <span>{copied === "text" ? "已复制" : "复制分享文案"}</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={handleCopyLink}
                  >
                    {copied === "link" ? (
                      <Check
                        className="size-3.5 text-accent"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    ) : (
                      <Link2
                        className="size-3.5"
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                    )}
                    <span>{copied === "link" ? "已复制" : "复制链接"}</span>
                  </Button>
                </div>

                <p className="hidden md:block pt-1 text-[11px] leading-relaxed text-ink-muted">
                  高清 9:16 竖版海报，适合发群或动态分享。
                </p>
              </div>
            </div>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
