import {
  AlertCircle,
  ArrowUpRight,
  Film,
  MessageSquarePlus,
  RotateCcw,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { getWorkStatusLabel, siteConfig } from "@/config/site.config";
import { CLIPS_ENABLED } from "@/shared/features";
import { resolveArtworkDisplayUrl } from "@/shared/mediaProxy";
import { isGameCategory, type PublicWorkDetailDto } from "@/shared/types";
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Skeleton,
} from "@/web/components/ui";
import { FeedbackDialog } from "./FeedbackDialog";
import { RecordingCardSkeleton } from "./RecordingCard";
import { FavoriteWorkButton } from "./FavoriteWorkButton";
import type { WorkCardData } from "./WorkCard";
import {
  getWorkDetailStatusBadgeVariant,
  WorkDetailHeaderSummary,
  WorkDetailStreamsAndClips,
  type WorkDetailTab,
} from "./WorkDetailSections";

export interface WorkDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: PublicWorkDetailDto | null;
  previewWork?: Pick<
    WorkCardData,
    "slug" | "title" | "category" | "status" | "isCommentary"
  > | null;
  loading?: boolean;
  notFound?: boolean;
  error?: string | null;
  onRetry?: () => void;
  returnTo?: string;
  defaultTab?: WorkDetailTab;
  headerActions?: ReactNode;
  headerSummaryActions?: ReactNode;
  onEditStream?: (streamId: string) => void;
}

function WorkDetailDialogSkeleton() {
  return (
    <div aria-label="正在加载作品详情" className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-4 sm:gap-5 items-start pb-5 border-b border-line">
        <Skeleton className="w-full aspect-video rounded-control" />
        <div className="min-w-0 space-y-2.5 pt-0.5">
          <Skeleton className="h-3.5 w-44 max-w-full" />
          <div className="space-y-2 max-w-md">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3.5 w-9" />
            </div>
            <Skeleton className="h-2 w-full rounded-pill" />
            <Skeleton className="h-3.5 w-52 max-w-full" />
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-3.5 w-10" />
          </div>
          <Skeleton className="h-7 w-28 rounded-md" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <RecordingCardSkeleton layout="horizontal" count={4} />
        </div>
      </div>
    </div>
  );
}

