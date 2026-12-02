import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldBan,
  Undo2,
  X,
} from "lucide-react";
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
  syncBlocklistEntry,
  updateBlocklistReason,
} from "@/web/api/admin";
import {
  AdminConfirmDialog,
  AdminPageHeader,
  AdminStateView,
} from "@/web/components/admin";
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Skeleton,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  extractErrorMessage,
  formatBeijingDateTime,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

const TYPE_FILTER_TABS: readonly {
  value: BlocklistTargetType | "";
  label: string;
}[] = [
  { value: "", label: "全部" },
  { value: "uid", label: "UID" },
  { value: "bvid", label: "BVID" },
];

const TARGET_PARSE_ERROR =
  "无法识别目标，请输入纯数字 UID、BV 号或 B 站空间/视频链接";

function parseBlockTargetInput(
  raw: string,
): { targetType: BlocklistTargetType; targetValue: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const uid = normalizeBilibiliUid(trimmed);
  if (uid) {
    return { targetType: "uid", targetValue: uid };
  }

  const bvid = normalizeBvid(trimmed);
  if (bvid) {
    return { targetType: "bvid", targetValue: bvid };
  }

  if (/^(?:www\.)?bilibili\.com\/video\//i.test(trimmed)) {
    const bvidWithProtocol = normalizeBvid(`https://${trimmed}`);
    if (bvidWithProtocol) {
      return { targetType: "bvid", targetValue: bvidWithProtocol };
    }
  }

  return null;
}

function getEntryKey(
  entry: Pick<BlocklistEntryDto, "targetType" | "targetValue">,
): string {
  return `${entry.targetType}:${entry.targetValue}`;
}

function getExternalHref(
  targetType: BlocklistTargetType,
  targetValue: string,
): string | null {
  if (targetType === "uid") {
    return buildBilibiliSpaceUrl(targetValue);
  }
  const normalized = normalizeBvid(targetValue);
  return normalized ? buildBilibiliUrl(normalized) : null;
}

function getExternalActionLabel(targetType: BlocklistTargetType): string {
  return targetType === "uid" ? "打开 B 站空间" : "打开 B 站视频";
}

