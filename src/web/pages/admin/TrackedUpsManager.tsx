import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  ShieldBan,
  Trash2,
  X,
} from "lucide-react";
import { siteConfig } from "@/config/site.config";
import {
  buildBilibiliSpaceUrl,
  normalizeBilibiliUid,
} from "@/shared/bilibili";
import type { TrackedUpDto, TrackedUpRole } from "@/shared/types";
import {
  AdminApiError,
  addBlocklistEntry,
  createTrackedUp,
  deleteTrackedUp,
  listTrackedUps,
  syncTrackedUp,
  updateTrackedUp,
} from "@/web/api/admin";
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
  Switch,
  toast,
} from "@/web/components/ui";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { cn } from "@/web/lib/utils";
import {
  TRACKED_UP_ROLES,
  TRACKED_UP_ROLE_META,
  extractErrorMessage,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

const TRACKED_GRID_COLS =
  "lg:grid lg:grid-cols-[minmax(0,1.6fr)_120px_132px_132px_40px] lg:items-center lg:gap-4";

export function TrackedUpsManager() {
  const [roleFilter, setRoleFilter] = useState<TrackedUpRole | "">("");
  const [activeFilter, setActiveFilter] = useState<"" | "1" | "0">("");
  const [searchInput, setSearchInput] = useState("");

  const [items, setItems] = useState<TrackedUpDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 添加跟踪 UP 弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [uidInput, setUidInput] = useState("");
  const [roleInput, setRoleInput] = useState<TrackedUpRole>("archiver");
  const [fallbackName, setFallbackName] = useState("");
  const [showFallbackName, setShowFallbackName] = useState(false);
  const [uidError, setUidError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // 行内操作态
  const [syncingUid, setSyncingUid] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  // 删除 & 快捷拉黑 AlertDialog
  const [deleteTarget, setDeleteTarget] = useState<TrackedUpDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [blockTarget, setBlockTarget] = useState<TrackedUpDto | null>(null);
  const [blockReason, setBlockReason] = useState("");
  const [blocking, setBlocking] = useState(false);

  const loadTrackedUps = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setLoadError(null);
    try {
      const data = await listTrackedUps(
        {
          role: roleFilter,
          isActive: activeFilter === "" ? "" : activeFilter === "1",
        },
        controller.signal,
      );
      setItems(data);
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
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

  const normalizedUid = uidInput.trim()
    ? normalizeBilibiliUid(uidInput)
    : null;

  const openCreateDialog = () => {
    setUidInput("");
    setRoleInput(roleFilter || "archiver");
    setFallbackName("");
    setShowFallbackName(false);
    setUidError(null);
    setCreateOpen(true);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!normalizedUid) {
      setUidError("请输入纯数字 B 站 UID 或空间链接（space.bilibili.com/数字）");
      return;
    }

    setUidError(null);
    setCreating(true);
    try {
      const created = await createTrackedUp({
        uid: normalizedUid,
        role: roleInput,
        ...(fallbackName.trim() ? { name: fallbackName.trim() } : {}),
        isActive: true,
        showInThanks: true,
      });
      setCreateOpen(false);
      setUidInput("");
      setFallbackName("");
      setShowFallbackName(false);
      toast.success(
        `已添加${siteConfig.trackedUpRoles[created.role].label}「${created.name}」（UID ${created.uid}）`,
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
    const nextValue = !up[field];
    setBusyUid(up.uid);
    setItems((prev) =>
      prev.map((row) =>
        row.uid === up.uid ? { ...row, [field]: nextValue } : row,
      ),
    );
    try {
      const updated = await updateTrackedUp(up.uid, { [field]: nextValue });
      setItems((prev) =>
        prev.map((row) => (row.uid === up.uid ? updated : row)),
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
      setItems((prev) => prev.map((row) => (row.uid === up.uid ? up : row)));
      toast.error(extractErrorMessage(err));
    } finally {
      setBusyUid(null);
    }
  };

  const handleRoleChange = async (up: TrackedUpDto, nextRole: TrackedUpRole) => {
    if (up.role === nextRole) return;
    setBusyUid(up.uid);
    try {
      const updated = await updateTrackedUp(up.uid, { role: nextRole });
      setItems((prev) =>
        prev.map((row) => (row.uid === up.uid ? updated : row)),
      );
      toast.success(
        `已将「${updated.name}」切换为${siteConfig.trackedUpRoles[nextRole].label}`,
      );
      if (roleFilter && roleFilter !== nextRole) {
        await loadTrackedUps();
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setBusyUid(null);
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
      setSyncingUid(null);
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

  const hasFilters = Boolean(roleFilter || activeFilter || searchInput.trim());

  return (
    <div className="space-y-4 min-w-0">
      {/* 顶部页头行：标题 + 角色下划线切换 + 添加主按钮 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-line pb-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:gap-6 min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-ink shrink-0">
            跟踪 UP
          </h1>

          <div
            role="tablist"
            aria-label="按角色筛选跟踪 UP"
            className="flex items-center gap-4 -mb-3 sm:-mb-[13px]"
          >
            {(
              [
                { value: "", label: "全部" },
                ...TRACKED_UP_ROLES.map((r) => ({
                  value: r,
                  label: siteConfig.trackedUpRoles[r].label,
                })),
              ] as const
            ).map((tab) => {
              const active = roleFilter === tab.value;
              return (
                <button
                  key={tab.value || "all"}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setRoleFilter(tab.value)}
                  className={cn(
                    "relative pb-3 text-[13px] whitespace-nowrap cursor-pointer transition-colors duration-150",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    active
                      ? "text-ink font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-accent"
                      : "text-ink-muted hover:text-ink font-normal",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <Button
          onClick={openCreateDialog}
          className="shrink-0 self-start sm:self-auto"
        >
          <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
          添加跟踪 UP
        </Button>
      </div>

      {/* 第二行极简工具条：浅底搜索 + 巡检状态筛选 + 统计数 */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm min-w-0">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="搜索 UP 主名称或 UID"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="搜索 UP 主昵称或 UID..."
            className="flex h-8 w-full rounded-md border border-transparent bg-surface-muted/70 pl-8 pr-7 text-base sm:text-[13px] text-ink placeholder:text-ink-muted transition-[background-color,border-color] duration-150 hover:bg-surface-muted focus-visible:border-line-strong focus-visible:bg-surface focus-visible:outline-none"
          />
          {searchInput ? (
            <button
              type="button"
              aria-label="清空搜索词"
              onClick={() => setSearchInput("")}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded-md text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="w-32">
            <Select
              value={activeFilter || "all"}
              onValueChange={(val) =>
                setActiveFilter(val === "all" ? "" : (val as "1" | "0"))
              }
            >
              <SelectTrigger
                aria-label="按巡检状态筛选"
                className="border-transparent bg-surface-muted/70 shadow-none hover:bg-surface-muted"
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

          {hasFilters ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setRoleFilter("");
                setActiveFilter("");
                setSearchInput("");
              }}
            >
              清空筛选
            </Button>
          ) : null}

          <span className="text-xs font-mono tabular-nums text-ink-muted">
            {loading ? "..." : `${filteredItems.length} 位`}
          </span>
        </div>
      </div>

      {/* 去套盒 1px 横线对齐表 */}
      <section className="min-w-0 border-t border-line">
        {loading ? (
          <>
            <div
              className={cn(
                "hidden px-2 py-2 border-b border-line text-xs font-medium text-ink-muted",
                TRACKED_GRID_COLS,
              )}
            >
              <span>UP 主</span>
              <span>角色</span>
              <span>定时巡检</span>
              <span>关于页致谢</span>
              <span className="text-right">操作</span>
            </div>
            <div className="divide-y divide-line">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div
                  key={idx}
                  className={cn(
                    "px-2 py-3 flex items-center justify-between gap-3",
                    TRACKED_GRID_COLS,
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Skeleton className="size-8 rounded-full shrink-0" />
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-3.5 w-32" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                  </div>
                  <Skeleton className="h-7 w-24 hidden lg:block" />
                  <Skeleton className="h-5 w-16 hidden lg:block" />
                  <Skeleton className="h-5 w-16 hidden lg:block" />
                  <Skeleton className="size-7 ml-auto" />
                </div>
              ))}
            </div>
          </>
        ) : loadError ? (
          <div className="py-12 text-center space-y-3">
            <AlertCircle
              className="mx-auto size-5 text-status-danger"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-[13px] text-ink-secondary">{loadError}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadTrackedUps()}
            >
              <RefreshCw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              重试
            </Button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-14 text-center space-y-3">
            <p className="text-[13px] text-ink-secondary">
              {hasFilters
                ? "没有匹配当前筛选条件的跟踪 UP。"
                : "暂无跟踪 UP，点击右上角添加即可自动拉取头像与昵称。"}
            </p>
            <div>
              {hasFilters ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRoleFilter("");
                    setActiveFilter("");
                    setSearchInput("");
                  }}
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
              )}
            </div>
          </div>
        ) : (
          <>
            <div
              className={cn(
                "hidden px-2 py-2 border-b border-line text-xs font-medium text-ink-muted",
                TRACKED_GRID_COLS,
              )}
            >
              <span>UP 主</span>
              <span>角色</span>
              <span>定时巡检</span>
              <span>关于页致谢</span>
              <span className="text-right">操作</span>
            </div>

            <div className="divide-y divide-line border-b border-line">
              {filteredItems.map((up) => {
                const isBusy = busyUid === up.uid;
                const isSyncing = syncingUid === up.uid;

                return (
                  <div
                    key={up.uid}
                    className={cn(
                      "px-2 py-2.5 flex flex-col gap-2.5 transition-colors duration-150 hover:bg-surface-muted/50 min-w-0",
                      TRACKED_GRID_COLS,
                    )}
                  >
                    {/* 第 1 列：头像 + 名称 + UID */}
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <UploaderAvatar
                          url={up.avatarUrl}
                          name={up.name}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <a
                            href={buildBilibiliSpaceUrl(up.uid)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[13px] font-medium text-ink hover:underline underline-offset-4 max-w-full"
                          >
                            <span className="truncate">{up.name}</span>
                            <ExternalLink
                              className="size-3 shrink-0 text-ink-muted"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </a>
                          <p className="text-[11px] font-mono tabular-nums text-ink-muted">
                            UID {up.uid}
                          </p>
                        </div>
                      </div>

                      {/* 移动端右侧操作按钮 */}
                      <div className="lg:hidden shrink-0">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={isBusy || isSyncing}
                              aria-label={`更多操作：${up.name}`}
                              className="size-7 text-ink-muted hover:text-ink"
                            >
                              {isSyncing ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <MoreHorizontal
                                  className="size-4"
                                  strokeWidth={1.75}
                                />
                              )}
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onSelect={() => void handleSync(up)}
                            >
                              <RefreshCw
                                className="size-3.5"
                                strokeWidth={1.75}
                              />
                              刷新昵称与头像
                            </DropdownMenuItem>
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
                              />
                              拉黑并清理
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onSelect={() => setDeleteTarget(up)}
                            >
                              <Trash2 className="size-3.5" strokeWidth={1.75} />
                              移出跟踪名单
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>

                    {/* 第 2 列：角色 */}
                    <div className="flex flex-wrap items-center gap-3 pl-10 lg:pl-0 lg:contents">
                      <div className="w-24 shrink-0">
                        <Select
                          value={up.role}
                          disabled={isBusy || isSyncing}
                          onValueChange={(val) =>
                            void handleRoleChange(up, val as TrackedUpRole)
                          }
                        >
                          <SelectTrigger
                            aria-label={`切换「${up.name}」角色`}
                            className="h-7 text-xs border-transparent bg-surface-muted/70 shadow-none hover:bg-surface-muted"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {TRACKED_UP_ROLES.map((r) => (
                              <SelectItem key={r} value={r}>
                                {siteConfig.trackedUpRoles[r].label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {/* 第 3 列：定时巡检 Switch */}
                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none">
                        <Switch
                          checked={up.isActive}
                          disabled={isBusy}
                          onCheckedChange={() =>
                            void handleToggleField(up, "isActive")
                          }
                        />
                        <span
                          className={
                            up.isActive ? "text-ink" : "text-ink-muted"
                          }
                        >
                          <span className="lg:hidden">巡检</span>
                          {up.isActive ? "开启" : "暂停"}
                        </span>
                      </label>

                      {/* 第 4 列：关于页致谢 Switch */}
                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none">
                        <Switch
                          checked={up.showInThanks}
                          disabled={isBusy}
                          onCheckedChange={() =>
                            void handleToggleField(up, "showInThanks")
                          }
                        />
                        <span
                          className={
                            up.showInThanks ? "text-ink" : "text-ink-muted"
                          }
                        >
                          <span className="lg:hidden">致谢</span>
                          {up.showInThanks ? "展示" : "隐藏"}
                        </span>
                      </label>
                    </div>

                    {/* 第 5 列（桌面端）：操作 ··· */}
                    <div className="hidden lg:flex justify-end">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={isBusy || isSyncing}
                            aria-label={`更多操作：${up.name}`}
                            className="size-7 text-ink-muted hover:text-ink"
                          >
                            {isSyncing ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <MoreHorizontal
                                className="size-4"
                                strokeWidth={1.75}
                              />
                            )}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => void handleSync(up)}
                          >
                            <RefreshCw
                              className="size-3.5"
                              strokeWidth={1.75}
                            />
                            刷新昵称与头像
                          </DropdownMenuItem>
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
                            />
                            拉黑并清理
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => setDeleteTarget(up)}
                          >
                            <Trash2 className="size-3.5" strokeWidth={1.75} />
                            移出跟踪名单
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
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

              <div className="space-y-1">
                <label className="block text-xs font-medium text-ink-secondary">
                  角色分工
                </label>
                <Select
                  value={roleInput}
                  disabled={creating}
                  onValueChange={(val) => setRoleInput(val as TrackedUpRole)}
                >
                  <SelectTrigger aria-label="选择角色分工">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TRACKED_UP_ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {TRACKED_UP_ROLE_META[r].description}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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

      {/* 删除确认 AlertDialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认移出跟踪 UP 名单？</AlertDialogTitle>
            <AlertDialogDescription>
              将移出「{deleteTarget?.name}」（UID {deleteTarget?.uid}
              ），后续不再自动巡检，也不会出现在关于页致谢（已收录的录播不受影响；如需连带清理并防复抓请使用「拉黑并清理」）。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
            >
              {deleting ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              确认移除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