export function WorkDetailDialog({
  open,
  onOpenChange,
  detail,
  previewWork = null,
  loading = false,
  notFound = false,
  error = null,
  onRetry,
  returnTo,
  defaultTab,
  headerActions,
  headerSummaryActions,
  onEditStream,
}: WorkDetailDialogProps) {
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  useEffect(() => {
    if (!open) setFeedbackOpen(false);
  }, [open]);

  const activeDetail = !loading && !error && !notFound ? detail : null;
  const headerWork =
    activeDetail?.work ?? (!notFound ? (previewWork ?? null) : null);

  const headerCategoryLabel = headerWork
    ? siteConfig.workCategories[headerWork.category].label
    : null;
  const headerStatusLabel = headerWork
    ? getWorkStatusLabel(headerWork.status, headerWork.category)
    : null;
  const headerStatusVariant = headerWork
    ? getWorkDetailStatusBadgeVariant(headerWork.status)
    : null;

  const backdropCoverUrl = resolveArtworkDisplayUrl(
    activeDetail?.work.coverUrl?.trim() ||
      activeDetail?.work.posterUrl?.trim() ||
      null,
  );

  const descriptionText = loading
    ? "正在读取作品详情与录播清单"
    : error
      ? "作品详情加载失败"
      : notFound || !activeDetail
        ? "未找到该作品档案"
        : `${activeDetail.work.title}的作品详情与${
            isGameCategory(activeDetail.work.category) ? "游玩记录" : "录播清单"
          }`;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent size="3xl" align="top">
          {backdropCoverUrl ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-0 h-52 sm:h-60 overflow-hidden select-none"
              style={{
                maskImage:
                  "linear-gradient(to bottom, black 0%, black 32%, transparent 100%)",
                WebkitMaskImage:
                  "linear-gradient(to bottom, black 0%, black 32%, transparent 100%)",
              }}
            >
              <img
                src={backdropCoverUrl}
                alt=""
                referrerPolicy="no-referrer"
                decoding="async"
                className="h-full w-full object-cover object-center opacity-[0.12] blur-2xl scale-110"
              />
            </div>
          ) : null}
          <DialogHeader className="relative z-10 bg-transparent pr-12 sm:pr-14">
            {headerWork ? (
              <div className="flex items-start justify-between gap-3 min-w-0">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {headerCategoryLabel && (
                      <Badge variant="default">{headerCategoryLabel}</Badge>
                    )}
                    {!isGameCategory(headerWork.category) && headerWork.isCommentary && (
                      <Badge variant="accent">解说</Badge>
                    )}
                    {headerStatusLabel && headerStatusVariant && (
                      <Badge variant={headerStatusVariant}>
                        {headerStatusLabel}
                      </Badge>
                    )}
                  </div>
                  <DialogTitle className="text-base sm:text-[17px] leading-snug break-words">
                    {headerWork.title}
                  </DialogTitle>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {headerActions}
                  {activeDetail?.work && (
                    <>
                      <FavoriteWorkButton
                        workId={activeDetail.work.id}
                        title={activeDetail.work.title}
                        variant="button"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setFeedbackOpen(true)}
                        aria-label={`纠错或补充作品资料：${activeDetail.work.title}`}
                        title="纠错 / 补充"
                        className="h-8 sm:h-7 px-2 sm:px-2.5 gap-1.5 text-ink-secondary hover:text-ink shrink-0"
                      >
                        <MessageSquarePlus
                          className="size-3.5 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span className="hidden sm:inline">纠错 / 补充</span>
                      </Button>
                    </>
                  )}
                  {headerWork.slug && (
                    <Button
                      asChild
                      variant="ghost"
                      size="sm"
                      className="shrink-0 h-8 min-w-8 sm:h-7 sm:min-w-0 px-2 sm:px-2.5 text-ink-secondary hover:text-ink"
                    >
                      <Link
                        to={`/works/${encodeURIComponent(headerWork.slug)}`}
                        state={returnTo ? { returnTo } : undefined}
                        aria-label={`在独立页面打开：${headerWork.title}`}
                        title="在独立页面打开"
                      >
                        <span className="hidden sm:inline">独立页</span>
                        <ArrowUpRight
                          className="size-3.5"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <DialogTitle>作品详情</DialogTitle>
            )}
            <DialogDescription className="sr-only">
              {descriptionText}
            </DialogDescription>
          </DialogHeader>

          <DialogBody
            className={
              CLIPS_ENABLED
                ? "relative z-10 space-y-6 [scrollbar-gutter:stable]"
                : "relative z-10 space-y-5 [scrollbar-gutter:stable]"
            }
          >
            {loading ? (
              <WorkDetailDialogSkeleton />
            ) : error ? (
              <div
                role="alert"
                className="py-10 text-center flex flex-col items-center gap-3"
              >
                <AlertCircle
                  className="size-5 text-status-danger"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <p className="text-sm text-ink-secondary">{error}</p>
                {onRetry && (
                  <Button variant="outline" size="sm" onClick={onRetry}>
                    <RotateCcw
                      className="size-4"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>重试</span>
                  </Button>
                )}
              </div>
            ) : notFound || !activeDetail ? (
              <div className="py-10 text-center flex flex-col items-center gap-2.5">
                <Film
                  className="size-5 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <p className="text-sm text-ink-secondary">未找到该作品档案。</p>
              </div>
            ) : (
              <>
                <WorkDetailHeaderSummary
                  work={activeDetail.work}
                  clipCount={CLIPS_ENABLED ? activeDetail.clips.length : undefined}
                  variant="dialog"
                  editControls={headerSummaryActions}
                />
                <WorkDetailStreamsAndClips
                  detail={activeDetail}
                  headingLevel="h3"
                  variant="dialog"
                  defaultTab={CLIPS_ENABLED ? defaultTab : "streams"}
                  standaloneHref={`/works/${encodeURIComponent(activeDetail.work.slug)}`}
                  returnTo={returnTo}
                  onEditStream={onEditStream}
                />
              </>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>

      {activeDetail && (
        <FeedbackDialog
          open={feedbackOpen}
          onOpenChange={setFeedbackOpen}
          context={{ kind: "work", detail: activeDetail }}
        />
      )}
    </>
  );
}
