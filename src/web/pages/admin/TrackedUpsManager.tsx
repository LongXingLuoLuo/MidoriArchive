import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldBan,
  Trash2,
  X,
} from "lucide-react";
import { siteConfig } from "@/config/site.config";
import { normalizeBilibiliUid } from "@/shared/bilibili";
import {
  normalizeTrackedUpRoles,
  type TrackedUpDto,
  type TrackedUpRole,
} from "@/shared/types";
import {
  AdminApiError,
  addBlocklistEntry,
  createTrackedUp,
  deleteTrackedUp,
  listTrackedUps,
  reorderTrackedUpPriority,
  syncTrackedUp,
  updateTrackedUp,
} from "@/web/api/admin";
import { useAdminSession } from "@/web/contexts/AdminHeaderContext";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import {
  AdminConfirmDialog,
  AdminPageHeader,
  AdminStateView,
} from "@/web/components/admin";
import { resolveUserProfileUrl } from "@/web/components/domain";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  TRACKED_UP_ROLES,
  extractErrorMessage,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

const ROLE_FILTER_TABS: readonly { value: TrackedUpRole | ""; label: string }[] =
  [
    { value: "", label: "全部" },
    ...TRACKED_UP_ROLES.map((r) => ({
      value: r,
      label: siteConfig.trackedUpRoles[r].label,
    })),
  ];

const ROLE_CARD_OPTIONS: readonly {
  value: TrackedUpRole;
  label: string;
  description: string;
}[] = [
  {
    value: "archiver",
    label: siteConfig.trackedUpRoles.archiver.label,
    description: "追踪全场直播回放",
  },
  {
    value: "clipper",
    label: siteConfig.trackedUpRoles.clipper.label,
    description: "追踪看剧与高光切片",
  },
];

function formatRolesLabel(roles: readonly TrackedUpRole[]): string {
  const normalized = normalizeTrackedUpRoles(roles);
  return normalized
    .map((role) => siteConfig.trackedUpRoles[role].label)
    .join(" · ");
}

