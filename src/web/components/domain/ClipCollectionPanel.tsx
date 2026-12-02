import { useMemo, useState } from "react";
import { ArrowUpDown, Search, X } from "lucide-react";
import type { ClipDto } from "@/shared/types";
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { ClipRow } from "./ClipCard";
import { StateView } from "./StateView";

type ClipSortMode = "latest" | "longest";

const ALL_UPLOADERS_VALUE = "__all__";
const UPLOADER_VALUE_PREFIX = "up:";

function parsePubDateScore(pubDate: string | null | undefined): number | null {
  if (!pubDate) return null;
  const trimmed = pubDate.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

function compareClips(
  a: ClipDto,
  b: ClipDto,
  sortMode: ClipSortMode,
): number {
  if (sortMode === "longest") {
    const durA = a.durationSec !== null && a.durationSec > 0 ? a.durationSec : null;
    const durB = b.durationSec !== null && b.durationSec > 0 ? b.durationSec : null;
    if (durA === null && durB === null) return 0;
    if (durA === null) return 1;
    if (durB === null) return -1;
    return durB - durA;
  }

  const timeA = parsePubDateScore(a.pubDate);
  const timeB = parsePubDateScore(b.pubDate);
  if (timeA === null && timeB === null) return 0;
  if (timeA === null) return 1;
  if (timeB === null) return -1;
  return timeB - timeA;
}

export interface ClipCollectionPanelProps {
  clips: readonly ClipDto[];
  scopeKey: string;
  pageSize?: number;
  filterThreshold?: number;
  showPubDate?: boolean;
  layout?: "grid" | "list";
  className?: string;
}

interface ClipPanelState {
  scopeKey: string;
  query: string;
  uploader: string | null;
  sortMode: ClipSortMode;
  visibleCount: number;
}

export function ClipCollectionPanel({
  clips,
  scopeKey,
  pageSize = 12,
  filterThreshold = 10,
  showPubDate = true,
  layout = "grid",
  className,
}: ClipCollectionPanelProps) {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const showToolbar = clips.length > filterThreshold;

  const [panelState, setPanelState] = useState<ClipPanelState>(() => ({
    scopeKey,
    query: "",
    uploader: null,
    sortMode: "latest",
    visibleCount: safePageSize,
  }));

  const isSameScope = panelState.scopeKey === scopeKey;
  const query = isSameScope ? panelState.query : "";
  const rawUploader = isSameScope ? panelState.uploader : null;
  const sortMode: ClipSortMode = isSameScope ? panelState.sortMode : "latest";
  const visibleCount = isSameScope ? panelState.visibleCount : safePageSize;

  const uploaderOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const clip of clips) {
      const name = clip.uploaderName.trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-Hans-CN"))
      .map(([name, count]) => ({ name, count }));
  }, [clips]);

  const activeUploader =
    rawUploader !== null &&
    uploaderOptions.some((option) => option.name === rawUploader)
      ? rawUploader
      : null;

  const updateState = (patch: Partial<Omit<ClipPanelState, "scopeKey">>) => {
    setPanelState({
      scopeKey,
      query: patch.query !== undefined ? patch.query : query,
      uploader: patch.uploader !== undefined ? patch.uploader : activeUploader,
      sortMode: patch.sortMode !== undefined ? patch.sortMode : sortMode,
      visibleCount:
        patch.visibleCount !== undefined ? patch.visibleCount : visibleCount,
    });
  };

  const filteredClips = useMemo(() => {
    const normalizedQuery = showToolbar ? query.trim().toLowerCase() : "";
    const uploaderFilter = showToolbar ? activeUploader : null;

    const indexed = clips
      .map((clip, index) => ({ clip, index }))
      .filter(({ clip }) => {
        if (uploaderFilter !== null && clip.uploaderName.trim() !== uploaderFilter) {
          return false;
        }
        if (normalizedQuery) {
          const matchTitle = clip.title.toLowerCase().includes(normalizedQuery);
          const matchUploader = clip.uploaderName
            .toLowerCase()
            .includes(normalizedQuery);
          return matchTitle || matchUploader;
        }
        return true;
      });

    if (!showToolbar) {
      return indexed.map((item) => item.clip);
    }

    indexed.sort(
      (a, b) => compareClips(a.clip, b.clip, sortMode) || a.index - b.index,
    );
    return indexed.map((item) => item.clip);
  }, [clips, query, activeUploader, sortMode, showToolbar]);

  const visibleClips = useMemo(
    () => filteredClips.slice(0, visibleCount),
    [filteredClips, visibleCount],
  );
  const remainingCount = filteredClips.length - visibleClips.length;
  const hasActiveFilters = query.trim().length > 0 || activeUploader !== null;

  const handleClearFilters = () => {
    setPanelState({
      scopeKey,
      query: "",
      uploader: null,
      sortMode,
      visibleCount: safePageSize,
    });
  };

  return (
    <div className={cn("min-w-0 space-y-3", className)}>
      {showToolbar && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              onChange={(event) =>
                updateState({
                  query: event.target.value,
                  visibleCount: safePageSize,
                })
              }
              placeholder="搜索切片标题或 UP 主..."
              aria-label="搜索切片"
              className="pl-8 pr-9"
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  updateState({
                    query: "",
                    visibleCount: safePageSize,
                  })
                }
                aria-label="清空切片搜索"
                className="absolute right-0 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer transition-colors duration-150 ui-focus-ring"
              >
                <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 min-w-0 shrink-0">
            {uploaderOptions.length >= 2 && (
              <Select
                value={
                  activeUploader === null
                    ? ALL_UPLOADERS_VALUE
                    : `${UPLOADER_VALUE_PREFIX}${activeUploader}`
                }
                onValueChange={(value) =>
                  updateState({
                    uploader:
                      value === ALL_UPLOADERS_VALUE
                        ? null
                        : value.slice(UPLOADER_VALUE_PREFIX.length),
                    visibleCount: safePageSize,
                  })
                }
              >
                <SelectTrigger
                  aria-label="按切片 UP 主筛选"
                  className="flex-1 sm:flex-none sm:w-44 min-w-0 tabular-nums"
                >
                  <SelectValue placeholder="全部 UP" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_UPLOADERS_VALUE}>
                    全部 UP
                  </SelectItem>
                  {uploaderOptions.map((option) => (
                    <SelectItem
                      key={option.name}
                      value={`${UPLOADER_VALUE_PREFIX}${option.name}`}
                    >
                      {option.name} ({option.count})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Button
              variant="outline"
              size="default"
              onClick={() =>
                updateState({
                  sortMode: sortMode === "latest" ? "longest" : "latest",
                  visibleCount: safePageSize,
                })
              }
              className="shrink-0"
            >
              <ArrowUpDown
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{sortMode === "latest" ? "最新优先" : "时长最长"}</span>
            </Button>
          </div>
        </div>
      )}

      {visibleClips.length === 0 ? (
        <div className="rounded-card border border-line bg-surface">
          <StateView
            variant="empty"
            message={
              hasActiveFilters
                ? "没有符合当前筛选条件的切片。"
                : "暂无相关切片记录。"
            }
            action={
              hasActiveFilters ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleClearFilters}
                >
                  清空筛选
                </Button>
              ) : undefined
            }
            className="py-10"
          />
        </div>
      ) : layout === "grid" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {visibleClips.map((clip) => (
            <div
              key={clip.id}
              className="rounded-control border border-line bg-surface overflow-hidden min-w-0"
            >
              <ClipRow
                clip={clip}
                density="compact"
                showPubDate={showPubDate}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
          {visibleClips.map((clip) => (
            <ClipRow
              key={clip.id}
              clip={clip}
              density="default"
              showPubDate={showPubDate}
            />
          ))}
        </div>
      )}

      {remainingCount > 0 && (
        <div className="flex justify-center pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              updateState({ visibleCount: visibleCount + safePageSize })
            }
            className="tabular-nums"
          >
            加载更多（剩余 {remainingCount} 条）
          </Button>
        </div>
      )}
    </div>
  );
}
