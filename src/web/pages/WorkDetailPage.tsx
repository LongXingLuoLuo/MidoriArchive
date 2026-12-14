import { useState } from "react";
import { ArrowLeft, Film, MessageSquarePlus } from "lucide-react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { CLIPS_ENABLED } from "@/shared/features";
import { isGameCategory } from "@/shared/types";
import {
  FavoriteWorkButton,
  FeedbackDialog,
  RecordingCardSkeleton,
  WorkDetailHeaderSummary,
  WorkDetailStreamsAndClips,
  type WorkDetailTab,
} from "@/web/components/domain";
import { StateView } from "@/web/components/domain/StateView";
import { Button, Skeleton } from "@/web/components/ui";
import { usePublicWorkDetail } from "@/web/hooks/usePublicWorkDetail";
import { useAdminEditMode } from "@/web/contexts/AdminHeaderContext";
import { useFrontendWorkEditors, WorkEditMenu, WorkQuickControls } from "@/web/components/admin/FrontendWorkEditTools";

function WorkDetailSkeleton() {
  return (
    <div aria-label="正在加载作品详情" className="space-y-6">
      <Skeleton className="h-5 w-24" />
      <div className="grid grid-cols-1 md:grid-cols-[248px_1fr] lg:grid-cols-[276px_1fr] gap-5 sm:gap-6 items-start md:items-center pb-6 border-b border-line">
        <Skeleton className="w-full aspect-video rounded-control" />
        <div className="space-y-3">
          <Skeleton className="h-7 w-2/3" />
          <div className="flex gap-2">
            <Skeleton className="h-5 w-16 rounded-pill" />
            <Skeleton className="h-5 w-16 rounded-pill" />
          </div>
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-2 w-full max-w-md rounded-pill" />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
        <RecordingCardSkeleton layout="vertical" count={8} />
      </div>
    </div>
  );
}

export function WorkDetailPage() {
  const { slug = "" } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const { detail, loading, notFound, error, retry, patchWork } = usePublicWorkDetail(slug || null);
  const { canEdit, editMode } = useAdminEditMode();
  const editors = useFrontendWorkEditors({ onWorkUpdated: patchWork, onStructuralChange: retry });
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const defaultTab: WorkDetailTab =
    CLIPS_ENABLED && searchParams.get("tab") === "clips" ? "clips" : "streams";

  if (loading) {
    return (
      <><div className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-7 min-w-0">
        <WorkDetailSkeleton />
      </div>{editors.hosts}</>
    );
  }

  if (!slug || notFound) {
    return (
      <><div className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-7 min-w-0">
        <StateView
          variant="empty"
          icon={<Film className="size-5 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />}
          message="未找到该作品档案。"
          action={
            <Button asChild variant="outline" size="sm">
              <Link to="/watch">
                <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
                <span>返回影音库</span>
              </Link>
            </Button>
          }
          className="py-16"
        />
      </div>{editors.hosts}</>
    );
  }

  if (error || !detail) {
    return (
      <><div className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-7 min-w-0">
        <StateView
          variant="error"
          message={error ?? "作品详情加载失败，请稍后重试。"}
          onRetry={retry}
          className="py-16"
        />
      </div>{editors.hosts}</>
    );
  }

  const { work, clips } = detail;
  const isGame = isGameCategory(work.category);
  const raw: unknown = (location.state as { returnTo?: unknown } | null)?.returnTo;
  const resolvedBackTo =
    typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//")
      ? raw
      : isGame ? "/games" : "/watch";
  const backLabel = isGame ? "返回游戏库" : "返回影音库";

  return (
    <><div className={CLIPS_ENABLED ? "max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-7 min-w-0 space-y-7" : "max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-7 min-w-0 space-y-6"}>
      <div className="flex items-center justify-between gap-3">
        <Link
          to={resolvedBackTo}
          className="inline-flex items-center gap-1.5 text-sm text-ink-secondary hover:text-ink transition-colors duration-150 rounded-control ui-focus-ring"
        >
          <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{backLabel}</span>
        </Link>
        <div className="flex items-center gap-1.5 shrink-0">
          <FavoriteWorkButton
            workId={work.id}
            title={work.title}
            variant="button"
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setFeedbackOpen(true)}
            aria-label={`纠错或补充作品资料：${work.title}`}
            title="纠错 / 补充"
            className="h-8 sm:h-7 px-2.5 gap-1.5 text-ink-secondary hover:text-ink shrink-0"
          >
            <MessageSquarePlus
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>纠错 / 补充</span>
          </Button>
          {canEdit && <WorkEditMenu work={work} onOpen={editors.openWork} />}
        </div>
      </div>
      <WorkDetailHeaderSummary work={work} clipCount={CLIPS_ENABLED ? clips.length : undefined} variant="page" editControls={canEdit && editMode ? <WorkQuickControls work={work} onWorkUpdated={patchWork} onOpen={editors.openWork} detail /> : undefined} />
      <WorkDetailStreamsAndClips detail={detail} headingLevel="h2" defaultTab={defaultTab} onEditStream={canEdit && editMode ? editors.openStream : undefined} />
    </div>
    <FeedbackDialog
      open={feedbackOpen}
      onOpenChange={setFeedbackOpen}
      context={{ kind: "work", detail }}
    />
    {editors.hosts}</>
  );
}