export function BlocklistManager() {
  const [typeFilter, setTypeFilter] = useState<BlocklistTargetType | "">("");
  const [searchInput, setSearchInput] = useState("");

  const [entries, setEntries] = useState<BlocklistEntryDto[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [showRefreshing, setShowRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 行内原因直编、名称同步与目标值复制反馈
  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({});
  const [savingReasonKeys, setSavingReasonKeys] = useState<
    Record<string, boolean>
  >({});
  const [syncingKey, setSyncingKey] = useState<string | null>(null);
  const pendingMutationsRef = useRef<Set<string>>(new Set());
  const skipBlurCommitRef = useRef<Set<string>>(new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  // 新增拉黑弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [targetInput, setTargetInput] = useState("");
  const [reasonInput, setReasonInput] = useState("");
  const [targetError, setTargetError] = useState<string | null>(null);

  // 拉黑并清理二次确认 AlertDialog
  const [pendingBlock, setPendingBlock] = useState<{
    targetType: BlocklistTargetType;
    targetValue: string;
    reason: string | null;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // 解除拉黑 AlertDialog
  const [removeTarget, setRemoveTarget] = useState<BlocklistEntryDto | null>(
    null,
  );
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (!hasLoaded || !fetching) {
      setShowRefreshing(false);
      return;
    }
    const timer = window.setTimeout(() => setShowRefreshing(true), 150);
    return () => window.clearTimeout(timer);
  }, [hasLoaded, fetching]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const loadEntries = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setFetching(true);
    setLoadError(null);
    try {
      const items = await listBlocklist("", controller.signal);
      if (controller.signal.aborted) return;
      setEntries(items);
      setReasonDrafts((prev) => {
        const next: Record<string, string> = {};
        for (const item of items) {
          const key = getEntryKey(item);
          next[key] = pendingMutationsRef.current.has(key)
            ? (prev[key] ?? item.reason ?? "")
            : (item.reason ?? "");
        }
        return next;
      });
      setHasLoaded(true);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setFetching(false);
    }
  }, []);

  useEffect(() => {
    void loadEntries();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return entries.filter((entry) => {
      if (typeFilter && entry.targetType !== typeFilter) return false;
      if (!q) return true;
      return (
        (entry.targetName?.toLowerCase().includes(q) ?? false) ||
        entry.targetValue.toLowerCase().includes(q) ||
        (entry.reason?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [entries, typeFilter, searchInput]);

  const showInitialSkeleton = !hasLoaded && fetching;
  const hasFilters = Boolean(typeFilter || searchInput.trim());

  const headerCount = useMemo(() => {
    if (showInitialSkeleton) return "...";
    if (!hasLoaded || entries.length === 0) return null;
    if (hasFilters && filteredEntries.length !== entries.length) {
      return `${filteredEntries.length} / ${entries.length} 条`;
    }
    return `${entries.length} 条`;
  }, [
    showInitialSkeleton,
    hasLoaded,
    entries.length,
    hasFilters,
    filteredEntries.length,
  ]);

  const parsedTarget = useMemo(
    () => parseBlockTargetInput(targetInput),
    [targetInput],
  );

  const previewExternalHref = parsedTarget
    ? getExternalHref(parsedTarget.targetType, parsedTarget.targetValue)
    : null;

  const handleResetFilters = () => {
    setTypeFilter("");
    setSearchInput("");
  };

  const openCreateDialog = () => {
    setTargetInput("");
    setReasonInput("");
    setTargetError(null);
    setCreateOpen(true);
  };

  const handleTargetInputChange = (nextValue: string) => {
    setTargetInput(nextValue);
    if (targetError) setTargetError(null);
  };

  const handleCopyTarget = async (entry: BlocklistEntryDto) => {
    const key = getEntryKey(entry);
    const typeLabel = entry.targetType.toUpperCase();
    let copied = false;

    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(entry.targetValue);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied && typeof document !== "undefined") {
      const textarea = document.createElement("textarea");
      textarea.value = entry.targetValue;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      textarea.style.pointerEvents = "none";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      } finally {
        document.body.removeChild(textarea);
      }
    }

    if (!copied) {
      toast.error(`复制失败，请手动复制 ${typeLabel}`);
      return;
    }

    setCopiedKey(key);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
      copiedTimerRef.current = null;
    }, 1600);
    toast.success(`已复制 ${typeLabel} ${entry.targetValue}`);
  };

  const handleInlineReasonCommit = async (entry: BlocklistEntryDto) => {
    const entryKey = getEntryKey(entry);
    if (skipBlurCommitRef.current.has(entryKey)) {
      skipBlurCommitRef.current.delete(entryKey);
      return;
    }

    if (pendingMutationsRef.current.has(entryKey)) return;

    const rawDraft = reasonDrafts[entryKey] ?? entry.reason ?? "";
    const trimmed = rawDraft.trim();
    const nextReason = trimmed || null;
    const prevNormalized = entry.reason?.trim() || null;
    const origReason = entry.reason;

    if (nextReason === prevNormalized) {
      if (rawDraft !== (prevNormalized ?? "")) {
        setReasonDrafts((prev) => ({
          ...prev,
          [entryKey]: prevNormalized ?? "",
        }));
      }
      return;
    }

    const typeLabel = entry.targetType.toUpperCase();
    pendingMutationsRef.current.add(entryKey);
    setSavingReasonKeys((prev) => ({ ...prev, [entryKey]: true }));
    setEntries((prev) =>
      prev.map((row) =>
        getEntryKey(row) === entryKey ? { ...row, reason: nextReason } : row,
      ),
    );
    setReasonDrafts((prev) => ({ ...prev, [entryKey]: nextReason ?? "" }));

    try {
      const updated = await updateBlocklistReason(
        entry.targetType,
        entry.targetValue,
        nextReason,
      );
      setEntries((prev) =>
        prev.map((row) =>
          getEntryKey(row) === entryKey
            ? { ...row, reason: updated.reason }
            : row,
        ),
      );
      setReasonDrafts((prev) => ({
        ...prev,
        [entryKey]: updated.reason ?? "",
      }));
      toast.success(
        nextReason === null
          ? `已清空 ${typeLabel} ${entry.targetValue} 的拉黑原因`
          : `已更新 ${typeLabel} ${entry.targetValue} 的拉黑原因`,
      );
    } catch (err) {
      setEntries((prev) =>
        prev.map((row) =>
          getEntryKey(row) === entryKey ? { ...row, reason: origReason } : row,
        ),
      );
      setReasonDrafts((prev) => ({ ...prev, [entryKey]: origReason ?? "" }));
      toast.error(extractErrorMessage(err));
    } finally {
      pendingMutationsRef.current.delete(entryKey);
      setSavingReasonKeys((prev) => {
        const next = { ...prev };
        delete next[entryKey];
        return next;
      });
    }
  };

  const handleSyncEntry = async (entry: BlocklistEntryDto) => {
    const entryKey = getEntryKey(entry);
    if (syncingKey === entryKey) return;
    setSyncingKey(entryKey);
    try {
      const updated = await syncBlocklistEntry(
        entry.targetType,
        entry.targetValue,
      );
      setEntries((prev) =>
        prev.map((row) =>
          getEntryKey(row) === entryKey
            ? {
                ...row,
                ...updated,
                reason: pendingMutationsRef.current.has(entryKey)
                  ? row.reason
                  : updated.reason,
              }
            : row,
        ),
      );
      const syncedName = updated.targetName?.trim();
      if (syncedName) {
        toast.success(
          entry.targetType === "uid"
            ? `已同步 UID ${updated.targetValue} 昵称：${syncedName}`
            : `已同步 ${updated.targetValue} 标题：${syncedName}`,
        );
      } else {
        toast.success(
          entry.targetType === "uid"
            ? `已完成 UID ${updated.targetValue} 同步（未获取到昵称）`
            : `已完成 ${updated.targetValue} 同步（未获取到标题）`,
        );
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSyncingKey((prev) => (prev === entryKey ? null : prev));
    }
  };

  const handleRequestBlock = (e: FormEvent) => {
    e.preventDefault();
    if (!parsedTarget) {
      setTargetError(TARGET_PARSE_ERROR);
      return;
    }
    setTargetError(null);
    setCreateOpen(false);
    setPendingBlock({
      targetType: parsedTarget.targetType,
      targetValue: parsedTarget.targetValue,
      reason: reasonInput.trim() || null,
    });
  };

  const handleConfirmBlock = async () => {
    if (!pendingBlock) return;
    setSubmitting(true);
    try {
      const res = await addBlocklistEntry(pendingBlock);
      const { cleaned } = res;
      toast.success(
        `已拉黑 ${res.item.targetType.toUpperCase()} ${res.item.targetValue}：停用跟踪 ${cleaned.trackedUpsDisabled}、移除贡献者 ${cleaned.contributorsRemoved}、清理录播 ${cleaned.videosRemoved}、清理切片 ${cleaned.clipsRemoved}、清空课代表目录 ${cleaned.chapterNotesCleared}（作品与场次档案已保留）`,
      );
      setPendingBlock(null);
      setTargetInput("");
      setReasonInput("");
      await loadEntries();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    const entry = removeTarget;
    const entryKey = getEntryKey(entry);
    setRemoving(true);
    try {
      await removeBlocklistEntry(entry.targetType, entry.targetValue);
      setRemoveTarget(null);
      setEntries((prev) => prev.filter((row) => getEntryKey(row) !== entryKey));
      setReasonDrafts((prev) => {
        const next = { ...prev };
        delete next[entryKey];
        return next;
      });
      toast.success(
        `已解除 ${entry.targetType.toUpperCase()} ${entry.targetValue} 的黑名单限制`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* 单行合并页头 + 左锚定一体化 h-8 筛选条（确保任意筛选交互 0px 位移） */}
      <AdminPageHeader
        title="黑名单"
        count={headerCount}
        titleIndicator={
          showRefreshing && fetching ? (
            <Loader2
              className="size-3 animate-spin text-ink-muted"
              aria-hidden="true"
            />
          ) : null
        }
        actions={
          <>
            {hasFilters ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="text-ink-secondary hover:text-status-danger"
              >
                <RotateCcw
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                清空筛选
              </Button>
            ) : null}
            <Button size="sm" onClick={openCreateDialog}>
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              新增拉黑
            </Button>
          </>
        }
        filters={
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {/* 左侧锚定：目标类型分段槽 */}
            <div
              role="tablist"
              aria-label="按目标类型筛选黑名单"
              className="inline-flex h-8 items-center rounded-lg border border-line bg-surface-muted/70 p-0.5 max-w-full overflow-x-auto shrink-0"
            >
              {TYPE_FILTER_TABS.map((opt) => {
                const active = typeFilter === opt.value;
                return (
                  <button
                    key={opt.value || "all"}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTypeFilter(opt.value)}
                    className={cn(
                      "inline-flex h-full items-center rounded-md px-3 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-[background-color,color,box-shadow] duration-150",
                      "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                      active
                        ? "bg-surface text-ink font-semibold shadow-card"
                        : "text-ink-secondary hover:text-ink font-medium",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* 紧邻类型分段右侧：定宽搜索框 */}
            <div className="relative w-full sm:w-64 shrink-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="搜索名称、UID、BVID 或拉黑原因"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="搜索名称、ID 或原因..."
                className="flex h-8 w-full rounded-md border border-transparent bg-surface-muted/75 pl-8 pr-7 text-base sm:text-[13px] text-ink placeholder:text-ink-muted transition-[background-color,border-color] duration-150 hover:bg-surface-muted focus:border-line-strong focus:bg-surface focus:outline-none"
              />
              {searchInput ? (
                <button
                  type="button"
                  aria-label="清空搜索词"
                  onClick={() => setSearchInput("")}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded-md text-ink-muted hover:text-ink cursor-pointer"
                >
                  <X
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              ) : null}
            </div>
          </div>
        }
      />

      {/* 一体圆角卡片紧凑行列表 */}
      <section
        className={cn(
          "@container min-w-0 transition-opacity duration-150",
          showRefreshing && fetching && "opacity-65",
        )}
      >
        {showInitialSkeleton ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                aria-hidden="true"
                className="flex flex-col gap-2 @[680px]:flex-row @[680px]:items-center @[680px]:gap-4 px-3.5 py-2.5 min-w-0"
              >
                <div className="flex items-start justify-between gap-2 min-w-0 @[680px]:w-[256px] @[820px]:w-[292px] @[680px]:shrink-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Skeleton className="h-5 w-11 rounded-md shrink-0" />
                      <Skeleton className="h-4 w-36 max-w-[70%]" />
                    </div>
                    <div className="mt-1 pl-[54px]">
                      <Skeleton className="h-3 w-24" />
                    </div>
                  </div>
                  <Skeleton className="mt-0.5 h-3.5 w-24 @[680px]:hidden shrink-0" />
                </div>
                <div className="min-w-0 flex-1">
                  <Skeleton className="h-4 w-48 max-w-[85%]" />
                </div>
                <div className="flex items-center justify-between @[680px]:justify-end gap-2 pt-2 border-t border-line/60 @[680px]:pt-0 @[680px]:border-t-0 shrink-0">
                  <Skeleton className="h-4 w-24 @[680px]:hidden" />
                  <div className="hidden @[680px]:flex @[680px]:w-[128px] justify-end shrink-0">
                    <Skeleton className="h-3.5 w-24" />
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <Skeleton className="hidden @[680px]:block size-7 rounded-md" />
                    <Skeleton className="size-7 rounded-md" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="error"
              message={loadError}
              onRetry={() => void loadEntries()}
            />
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="empty"
              message={
                hasFilters
                  ? "没有匹配当前筛选条件的黑名单记录。"
                  : "当前黑名单为空。"
              }
              action={
                hasFilters ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleResetFilters}
                  >
                    清空筛选
                  </Button>
                ) : (
                  <Button size="sm" onClick={openCreateDialog}>
                    <Plus
                      className="size-3.5"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    新增拉黑
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
            {filteredEntries.map((entry) => {
              const entryKey = getEntryKey(entry);
              const typeLabel = entry.targetType.toUpperCase();
              const targetName = entry.targetName?.trim() || null;
              const externalHref = getExternalHref(
                entry.targetType,
                entry.targetValue,
              );
              const externalLabel = getExternalActionLabel(entry.targetType);
              const isCopied = copiedKey === entryKey;
              const isSyncing = syncingKey === entryKey;
              const isReasonSaving = Boolean(savingReasonKeys[entryKey]);
              const draftReason = reasonDrafts[entryKey] ?? entry.reason ?? "";

              return (
                <article
                  key={entryKey}
                  className="group/block-row flex flex-col gap-2 @[680px]:flex-row @[680px]:items-center @[680px]:gap-4 px-3.5 py-2.5 min-w-0 transition-colors duration-150 hover:bg-surface-muted/35"
                >
                  {/* 左侧主标识槽：有名称时双行垂直对齐，无名称时紧凑单行（窄屏首行右侧保留拉黑时间） */}
                  <div className="flex items-start justify-between gap-2 min-w-0 @[680px]:w-[256px] @[820px]:w-[292px] @[680px]:shrink-0">
                    {targetName ? (
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Badge
                            variant={
                              entry.targetType === "uid"
                                ? "destructive"
                                : "warn"
                            }
                            className="w-11 justify-center font-mono shrink-0"
                          >
                            {typeLabel}
                          </Badge>
                          <span
                            title={targetName}
                            className="min-w-0 truncate text-[13px] font-semibold leading-snug text-ink"
                          >
                            {targetName}
                          </span>
                        </div>
                        <div className="mt-0.5 pl-[54px] flex items-center min-w-0">
                          <button
                            type="button"
                            onClick={() => void handleCopyTarget(entry)}
                            title={`点击复制 ${typeLabel}`}
                            aria-label={`复制 ${typeLabel} ${entry.targetValue}`}
                            className="group/target inline-flex items-center gap-1 min-w-0 max-w-full rounded-sm font-mono text-[11px] tabular-nums text-ink-muted hover:text-ink transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                          >
                            <span className="truncate">
                              {entry.targetType === "uid"
                                ? `UID ${entry.targetValue}`
                                : entry.targetValue}
                            </span>
                            {isCopied ? (
                              <Check
                                className="size-3 shrink-0 text-status-ok"
                                strokeWidth={2}
                                aria-hidden="true"
                              />
                            ) : (
                              <Copy
                                className="size-3 shrink-0 text-ink-muted opacity-0 transition-opacity duration-150 group-hover/target:opacity-80 group-focus-visible/target:opacity-80"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <Badge
                          variant={
                            entry.targetType === "uid" ? "destructive" : "warn"
                          }
                          className="w-11 justify-center font-mono shrink-0"
                        >
                          {typeLabel}
                        </Badge>
                        <button
                          type="button"
                          onClick={() => void handleCopyTarget(entry)}
                          title={`点击复制 ${typeLabel}`}
                          aria-label={`复制 ${typeLabel} ${entry.targetValue}`}
                          className="group/target inline-flex items-center gap-1.5 min-w-0 max-w-full rounded-sm font-mono text-[13px] font-semibold tabular-nums text-ink hover:text-accent transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                        >
                          <span className="truncate">{entry.targetValue}</span>
                          {isCopied ? (
                            <Check
                              className="size-3 shrink-0 text-status-ok"
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                          ) : (
                            <Copy
                              className="size-3 shrink-0 text-ink-muted opacity-0 transition-opacity duration-150 group-hover/target:opacity-80 group-focus-visible/target:opacity-80"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      </div>
                    )}

                    <span
                      title="拉黑时间"
                      className="@[680px]:hidden shrink-0 font-mono text-[11px] leading-5 tabular-nums text-ink-muted"
                    >
                      {formatBeijingDateTime(entry.createdAt)}
                    </span>
                  </div>

                  {/* 中间原因区：Ghost Click-to-Edit 行内直编 */}
                  <div className="min-w-0 flex-1">
                    <div className="group/reason flex items-center h-8 sm:h-7 rounded-md border border-transparent bg-transparent px-2 -mx-2 @[680px]:mx-0 transition-colors duration-150 hover:bg-surface-muted/60 hover:border-line/80 focus-within:bg-surface focus-within:border-line-strong min-w-0">
                      <input
                        id={`block-reason-inline-${entryKey}`}
                        type="text"
                        aria-label={`${typeLabel} ${entry.targetValue} 的拉黑原因`}
                        title={draftReason || undefined}
                        placeholder="添加拉黑原因..."
                        value={draftReason}
                        disabled={isReasonSaving}
                        onChange={(e) => {
                          const value = e.target.value;
                          setReasonDrafts((prev) => ({
                            ...prev,
                            [entryKey]: value,
                          }));
                        }}
                        onBlur={() => void handleInlineReasonCommit(entry)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) {
                            return;
                          }
                          if (e.key === "Enter") {
                            e.preventDefault();
                            e.currentTarget.blur();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            skipBlurCommitRef.current.add(entryKey);
                            setReasonDrafts((prev) => ({
                              ...prev,
                              [entryKey]: entry.reason ?? "",
                            }));
                            e.currentTarget.blur();
                          }
                        }}
                        className="h-full w-full min-w-0 bg-transparent text-base sm:text-xs text-ink-secondary focus:text-ink placeholder:text-ink-muted/60 focus:outline-none disabled:opacity-60"
                      />
                      {isReasonSaving ? (
                        <Loader2
                          className="size-3 ml-1.5 shrink-0 animate-spin text-ink-muted"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <Pencil
                          className="size-3 ml-1.5 shrink-0 text-ink-muted/70 opacity-0 group-hover/block-row:opacity-100 group-hover/reason:opacity-100 group-focus-within/reason:opacity-0 transition-opacity duration-150 pointer-events-none"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>

                  {/* 右侧时间与定槽操作区 */}
                  <div className="flex items-center justify-between @[680px]:justify-end gap-2 pt-2 border-t border-line/60 @[680px]:pt-0 @[680px]:border-t-0 shrink-0 min-w-0">
                    {/* 窄屏底排左侧低噪外链 */}
                    {externalHref ? (
                      <a
                        href={externalHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="@[680px]:hidden inline-flex h-7 items-center gap-1 rounded-md px-1.5 -ml-1.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                      >
                        <ExternalLink
                          className="size-3.5 shrink-0 text-ink-muted"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{externalLabel}</span>
                      </a>
                    ) : (
                      <span className="@[680px]:hidden" aria-hidden="true" />
                    )}

                    {/* 桌面端定宽拉黑时间 */}
                    <span
                      title="拉黑时间"
                      className="hidden @[680px]:block @[680px]:w-[128px] text-right font-mono text-xs tabular-nums text-ink-muted whitespace-nowrap shrink-0"
                    >
                      {formatBeijingDateTime(entry.createdAt)}
                    </span>

                    {/* 行尾操作：快捷外链图标按钮 + 更多操作菜单 */}
                    <div className="flex items-center gap-0.5 shrink-0">
                      {externalHref ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          asChild
                          className="hidden @[680px]:inline-flex size-7 text-ink-muted hover:text-ink"
                        >
                          <a
                            href={externalHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={externalLabel}
                            aria-label={`${externalLabel}：${entry.targetValue}`}
                          >
                            <ExternalLink
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </a>
                        </Button>
                      ) : (
                        <span
                          className="hidden @[680px]:inline-block size-7 shrink-0"
                          aria-hidden="true"
                        />
                      )}

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={isSyncing}
                            aria-label={
                              isSyncing
                                ? `正在同步 ${typeLabel} ${entry.targetValue}`
                                : `更多操作：${typeLabel} ${entry.targetValue}`
                            }
                            className="size-7 text-ink-muted hover:text-ink"
                          >
                            {isSyncing ? (
                              <Loader2
                                className="size-3.5 animate-spin"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            ) : (
                              <MoreHorizontal
                                className="size-4"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            )}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => void handleCopyTarget(entry)}
                          >
                            <Copy
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            {entry.targetType === "uid"
                              ? "复制 UID"
                              : "复制 BVID"}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={isSyncing}
                            onSelect={() => void handleSyncEntry(entry)}
                          >
                            <RefreshCw
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            {entry.targetType === "uid"
                              ? "同步 B 站昵称"
                              : "同步稿件标题"}
                          </DropdownMenuItem>
                          {externalHref ? (
                            <DropdownMenuItem asChild>
                              <a
                                href={externalHref}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <ExternalLink
                                  className="size-3.5"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                {externalLabel}
                              </a>
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => setRemoveTarget(entry)}
                          >
                            <Undo2
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            解除拉黑
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 新增拉黑弹窗 */}
      <Dialog
        open={createOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setCreateOpen(false);
        }}
      >
        <DialogContent size="sm" closeLabel="关闭新增拉黑弹窗">
          <DialogHeader>
            <DialogTitle>新增黑名单与联动清理</DialogTitle>
            <DialogDescription>
              贴入 B 站 UID、空间链接、BV 号或视频链接，自动识别目标类型；下一步将进行不可逆清理确认。
            </DialogDescription>
          </DialogHeader>

          <DialogBody>
            <form
              id="create-blocklist-form"
              onSubmit={handleRequestBlock}
              className="space-y-3.5"
              noValidate
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="block-value"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    拉黑目标 *
                  </label>
                  {parsedTarget && previewExternalHref ? (
                    <a
                      href={previewExternalHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink hover:underline underline-offset-4 transition-colors duration-150"
                    >
                      {parsedTarget.targetType === "uid"
                        ? "打开主页"
                        : "打开视频"}
                      <ExternalLink
                        className="size-3"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </a>
                  ) : null}
                </div>
                <Input
                  id="block-value"
                  autoFocus
                  aria-invalid={Boolean(targetError)}
                  value={targetInput}
                  onChange={(e) => handleTargetInputChange(e.target.value)}
                  placeholder="123456、BV1xx411c7mD 或空间/视频链接"
                  className="font-mono"
                />
                {targetError || (targetInput.trim() && !parsedTarget) ? (
                  <p className="text-xs text-status-danger">
                    {targetError ?? TARGET_PARSE_ERROR}
                  </p>
                ) : parsedTarget ? (
                  <div className="flex items-start gap-2 rounded-md border border-line bg-surface-muted/50 px-2.5 py-2 text-xs leading-relaxed text-ink-secondary">
                    <Badge
                      variant={
                        parsedTarget.targetType === "uid"
                          ? "destructive"
                          : "warn"
                      }
                      className="mt-0.5 font-mono shrink-0"
                    >
                      {parsedTarget.targetType.toUpperCase()}
                    </Badge>
                    <p className="min-w-0">
                      {parsedTarget.targetType === "uid" ? (
                        <>
                          将屏蔽 UP 主{" "}
                          <span className="font-mono font-medium text-ink">
                            {parsedTarget.targetValue}
                          </span>
                          （停用跟踪致谢，清理其录播、切片与课代表目录）
                        </>
                      ) : (
                        <>
                          将屏蔽单条稿件{" "}
                          <span className="font-mono font-medium text-ink">
                            {parsedTarget.targetValue}
                          </span>
                          （删除关联录播与切片，保留作品与场次档案）
                        </>
                      )}
                    </p>
                  </div>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="block-reason"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  原因说明（选填）
                </label>
                <Input
                  id="block-reason"
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder="例如：UP 主来信要求 Opt-out"
                />
              </div>
            </form>
          </DialogBody>

          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setCreateOpen(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              form="create-blocklist-form"
              disabled={!targetInput.trim()}
            >
              <ShieldBan
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              下一步：确认清理
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 拉黑并清理二次确认弹窗 */}
      <AdminConfirmDialog
        open={Boolean(pendingBlock)}
        onOpenChange={(open) => {
          if (!open) setPendingBlock(null);
        }}
        title={`确认拉黑 ${pendingBlock?.targetType.toUpperCase() ?? ""} ${pendingBlock?.targetValue ?? ""}？`}
        description="此操作不可撤销，将在同一事务中执行以下连带清理：停用对应跟踪 UP 及关于页致谢、移除对应贡献者记录、删除关联录播源与切片、清空其课代表目录，并永久拦截后续采集。已收录的作品与直播场次档案本身会完整保留。"
        confirmLabel="确认拉黑并清理"
        variant="destructive"
        busy={submitting}
        onConfirm={handleConfirmBlock}
      />

      {/* 解除拉黑确认弹窗 */}
      <AdminConfirmDialog
        open={Boolean(removeTarget)}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title="确认解除黑名单限制？"
        description={
          <>
            解除 {removeTarget?.targetType.toUpperCase()}{" "}
            {removeTarget?.targetValue}{" "}
            后，该目标将不再被采集与录入拦截（此前已清理的历史录播或切片不会自动恢复）。
          </>
        }
        confirmLabel="确认解除"
        variant="default"
        busy={removing}
        onConfirm={handleConfirmRemove}
      />
    </div>
  );
}
