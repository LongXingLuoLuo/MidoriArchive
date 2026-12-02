import { ArrowLeft, Film } from "lucide-react";
import { Link, useLocation, useParams } from "react-router";
import { isGameCategory } from "@/shared/types";
import {
  WorkDetailHeaderSummary,
  WorkDetailStreamsAndClips,
} from "@/web/components/domain";
import { WatchlistRowSkeleton } from "@/web/components/domain/Skeletons";
import { StateView } from "@/web/components/domain/StateView";
import { Button, Skeleton } from "@/web/components/ui";
import { usePublicWorkDetail } from "@/web/hooks/usePublicWorkDetail";

function WorkDetailSkeleton() {
  return (
    <div aria-label="正在加载作品详情" className="space-y-6">
      <Skeleton className="h-5 w-24" />
      <div className="grid grid-cols-1 md:grid-cols-[300px_1fr] lg:grid-cols-[340px_1fr] gap-5 sm:gap-6 pb-6 border-b border-line">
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
      <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
        <WatchlistRowSkeleton count={4} />
      </div>
    </div>
  );
}

export function WorkDetailPage() {
  const { slug = "" } = useParams();
  const location = useLocation();
  const { detail, loading, notFound, error, retry } = usePublicWorkDetail(slug || null);

  if (loading) return <WorkDetailSkeleton />;

  if (!slug || notFound) {
    return (
      <StateView
        variant="empty"
        icon={<Film className="size-5 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />}
        message="未找到该作品档案。"
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/">
              <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
              <span>返回影音库</span>
            </Link>
          </Button>
        }
        className="py-16"
      />
    );
  }

  if (error || !detail) {
    return (
      <StateView
        variant="error"
        message={error ?? "作品详情加载失败，请稍后重试。"}
        onRetry={retry}
        className="py-16"
      />
    );
  }

  const { work, clips } = detail;
  const isGame = isGameCategory(work.category);
  const raw: unknown = (location.state as { returnTo?: unknown } | null)?.returnTo;
  const resolvedBackTo =
    typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//")
      ? raw
      : isGame ? "/games" : "/";
  const backLabel = isGame ? "返回游戏库" : "返回影音库";

  return (
    <div className="min-w-0 space-y-7">
      <div>
        <Link
          to={resolvedBackTo}
          className="inline-flex items-center gap-1.5 text-sm text-ink-secondary hover:text-ink transition-colors duration-150 rounded-control ui-focus-ring"
        >
          <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{backLabel}</span>
        </Link>
      </div>
      <WorkDetailHeaderSummary work={work} clipCount={clips.length} variant="page" />
      <WorkDetailStreamsAndClips detail={detail} headingLevel="h2" />
    </div>
  );
}
