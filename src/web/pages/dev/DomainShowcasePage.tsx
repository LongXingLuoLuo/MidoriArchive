import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Hash,
  Layers,
  Search,
  X,
} from "lucide-react";
import { useSearchParams } from "react-router";
import { Badge, Input } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  ShowcaseAnchorProvider,
  type ShowcaseDensity,
} from "./components/ShowcaseChrome";
import {
  SHOWCASE_SECTIONS,
  getShowcaseGroups,
  getShowcaseSectionById,
  type ShowcaseComponentAnchor,
  type ShowcaseSectionEntry,
} from "./registry";

interface PendingJumpTarget {
  sectionId: string;
  anchorId: string;
  seq: number;
}

interface FilteredSectionEntry {
  section: ShowcaseSectionEntry;
  items: ShowcaseComponentAnchor[];
}

interface FilteredShowcaseGroup {
  group: string;
  sections: FilteredSectionEntry[];
}

function getScrollBehavior(): ScrollBehavior {
  if (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return "auto";
  }
  return "smooth";
}

export function DomainShowcasePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [density, setDensity] = useState<ShowcaseDensity>("default");
  const [filterQuery, setFilterQuery] = useState("");
  const [activeAnchorId, setActiveAnchorId] = useState<string | null>(null);
  const [highlightedAnchorId, setHighlightedAnchorId] = useState<string | null>(
    null,
  );
  const [pendingJump, setPendingJump] = useState<PendingJumpTarget | null>(
    null,
  );

  const highlightTimerRef = useRef<number | null>(null);

  const activeSection = useMemo(
    () => getShowcaseSectionById(searchParams.get("section")),
    [searchParams],
  );

  const activeIndex = useMemo(
    () =>
      SHOWCASE_SECTIONS.findIndex((section) => section.id === activeSection.id),
    [activeSection.id],
  );

  const prevSection =
    activeIndex > 0 ? SHOWCASE_SECTIONS[activeIndex - 1] : null;
  const nextSection =
    activeIndex >= 0 && activeIndex < SHOWCASE_SECTIONS.length - 1
      ? SHOWCASE_SECTIONS[activeIndex + 1]
      : null;

  const totalComponentCount = useMemo(
    () =>
      SHOWCASE_SECTIONS.reduce((sum, section) => sum + section.items.length, 0),
    [],
  );

  const filteredGroups = useMemo<FilteredShowcaseGroup[]>(() => {
    const query = filterQuery.trim().toLowerCase();
    const groups = getShowcaseGroups(SHOWCASE_SECTIONS);

    if (!query) {
      return groups.map((groupEntry) => ({
        group: groupEntry.group,
        sections: groupEntry.sections.map((section) => ({
          section,
          items: section.items,
        })),
      }));
    }

    const result: FilteredShowcaseGroup[] = [];

    for (const groupEntry of groups) {
      const matchedSections: FilteredSectionEntry[] = [];

      for (const section of groupEntry.sections) {
        const sectionMatches =
          section.title.toLowerCase().includes(query) ||
          section.group.toLowerCase().includes(query) ||
          section.id.toLowerCase().includes(query);

        const matchedItems = sectionMatches
          ? section.items
          : section.items.filter(
              (item) =>
                item.name.toLowerCase().includes(query) ||
                item.label.toLowerCase().includes(query) ||
                item.id.toLowerCase().includes(query),
            );

        if (sectionMatches || matchedItems.length > 0) {
          matchedSections.push({ section, items: matchedItems });
        }
      }

      if (matchedSections.length > 0) {
        result.push({
          group: groupEntry.group,
          sections: matchedSections,
        });
      }
    }

    return result;
  }, [filterQuery]);

  // 清理短促高亮定时器
  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  // 首次加载时如果 URL 携带合法锚点 hash，则自动定位到对应组件
  useEffect(() => {
    const rawHash = window.location.hash.replace(/^#/, "");
    if (!rawHash) return;
    const matched = activeSection.items.some((item) => item.id === rawHash);
    if (!matched) return;
    setPendingJump({
      sectionId: activeSection.id,
      anchorId: rawHash,
      seq: Date.now(),
    });
    // 仅在首次挂载时读取初始 hash
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 执行跨页或页内平滑锚点定位与短促高亮
  useEffect(() => {
    if (!pendingJump || pendingJump.sectionId !== activeSection.id) {
      return;
    }

    let rafInner = 0;
    const rafOuter = window.requestAnimationFrame(() => {
      rafInner = window.requestAnimationFrame(() => {
        const targetEl = document.getElementById(pendingJump.anchorId);
        if (targetEl) {
          targetEl.scrollIntoView({
            behavior: getScrollBehavior(),
            block: "start",
          });
        }

        setActiveAnchorId(pendingJump.anchorId);
        setHighlightedAnchorId(pendingJump.anchorId);

        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current);
        }
        highlightTimerRef.current = window.setTimeout(() => {
          setHighlightedAnchorId((current) =>
            current === pendingJump.anchorId ? null : current,
          );
          highlightTimerRef.current = null;
        }, 1600);
      });
    });

    return () => {
      window.cancelAnimationFrame(rafOuter);
      if (rafInner) {
        window.cancelAnimationFrame(rafInner);
      }
    };
  }, [activeSection.id, pendingJump]);

  function handleSelectSection(sectionId: string) {
    setPendingJump(null);
    setActiveAnchorId(null);
    setHighlightedAnchorId(null);

    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }

    if (searchParams.get("section") !== sectionId) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set("section", sectionId);
      setSearchParams(nextParams);
    }

    window.scrollTo({
      top: 0,
      behavior: getScrollBehavior(),
    });
  }

  function handleJumpToAnchor(sectionId: string, anchorId: string) {
    if (sectionId !== activeSection.id || searchParams.get("section") !== sectionId) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set("section", sectionId);
      setSearchParams(nextParams);
    }

    setPendingJump({
      sectionId,
      anchorId,
      seq: Date.now(),
    });
  }

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-7 min-w-0 flex flex-col lg:flex-row lg:items-start gap-6 lg:gap-8">
      {/* 移动端与平板顶部分类 + 快捷锚点导航 */}
      <div className="lg:hidden min-w-0 space-y-3 pb-4 border-b border-line">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Layers
              className="size-4 text-ink-muted shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="text-sm font-semibold tracking-tight ui-display-heading truncate">
              领域组件库
            </span>
            <Badge variant="default">开发态</Badge>
          </div>
          <span className="text-[11px] text-ink-muted tabular-nums shrink-0">
            共 {totalComponentCount} 个组件
          </span>
        </div>

        {/* 分类页横向胶囊条 */}
        <nav
          aria-label="组件分类切换"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5 min-w-0 max-w-full"
        >
          {SHOWCASE_SECTIONS.map((section) => {
            const Icon = section.icon;
            const isActive = section.id === activeSection.id;
            return (
              <button
                key={section.id}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => handleSelectSection(section.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 shrink-0 px-2.5 py-1.5 rounded-pill border text-xs whitespace-nowrap cursor-pointer transition-colors duration-150 ui-focus-ring",
                  isActive
                    ? "bg-surface-muted border-line-strong text-ink font-medium"
                    : "bg-surface border-line text-ink-secondary hover:text-ink hover:border-line-strong",
                )}
              >
                <Icon
                  className="size-3.5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{section.title}</span>
                <span className="text-[11px] text-ink-muted tabular-nums">
                  {section.items.length}
                </span>
              </button>
            );
          })}
        </nav>

        {/* 当前分页快捷组件跳转芯片行 */}
        <nav
          aria-label="当前页组件快捷跳转"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5 min-w-0 max-w-full"
        >
          {activeSection.items.map((item) => {
            const isAnchorActive = activeAnchorId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleJumpToAnchor(activeSection.id, item.id)}
                className={cn(
                  "inline-flex items-center gap-1 shrink-0 px-2 py-1 rounded-control border font-mono text-[11px] whitespace-nowrap cursor-pointer transition-colors duration-150 ui-focus-ring",
                  isAnchorActive
                    ? "bg-accent-soft border-line-strong text-accent-soft-text font-medium"
                    : "bg-surface-elevated border-line text-ink-secondary hover:text-ink hover:border-line-strong",
                )}
              >
                <Hash
                  className="size-3 shrink-0 opacity-70"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{item.name}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* 桌面端左侧固定侧边栏 */}
      <aside
        aria-label="领域组件导航"
        className="hidden lg:block lg:sticky lg:top-16 lg:self-start w-60 shrink-0"
      >
        <div className="max-h-[calc(100vh-5.5rem)] overflow-y-auto pr-4 pb-4 border-r border-line space-y-4">
          {/* 侧边栏紧凑抬头 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <Layers
                  className="size-4 text-ink-muted shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold tracking-tight ui-display-heading truncate">
                  领域组件库
                </span>
              </div>
              <Badge variant="default">开发态</Badge>
            </div>

            {/* 轻量实时筛选输入框 */}
            <div className="relative min-w-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <Input
                value={filterQuery}
                onChange={(event) => setFilterQuery(event.target.value)}
                placeholder="筛选组件名 / 中文名..."
                aria-label="筛选侧边栏组件"
                className="h-8 pl-8 pr-7 text-xs sm:text-xs"
              />
              {filterQuery ? (
                <button
                  type="button"
                  onClick={() => setFilterQuery("")}
                  aria-label="清除组件筛选"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center size-5 rounded-control text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors duration-150 cursor-pointer ui-focus-ring"
                >
                  <X
                    className="size-3"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              ) : null}
            </div>
          </div>

          {/* 按 group 分组的分类页 + 二级具体组件快捷入口 */}
          {filteredGroups.length === 0 ? (
            <div className="rounded-control border border-line bg-surface-muted/50 px-3 py-4 text-center space-y-2">
              <p className="text-xs text-ink-muted">未找到匹配的组件</p>
              <button
                type="button"
                onClick={() => setFilterQuery("")}
                className="text-xs font-medium text-ink underline underline-offset-4 hover:text-ink-secondary cursor-pointer ui-focus-ring rounded-control px-1"
              >
                清除筛选
              </button>
            </div>
          ) : (
            <nav aria-label="分组组件目录" className="space-y-4">
              {filteredGroups.map((groupEntry) => (
                <div key={groupEntry.group} className="space-y-1.5">
                  <p className="px-2 text-[11px] font-medium tracking-wider text-ink-muted uppercase">
                    {groupEntry.group}
                  </p>
                  <div className="space-y-1">
                    {groupEntry.sections.map(({ section, items }) => {
                      const Icon = section.icon;
                      const isSectionActive = section.id === activeSection.id;

                      return (
                        <div key={section.id} className="space-y-1">
                          {/* 一级：分类页入口 */}
                          <button
                            type="button"
                            aria-current={isSectionActive ? "page" : undefined}
                            onClick={() => handleSelectSection(section.id)}
                            className={cn(
                              "w-full min-w-0 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-control text-left text-xs cursor-pointer transition-colors duration-150 ui-focus-ring",
                              isSectionActive
                                ? "bg-surface-muted text-ink font-medium"
                                : "text-ink-secondary hover:text-ink hover:bg-surface-muted/60",
                            )}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Icon
                                className={cn(
                                  "size-3.5 shrink-0",
                                  isSectionActive
                                    ? "text-ink"
                                    : "text-ink-muted",
                                )}
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                              <span className="truncate">{section.title}</span>
                            </span>
                            <span className="text-[11px] text-ink-muted tabular-nums shrink-0">
                              {section.items.length}
                            </span>
                          </button>

                          {/* 二级：具体组件快捷跳转项 */}
                          {items.length > 0 ? (
                            <div className="ml-3.5 pl-2.5 border-l border-line space-y-0.5 pb-1">
                              {items.map((item) => {
                                const isAnchorActive =
                                  isSectionActive &&
                                  activeAnchorId === item.id;
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    title={`${item.name} · ${item.label}`}
                                    onClick={() =>
                                      handleJumpToAnchor(section.id, item.id)
                                    }
                                    className={cn(
                                      "w-full min-w-0 flex flex-col items-start gap-0.5 px-2 py-1.5 rounded-control text-left cursor-pointer transition-colors duration-150 ui-focus-ring",
                                      isAnchorActive
                                        ? "bg-accent-soft text-accent-soft-text font-medium"
                                        : "text-ink-secondary hover:text-ink hover:bg-surface-muted/60",
                                    )}
                                  >
                                    <span className="w-full font-mono text-[11.5px] leading-tight truncate">
                                      {item.name}
                                    </span>
                                    <span className="w-full text-[11px] leading-tight text-ink-muted truncate">
                                      {item.label}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          )}
        </div>
      </aside>

      {/* 右侧主内容区 */}
      <div className="min-w-0 flex-1 space-y-6">
        {/* 顶部轻量工具栏 */}
        <div className="min-w-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-line">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
              <span>{activeSection.group}</span>
              <span aria-hidden="true">/</span>
              <span className="tabular-nums">
                {activeIndex + 1} / {SHOWCASE_SECTIONS.length}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight ui-display-heading truncate">
                {activeSection.title}
              </h1>
              <Badge variant="outline" className="tabular-nums">
                {activeSection.items.length} 个组件
              </Badge>
            </div>
          </div>

          {/* 密度切换开关 */}
          <div className="flex items-center shrink-0">
            <div
              role="group"
              aria-label="组件密度切换"
              className="inline-flex items-center rounded-control border border-line bg-surface-muted p-0.5"
            >
              <button
                type="button"
                aria-pressed={density === "default"}
                onClick={() => setDensity("default")}
                className={cn(
                  "h-7 px-2.5 rounded-[calc(var(--radius-control)-2px)] text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring whitespace-nowrap",
                  density === "default"
                    ? "bg-surface text-ink shadow-card"
                    : "text-ink-secondary hover:text-ink",
                )}
              >
                default 宽松
              </button>
              <button
                type="button"
                aria-pressed={density === "compact"}
                onClick={() => setDensity("compact")}
                className={cn(
                  "h-7 px-2.5 rounded-[calc(var(--radius-control)-2px)] text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring whitespace-nowrap",
                  density === "compact"
                    ? "bg-surface text-ink shadow-card"
                    : "text-ink-secondary hover:text-ink",
                )}
              >
                compact 紧凑
              </button>
            </div>
          </div>
        </div>

        {/* 正文：仅渲染当前选中的分页 */}
        <ShowcaseAnchorProvider
          activeAnchorId={activeAnchorId}
          highlightedAnchorId={highlightedAnchorId}
        >
          <div className="min-w-0">{activeSection.render({ density })}</div>
        </ShowcaseAnchorProvider>

        {/* 底部分页快捷切换按钮（上一页 / 下一页） */}
        <nav
          aria-label="组件分节翻页"
          className="pt-6 border-t border-line grid grid-cols-1 sm:grid-cols-2 gap-3"
        >
          {prevSection ? (
            <button
              type="button"
              onClick={() => handleSelectSection(prevSection.id)}
              className="group min-w-0 flex items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 text-left cursor-pointer transition-colors duration-150 hover:border-line-strong hover:bg-surface-elevated ui-focus-ring"
            >
              <ChevronLeft
                className="size-4 shrink-0 text-ink-muted group-hover:text-ink transition-colors duration-150"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-[11px] text-ink-muted">上一页</span>
                <span className="block text-sm font-medium text-ink truncate">
                  {prevSection.title}
                </span>
              </span>
              <span className="text-[11px] text-ink-muted tabular-nums shrink-0">
                {prevSection.items.length} 项
              </span>
            </button>
          ) : null}

          {nextSection ? (
            <button
              type="button"
              onClick={() => handleSelectSection(nextSection.id)}
              className={cn(
                "group min-w-0 flex items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 text-right cursor-pointer transition-colors duration-150 hover:border-line-strong hover:bg-surface-elevated ui-focus-ring",
                !prevSection && "sm:col-start-2",
              )}
            >
              <span className="text-[11px] text-ink-muted tabular-nums shrink-0">
                {nextSection.items.length} 项
              </span>
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-[11px] text-ink-muted">下一页</span>
                <span className="block text-sm font-medium text-ink truncate">
                  {nextSection.title}
                </span>
              </span>
              <ChevronRight
                className="size-4 shrink-0 text-ink-muted group-hover:text-ink transition-colors duration-150"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          ) : null}
        </nav>
      </div>
    </div>
  );
}