export function TrackedUpsManager() {
  const { user: adminUser } = useAdminSession();
  const isOwner = adminUser?.role === "owner";

  const [roleFilter, setRoleFilter] = useState<TrackedUpRole | "">("");
  const roleFilterRef = useRef<TrackedUpRole | "">(roleFilter);
  roleFilterRef.current = roleFilter;
  const [activeFilter, setActiveFilter] = useState<"" | "1" | "0">("");
  const [searchInput, setSearchInput] = useState("");

  const [items, setItems] = useState<TrackedUpDto[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [showRefreshing, setShowRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 添加跟踪 UP 弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [uidInput, setUidInput] = useState("");
  const [rolesInput, setRolesInput] = useState<TrackedUpRole[]>(["archiver"]);
  const [fallbackName, setFallbackName] = useState("");
  const [showFallbackName, setShowFallbackName] = useState(false);
  const [uidError, setUidError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // 行内操作态与 UID 复制反馈
  const [syncingUid, setSyncingUid] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [savingRolesUids, setSavingRolesUids] = useState<Set<string>>(
    () => new Set(),
  );
  const pendingMutationsRef = useRef<Set<string>>(new Set());
  const [copiedUid, setCopiedUid] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  // 删除 & 快捷拉黑 AlertDialog
  const [deleteTarget, setDeleteTarget] = useState<TrackedUpDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [blockTarget, setBlockTarget] = useState<TrackedUpDto | null>(null);
  const [blockReason, setBlockReason] = useState("");
  const [blocking, setBlocking] = useState(false);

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

  const loadTrackedUps = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setFetching(true);
    setLoadError(null);
    try {
      const data = await listTrackedUps(
        {
          role: roleFilter,
          isActive: activeFilter === "" ? "" : activeFilter === "1",
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setItems(data);
      setHasLoaded(true);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setFetching(false);
    }
  }, [roleFilter, activeFilter]);

  useEffect(() => {
    void loadTrackedUps();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadTrackedUps]);

  const filteredItems = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (up) =>
        up.name.toLowerCase().includes(q) || up.uid.toLowerCase().includes(q),
    );
  }, [items, searchInput]);

  const archiverItems = useMemo(
    () =>
      items
        .filter((up) => normalizeTrackedUpRoles(up.roles).includes("archiver"))
        .sort((a, b) => {
          const pa = a.sourcePriority ?? Number.MAX_SAFE_INTEGER;
          const pb = b.sourcePriority ?? Number.MAX_SAFE_INTEGER;
          return pa - pb;
        }),
    [items],
  );

  const archiverIndexByUid = useMemo(
    () => new Map(archiverItems.map((up, index) => [up.uid, index])),
    [archiverItems],
  );

  const canReorder =
    isOwner &&
    roleFilter !== "clipper" &&
    activeFilter === "" &&
    searchInput.trim() === "";

  const normalizedUid = uidInput.trim()
    ? normalizeBilibiliUid(uidInput)
    : null;

  const handleResetFilters = () => {
    setRoleFilter("");
    setActiveFilter("");
    setSearchInput("");
  };

  const openCreateDialog = () => {
    setUidInput("");
    setRolesInput(roleFilter ? [roleFilter] : ["archiver"]);
    setFallbackName("");
    setShowFallbackName(false);
    setUidError(null);
    setCreateOpen(true);
  };

  const handleToggleCreateRole = (role: TrackedUpRole) => {
    setRolesInput((prev) => {
      if (prev.includes(role)) {
        if (prev.length <= 1) {
          toast.info("至少保留一个角色");
          return prev;
        }
        return prev.filter((r) => r !== role);
      }
      return normalizeTrackedUpRoles([...prev, role]);
    });
  };

  const handleCopyUid = async (uid: string) => {
    let copied = false;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(uid);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied && typeof document !== "undefined") {
      const textarea = document.createElement("textarea");
      textarea.value = uid;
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
      toast.error("复制失败，请手动复制 UID");
      return;
    }

    setCopiedUid(uid);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedUid((prev) => (prev === uid ? null : prev));
      copiedTimerRef.current = null;
    }, 1600);
    toast.success(`已复制 UID ${uid}`);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!normalizedUid) {
      setUidError("请输入纯数字 B 站 UID 或空间链接（space.bilibili.com/数字）");
      return;
    }

    const normalizedRoles = normalizeTrackedUpRoles(rolesInput);
    if (normalizedRoles.length === 0) {
      toast.info("至少保留一个角色");
      return;
    }

    setUidError(null);
    setCreating(true);
    try {
      const created = await createTrackedUp({
        uid: normalizedUid,
        roles: normalizedRoles,
        ...(fallbackName.trim() ? { name: fallbackName.trim() } : {}),
        isActive: true,
        showInThanks: true,
      });
      setCreateOpen(false);
      setUidInput("");
      setFallbackName("");
      setShowFallbackName(false);
      toast.success(
        `已添加${formatRolesLabel(created.roles)}「${created.name}」（UID ${created.uid}）`,
      );
      await loadTrackedUps();
    } catch (err) {
      if (
        err instanceof AdminApiError &&
        (err.status === 404 || err.status === 502)
      ) {
        setShowFallbackName(true);
      }
      toast.error(extractErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const handleToggleField = async (
    up: TrackedUpDto,
    field: "isActive" | "showInThanks",
  ) => {
    const lockKey = `${up.uid}:${field}`;
    if (pendingMutationsRef.current.has(lockKey)) return;
    pendingMutationsRef.current.add(lockKey);
    const prevValue = up[field];
    const nextValue = !prevValue;
    setItems((prev) =>
      prev.map((row) =>
        row.uid === up.uid ? { ...row, [field]: nextValue } : row,
      ),
    );
    try {
      const updated = await updateTrackedUp(up.uid, { [field]: nextValue });
      setItems((prev) =>
        prev.map((row) =>
          row.uid === up.uid
            ? { ...row, [field]: updated[field], updatedAt: updated.updatedAt }
            : row,
        ),
      );
      toast.success(
        field === "isActive"
          ? `已${nextValue ? "开启" : "暂停"}「${updated.name}」的自动巡检`
          : `已${nextValue ? "开启" : "隐藏"}「${updated.name}」关于页致谢`,
      );
      if (field === "isActive" && activeFilter !== "") {
        await loadTrackedUps();
      }
    } catch (err) {
      setItems((prev) =>
        prev.map((row) =>
          row.uid === up.uid ? { ...row, [field]: prevValue } : row,
        ),
      );
      toast.error(extractErrorMessage(err));
    } finally {
      pendingMutationsRef.current.delete(lockKey);
    }
  };

  const handleToggleRole = async (up: TrackedUpDto, role: TrackedUpRole) => {
    const prevRoles = normalizeTrackedUpRoles(up.roles);
    const hasRole = prevRoles.includes(role);
    if (hasRole && prevRoles.length <= 1) {
      toast.info("至少保留一个角色");
      return;
    }
    const nextRoles = hasRole
      ? prevRoles.filter((r) => r !== role)
      : normalizeTrackedUpRoles([...prevRoles, role]);

    const lockKey = `${up.uid}:roles`;
    if (pendingMutationsRef.current.has(lockKey)) return;
    pendingMutationsRef.current.add(lockKey);
    setSavingRolesUids((prev) => {
      const next = new Set(prev);
      next.add(up.uid);
      return next;
    });

    setItems((prev) =>
      prev.map((row) =>
        row.uid === up.uid ? { ...row, roles: nextRoles } : row,
      ),
    );
    try {
      const updated = await updateTrackedUp(up.uid, { roles: nextRoles });
      const updatedRoles = normalizeTrackedUpRoles(updated.roles);
      const currentRoleFilter = roleFilterRef.current;
      setItems((prev) => {
        if (currentRoleFilter && !updatedRoles.includes(currentRoleFilter)) {
          return prev.filter((row) => row.uid !== up.uid);
        }
        return prev.map((row) =>
          row.uid === up.uid ? { ...updated, roles: updatedRoles } : row,
        );
      });
      toast.success(
        `已更新「${updated.name}」角色为${formatRolesLabel(updatedRoles)}`,
      );
    } catch (err) {
      setItems((prev) =>
        prev.map((row) =>
          row.uid === up.uid ? { ...row, roles: prevRoles } : row,
        ),
      );
      toast.error(extractErrorMessage(err));
    } finally {
      pendingMutationsRef.current.delete(lockKey);
      setSavingRolesUids((prev) => {
        if (!prev.has(up.uid)) return prev;
        const next = new Set(prev);
        next.delete(up.uid);
        return next;
      });
    }
  };

  const handleSync = async (up: TrackedUpDto) => {
    setSyncingUid(up.uid);
    try {
      const updated = await syncTrackedUp(up.uid);
      setItems((prev) =>
        prev.map((row) => (row.uid === up.uid ? updated : row)),
      );
      toast.success(`已刷新「${updated.name}」的昵称与头像`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSyncingUid((prev) => (prev === up.uid ? null : prev));
    }
  };

  const handleMoveArchiver = async (index: number, offset: -1 | 1) => {
    if (reordering) return;
    const targetIndex = index + offset;
    if (targetIndex < 0 || targetIndex >= archiverItems.length) return;
    const nextArchivers = [...archiverItems];
    [nextArchivers[index], nextArchivers[targetIndex]] = [
      nextArchivers[targetIndex],
      nextArchivers[index],
    ];
    const nextUids = nextArchivers.map((up) => up.uid);
    setReordering(true);
    try {
      const res = await reorderTrackedUpPriority(nextUids);
      const currentRoleFilter = roleFilterRef.current;
      const syncedItems = currentRoleFilter
        ? res.items.filter((row) =>
            normalizeTrackedUpRoles(row.roles).includes(currentRoleFilter),
          )
        : res.items;
      setItems(syncedItems);
      toast.success("已更新录播源优先级");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setReordering(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      await deleteTrackedUp(target.uid);
      setDeleteTarget(null);
      setItems((prev) => prev.filter((row) => row.uid !== target.uid));
      toast.success(`已从跟踪名单移除「${target.name}」`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmBlock = async () => {
    if (!blockTarget) return;
    const target = blockTarget;
    setBlocking(true);
    try {
      const res = await addBlocklistEntry({
        targetType: "uid",
        targetValue: target.uid,
        targetName: target.name,
        reason: blockReason.trim() || "UP 主拒绝收录或停用",
      });
      setBlockTarget(null);
      setBlockReason("");
      toast.success(
        `已拉黑 UID ${res.item.targetValue}（停用跟踪 ${res.cleaned.trackedUpsDisabled}、移除贡献者 ${res.cleaned.contributorsRemoved}、清理录播 ${res.cleaned.videosRemoved}、切片 ${res.cleaned.clipsRemoved}，作品与场次档案已保留）`,
      );
      await loadTrackedUps();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setBlocking(false);
    }
  };

  const showInitialSkeleton = !hasLoaded && fetching;
  const hasFilters = Boolean(roleFilter || activeFilter || searchInput.trim());

  return (
    <div className="space-y-4 min-w-0">
      {/* 单行合并页头 + 左锚定一体化筛选条（确保任意筛选交互 0px 位移） */}
      <AdminPageHeader
        title="跟踪 UP"
        count={
          hasLoaded && filteredItems.length > 0
            ? `${filteredItems.length} 位`
            : null
        }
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
              添加跟踪 UP
            </Button>
          </>
        }
        filters={
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {/* 左侧锚定：角色分段胶囊 */}
            <div
              role="tablist"
              aria-label="按角色筛选跟踪 UP"
              className="inline-flex h-8 items-center rounded-lg border border-line bg-surface-muted/70 p-0.5 max-w-full overflow-x-auto shrink-0"
            >
              {ROLE_FILTER_TABS.map((tab) => {
                const active = roleFilter === tab.value;
                return (
                  <button
                    key={tab.value || "all"}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setRoleFilter(tab.value)}
                    className={cn(
                      "inline-flex h-full items-center gap-1.5 rounded-md px-3 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-[background-color,color,box-shadow] duration-150",
                      "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                      active
                        ? "bg-surface text-ink font-semibold shadow-card"
                        : "text-ink-secondary hover:text-ink font-medium",
                    )}
                  >
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* 紧邻角色胶囊右侧：位置与宽度相对固定的搜索框 */}
            <div className="relative w-full sm:w-56 xl:w-64 shrink-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="搜索 UP 昵称或 UID"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="搜索 UP 昵称或 UID..."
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

            {/* 紧凑巡检状态筛选 */}
            <div className="w-28 sm:w-32 shrink-0">
              <Select
                value={activeFilter || "all"}
                onValueChange={(val) =>
                  setActiveFilter(val === "all" ? "" : (val as "1" | "0"))
                }
              >
                <SelectTrigger
                  aria-label="按巡检状态筛选"
                  className="h-8 border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部巡检</SelectItem>
                  <SelectItem value="1">巡检开启</SelectItem>
                  <SelectItem value="0">已暂停</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        }
      />

      {roleFilter !== "clipper" ? (
        <p className="text-xs leading-relaxed text-ink-muted">
          主播官方回放默认最高优先；录播 UP 顺序决定同场多录播源时的默认首选。
        </p>
      ) : null}

      {/* 高密度紧凑行列表 */}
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
                className="flex flex-col gap-2.5 @[620px]:flex-row @[620px]:items-center @[620px]:justify-between @[620px]:gap-4 px-3.5 py-2.5 min-w-0"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Skeleton className="size-9 rounded-full shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Skeleton className="h-3.5 w-32 max-w-[60%]" />
                    <Skeleton className="h-3 w-24 max-w-[45%]" />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between @[620px]:flex-nowrap @[620px]:justify-end gap-1.5 @[620px]:gap-2 pt-2 border-t border-line/60 @[620px]:pt-0 @[620px]:border-t-0 shrink-0">
                  <div className="flex flex-wrap items-center gap-1 @[620px]:flex-nowrap @[620px]:gap-2">
                    <div className="@[620px]:w-[148px] flex items-center gap-1 shrink-0">
                      <Skeleton className="h-7 w-16 rounded-md" />
                      <Skeleton className="h-7 w-16 rounded-md" />
                    </div>
                    <div className="@[620px]:w-[92px] flex items-center shrink-0">
                      <Skeleton className="h-7 w-16 rounded-md" />
                    </div>
                    <div className="@[620px]:w-[96px] flex items-center shrink-0">
                      <Skeleton className="h-7 w-20 rounded-md" />
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0 ml-auto @[620px]:ml-0">
                    <Skeleton className="size-7 rounded-md" />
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
              onRetry={() => void loadTrackedUps()}
            />
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="empty"
              message={
                hasFilters
                  ? "没有匹配当前筛选条件的跟踪 UP。"
                  : "暂无跟踪 UP，点击右上角添加即可自动拉取头像与昵称。"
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
                    添加跟踪 UP
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
            {filteredItems.map((up) => {
              const isSyncing = syncingUid === up.uid;
              const isSavingRoles = savingRolesUids.has(up.uid);
              const isCopied = copiedUid === up.uid;
              const profileUrl = resolveUserProfileUrl({ uid: up.uid });
              const activeRoles = normalizeTrackedUpRoles(up.roles);
              const isArchiver = activeRoles.includes("archiver");
              const archiverIndex = archiverIndexByUid.get(up.uid);
              const showPriorityRank =
                roleFilter !== "clipper" &&
                isArchiver &&
                archiverIndex !== undefined;

              return (
                <article
                  key={up.uid}
                  className="group/up-row flex flex-col gap-2.5 @[620px]:flex-row @[620px]:items-center @[620px]:justify-between @[620px]:gap-4 px-3.5 py-2.5 min-w-0 transition-colors duration-150 hover:bg-surface-muted/35"
                >
                  {/* 左侧主信息：36px 头像 + 昵称外链 + 一键复制 UID */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <UploaderAvatar
                      url={up.avatarUrl}
                      name={up.name}
                      size="md"
                      className={cn(
                        "size-9! transition-opacity duration-150",
                        !up.isActive && "opacity-65",
                      )}
                    />

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {showPriorityRank ? (
                          <span
                            title={`录播源优先级第 ${archiverIndex + 1} 位`}
                            className="inline-flex items-center rounded-sm bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none tabular-nums text-accent-soft-text shrink-0"
                          >
                            #{archiverIndex + 1}
                          </span>
                        ) : null}
                        {profileUrl ? (
                          <a
                            href={profileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={up.name}
                            className={cn(
                              "group/up-link inline-flex items-center gap-1 min-w-0 max-w-full rounded-sm text-[13px] font-semibold leading-snug text-ink hover:text-accent hover:underline underline-offset-4 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                              !up.isActive && "opacity-65",
                            )}
                          >
                            <span className="min-w-0 truncate">{up.name}</span>
                            <ExternalLink
                              className="size-3 shrink-0 text-ink-muted opacity-0 transition-[opacity,color] duration-150 group-hover/up-link:opacity-80 group-hover/up-link:text-accent group-focus-visible/up-link:opacity-80"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </a>
                        ) : (
                          <span
                            title={up.name}
                            className={cn(
                              "min-w-0 truncate text-[13px] font-semibold leading-snug text-ink",
                              !up.isActive && "opacity-65",
                            )}
                          >
                            {up.name}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center min-w-0">
                        <button
                          type="button"
                          onClick={() => void handleCopyUid(up.uid)}
                          title="点击复制 UID"
                          aria-label={`复制 UID ${up.uid}`}
                          className="group/uid inline-flex items-center gap-1 rounded-sm font-mono text-[11px] tabular-nums text-ink-muted hover:text-ink transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                        >
                          <span>UID {up.uid}</span>
                          {isCopied ? (
                            <Check
                              key="check"
                              className="size-3 shrink-0 text-status-ok ui-icon-swap-static"
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                          ) : (
                            <Copy
                              key="copy"
                              className="size-3 shrink-0 text-ink-muted opacity-0 transition-opacity duration-150 group-hover/uid:opacity-80 group-focus-visible/uid:opacity-80"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 右侧列对齐控制区：行内角色多选胶囊组 + 巡检状态圆点切换 + 致谢可见切换 + 快捷刷新与更多菜单 */}
                  <div className="flex flex-wrap items-center justify-between @[620px]:flex-nowrap @[620px]:justify-end gap-1.5 @[620px]:gap-2 pt-2 border-t border-line/60 @[620px]:pt-0 @[620px]:border-t-0 shrink-0 min-w-0">
                    <div className="flex flex-wrap items-center gap-1 @[620px]:flex-nowrap @[620px]:gap-2 min-w-0">
                      {/* 角色多选开关胶囊组（不放圆点，严守单行圆点唯一） */}
                      <div
                        role="group"
                        aria-label={`设置「${up.name}」角色`}
                        aria-busy={isSavingRoles}
                        className="@[620px]:w-[148px] flex items-center gap-1 shrink-0"
                      >
                        {TRACKED_UP_ROLES.map((role) => {
                          const activeRoles = normalizeTrackedUpRoles(up.roles);
                          const active = activeRoles.includes(role);
                          const label = siteConfig.trackedUpRoles[role].label;
                          return (
                            <button
                              key={role}
                              type="button"
                              aria-pressed={active}
                              aria-label={label}
                              disabled={isSyncing || isSavingRoles}
                              onClick={() => void handleToggleRole(up, role)}
                              title={
                                isSavingRoles
                                  ? "正在保存角色..."
                                  : active
                                    ? activeRoles.length <= 1
                                      ? `当前为${label}（至少保留一个角色）`
                                      : `点击取消「${label}」角色`
                                    : `点击同时勾选「${label}」角色`
                              }
                              className={cn(
                                "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs transition-[background-color,border-color,color] duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                                active
                                  ? role === "archiver"
                                    ? "border-line bg-accent-soft text-accent-soft-text font-medium"
                                    : "border-line-strong/80 bg-surface-muted text-ink font-medium"
                                  : "border-dashed border-line/70 bg-transparent text-ink-muted/70 font-normal hover:border-line-strong hover:bg-surface-muted/50 hover:text-ink-secondary",
                              )}
                            >
                              {active ? (
                                isSavingRoles ? (
                                  <Loader2
                                    className="size-3 shrink-0 animate-spin"
                                    strokeWidth={2}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Check
                                    className="size-3 shrink-0"
                                    strokeWidth={2}
                                    aria-hidden="true"
                                  />
                                )
                              ) : null}
                              <span>{label}</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* 定时巡检切换槽（单行唯一语义状态圆点） */}
                      <div className="@[620px]:w-[92px] flex items-center shrink-0">
                        <button
                          type="button"
                          aria-pressed={up.isActive}
                          onClick={() => void handleToggleField(up, "isActive")}
                          title={
                            up.isActive
                              ? "当前巡检中，点击暂停自动巡检"
                              : "当前已暂停，点击开启自动巡检"
                          }
                          aria-label={
                            up.isActive
                              ? `暂停「${up.name}」自动巡检`
                              : `开启「${up.name}」自动巡检`
                          }
                          className={cn(
                            "inline-flex h-7 items-center justify-start gap-1.5 rounded-md px-2 text-xs font-medium transition-colors duration-150 cursor-pointer hover:bg-surface-muted disabled:opacity-50 disabled:cursor-not-allowed shrink-0 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                            up.isActive
                              ? "text-ink"
                              : "text-ink-muted hover:text-ink-secondary",
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "size-1.5 rounded-full shrink-0 transition-colors duration-150",
                              up.isActive ? "bg-status-ok" : "bg-ink-muted/50",
                            )}
                          />
                          <span>{up.isActive ? "巡检中" : "已暂停"}</span>
                        </button>
                      </div>

                      {/* 关于页致谢切换槽 */}
                      <div className="@[620px]:w-[96px] flex items-center shrink-0">
                        <button
                          type="button"
                          aria-pressed={up.showInThanks}
                          onClick={() =>
                            void handleToggleField(up, "showInThanks")
                          }
                          title={
                            up.showInThanks
                              ? "当前在关于页致谢展示，点击隐藏"
                              : "当前在关于页致谢隐藏，点击展示"
                          }
                          aria-label={
                            up.showInThanks
                              ? `隐藏「${up.name}」关于页致谢`
                              : `展示「${up.name}」关于页致谢`
                          }
                          className={cn(
                            "inline-flex h-7 items-center justify-start gap-1.5 rounded-md px-2 text-xs font-medium transition-colors duration-150 cursor-pointer hover:bg-surface-muted disabled:opacity-50 disabled:cursor-not-allowed shrink-0 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                            up.showInThanks
                              ? "text-ink-secondary hover:text-ink"
                              : "text-ink-muted/70 hover:text-ink-secondary",
                          )}
                        >
                          {up.showInThanks ? (
                            <Eye
                              className="size-3.5 shrink-0"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          ) : (
                            <EyeOff
                              className="size-3.5 shrink-0"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            {up.showInThanks ? "致谢展示" : "致谢隐藏"}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* 行尾操作：优先级调序（仅 owner）+ 高频刷新快捷图标 + 更多操作菜单 */}
                    <div className="flex items-center gap-0.5 shrink-0 ml-auto @[620px]:ml-0">
                      {canReorder && isArchiver && archiverIndex !== undefined ? (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={
                              reordering || isSyncing || archiverIndex === 0
                            }
                            title="上移录播源优先级"
                            aria-label={`上移「${up.name}」录播源优先级`}
                            onClick={() =>
                              void handleMoveArchiver(archiverIndex, -1)
                            }
                            className="size-7 text-ink-muted hover:text-ink"
                          >
                            <ArrowUp
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={
                              reordering ||
                              isSyncing ||
                              archiverIndex === archiverItems.length - 1
                            }
                            title="下移录播源优先级"
                            aria-label={`下移「${up.name}」录播源优先级`}
                            onClick={() =>
                              void handleMoveArchiver(archiverIndex, 1)
                            }
                            className="size-7 text-ink-muted hover:text-ink"
                          >
                            <ArrowDown
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </Button>
                        </>
                      ) : null}

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={isSyncing}
                        title="刷新昵称与头像"
                        aria-label={`刷新「${up.name}」的昵称与头像`}
                        onClick={() => void handleSync(up)}
                        className="size-7 text-ink-muted hover:text-ink"
                      >
                        {isSyncing ? (
                          <Loader2
                            className="size-3.5 animate-spin"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : (
                          <RefreshCw
                            className="size-3.5"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        )}
                      </Button>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={isSyncing}
                            aria-label={`更多操作：${up.name}`}
                            className="size-7 text-ink-muted hover:text-ink"
                          >
                            <MoreHorizontal
                              className="size-4"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => void handleSync(up)}
                          >
                            <RefreshCw
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            刷新昵称与头像
                          </DropdownMenuItem>
                          {profileUrl ? (
                            <DropdownMenuItem asChild>
                              <a
                                href={profileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <ExternalLink
                                  className="size-3.5"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                打开 B 站空间
                              </a>
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => {
                              setBlockTarget(up);
                              setBlockReason("");
                            }}
                          >
                            <ShieldBan
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            拉黑并清理
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => setDeleteTarget(up)}
                          >
                            <Trash2
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            移出跟踪名单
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

      {/* 添加跟踪 UP 弹窗 */}
      <Dialog
        open={createOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !creating) setCreateOpen(false);
        }}
      >
        <DialogContent size="sm" closeLabel="关闭添加跟踪 UP 弹窗">
          <DialogHeader>
            <DialogTitle>添加跟踪 UP</DialogTitle>
            <DialogDescription>
              贴入 B 站 UID 或空间链接，自动拉取昵称与头像入库，不设权重等级。
            </DialogDescription>
          </DialogHeader>

          <DialogBody>
            <form
              id="create-tracked-up-form"
              onSubmit={handleCreate}
              className="space-y-3.5"
              noValidate
            >
              <div className="space-y-1">
                <label
                  htmlFor="tracked-uid-input"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  B 站 UID 或空间链接 *
                </label>
                <Input
                  id="tracked-uid-input"
                  autoFocus
                  aria-invalid={Boolean(uidError)}
                  value={uidInput}
                  disabled={creating}
                  onChange={(e) => {
                    setUidInput(e.target.value);
                    if (uidError) setUidError(null);
                  }}
                  placeholder="123456 或 https://space.bilibili.com/123456"
                  className="font-mono"
                />
                {uidError ? (
                  <p className="text-xs text-status-danger">{uidError}</p>
                ) : uidInput.trim() ? (
                  normalizedUid ? (
                    <p className="text-xs font-mono text-status-ok">
                      已识别 UID：{normalizedUid}
                    </p>
                  ) : (
                    <p className="text-xs text-status-danger">
                      无法识别 UID，请输入纯数字或 B 站空间链接
                    </p>
                  )
                ) : null}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    id="tracked-role-label"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    角色分工
                  </span>
                  <span className="text-[11px] text-ink-muted">
                    可多选，至少保留 1 项
                  </span>
                </div>
                <div
                  role="group"
                  aria-labelledby="tracked-role-label"
                  className="grid grid-cols-2 gap-2"
                >
                  {ROLE_CARD_OPTIONS.map((option) => {
                    const selected = rolesInput.includes(option.value);
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="checkbox"
                        aria-checked={selected}
                        disabled={creating}
                        onClick={() => handleToggleCreateRole(option.value)}
                        className={cn(
                          "relative flex flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left transition-[background-color,border-color,color] duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
                          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                          selected
                            ? "border-line-strong bg-surface-muted/75 text-ink"
                            : "border-line bg-surface text-ink-secondary hover:border-line-strong/70 hover:bg-surface-muted/40 hover:text-ink",
                        )}
                      >
                        <span className="flex w-full items-center justify-between gap-2 text-xs font-semibold leading-snug">
                          <span>{option.label}</span>
                          <span
                            aria-hidden="true"
                            className={cn(
                              "inline-flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-150",
                              selected
                                ? "border-accent bg-accent text-accent-ink"
                                : "border-line-strong/70 bg-transparent",
                            )}
                          >
                            {selected ? (
                              <Check className="size-2.5" strokeWidth={2.5} />
                            ) : null}
                          </span>
                        </span>
                        <span className="text-[11px] leading-snug text-ink-muted">
                          {option.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => setShowFallbackName((prev) => !prev)}
                  className="text-xs text-ink-muted hover:text-ink underline-offset-4 hover:underline cursor-pointer"
                >
                  {showFallbackName
                    ? "收起兜底昵称"
                    : "B 站接口异常？手填兜底昵称"}
                </button>
              </div>

              {showFallbackName ? (
                <div className="space-y-1 border-t border-line pt-3">
                  <label
                    htmlFor="tracked-fallback-name"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    兜底昵称（仅在拉取 B 站资料失败时使用）
                  </label>
                  <Input
                    id="tracked-fallback-name"
                    value={fallbackName}
                    disabled={creating}
                    onChange={(e) => setFallbackName(e.target.value)}
                    placeholder="手动输入 UP 主昵称"
                  />
                </div>
              ) : null}
            </form>
          </DialogBody>

          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              size="sm"
              form="create-tracked-up-form"
              disabled={creating || !uidInput.trim()}
            >
              {creating ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              拉取并添加
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认弹窗 */}
      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="确认移出跟踪 UP 名单？"
        description={
          <>
            将移出「{deleteTarget?.name}」（UID {deleteTarget?.uid}
            ），后续不再自动巡检，也不会出现在关于页致谢（已收录的录播不受影响；如需连带清理并防复抓请使用「拉黑并清理」）。
          </>
        }
        confirmLabel="确认移除"
        variant="destructive"
        busy={deleting}
        onConfirm={handleConfirmDelete}
      />

      {/* 快捷拉黑确认 AlertDialog */}
      <AlertDialog
        open={Boolean(blockTarget)}
        onOpenChange={(open) => {
          if (!open && !blocking) setBlockTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              确认拉黑并清理「{blockTarget?.name}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              即将把 UID {blockTarget?.uid}{" "}
              写入防复抓黑名单并不可逆执行连带清理：停用跟踪与致谢、移除对应贡献者、删除其名下全部录播源、切片及课代表目录（作品与直播场次档案本身会完整保留）。
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-1">
            <label
              htmlFor="quick-block-reason"
              className="block text-xs font-medium text-ink-secondary"
            >
              拉黑原因（选填，留档备查）
            </label>
            <Input
              id="quick-block-reason"
              value={blockReason}
              disabled={blocking}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder="例如：UP 主来信要求拒绝收录（Opt-out）"
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={blocking}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={blocking}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmBlock();
              }}
            >
              {blocking ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              确认拉黑并清理
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
