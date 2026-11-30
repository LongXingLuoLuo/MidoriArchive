import {
  useCallback,
  useEffect,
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
  ShieldBan,
  Trash2,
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
  Badge,
  Button,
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

export function TrackedUpsManager() {
  const [roleFilter, setRoleFilter] = useState<TrackedUpRole | "">("");
  const [activeFilter, setActiveFilter] = useState<"" | "1" | "0">("");

  const [items, setItems] = useState<TrackedUpDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 顶部快速添加表单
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

  const normalizedUid = uidInput.trim()
    ? normalizeBilibiliUid(uidInput)
    : null;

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

  return (
    <div className="space-y-5 min-w-0">
      {/* 顶部快速添加卡片 */}
      <section className="rounded-card border border-line bg-surface p-4 sm:p-5 space-y-3.5">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-ink">跟踪 UP 名单</h2>
          <p className="text-xs text-ink-muted">
            贴入 B 站 UID 或空间链接自动提取并拉取昵称与头像入库，不设权重等级。
          </p>
        </div>

        <form onSubmit={handleCreate} className="space-y-3" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
            <div className="sm:col-span-5 space-y-1">
              <label
                htmlFor="tracked-uid-input"
                className="block text-xs font-medium text-ink-secondary"
              >
                B 站 UID 或空间链接 *
              </label>
              <Input
                id="tracked-uid-input"
                aria-invalid={Boolean(uidError)}
                value={uidInput}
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

            <div className="sm:col-span-4 space-y-1">
              <label className="block text-xs font-medium text-ink-secondary">
                角色分工
              </label>
              <Select
                value={roleInput}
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

            <div className="sm:col-span-3 sm:pt-5">
              <Button
                type="submit"
                disabled={creating || !uidInput.trim()}
                className="w-full"
              >
                {creating ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                拉取并添加
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-end">
            <Button
              variant="link"
              size="sm"
              onClick={() => setShowFallbackName((prev) => !prev)}
              className="text-xs text-ink-muted hover:text-accent"
            >
              {showFallbackName ? "收起兜底昵称" : "接口异常？手填兜底昵称"}
            </Button>
          </div>

          {showFallbackName ? (
            <div className="sm:max-w-md space-y-1 border-t border-line pt-3">
              <label
                htmlFor="tracked-fallback-name"
                className="block text-xs font-medium text-ink-secondary"
              >
                兜底昵称（仅在拉取 B 站资料失败时使用）
              </label>
              <Input
                id="tracked-fallback-name"
                value={fallbackName}
                onChange={(e) => setFallbackName(e.target.value)}
                placeholder="手动输入 UP 主昵称"
              />
            </div>
          ) : null}
        </form>
      </section>

      {/* 筛选栏 + 列表 */}
      <section className="space-y-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="按角色筛选跟踪 UP"
              className="inline-flex items-center gap-1 rounded-control border border-line bg-surface-muted p-1"
            >
              <button
                type="button"
                onClick={() => setRoleFilter("")}
                className={cn(
                  "px-2.5 py-1 text-xs rounded-control cursor-pointer transition-colors",
                  roleFilter === ""
                    ? "bg-surface text-ink font-medium shadow-card"
                    : "text-ink-secondary hover:text-ink",
                )}
              >
                全部角色
              </button>
              {TRACKED_UP_ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => setRoleFilter(role)}
                  className={cn(
                    "px-2.5 py-1 text-xs rounded-control cursor-pointer transition-colors",
                    roleFilter === role
                      ? "bg-surface text-ink font-medium shadow-card"
                      : "text-ink-secondary hover:text-ink",
                  )}
                >
                  {siteConfig.trackedUpRoles[role].label}
                </button>
              ))}
            </div>

            <div className="w-36">
              <Select
                value={activeFilter || "all"}
                onValueChange={(val) =>
                  setActiveFilter(val === "all" ? "" : (val as "1" | "0"))
                }
              >
                <SelectTrigger aria-label="按巡检状态筛选" className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部巡检状态</SelectItem>
                  <SelectItem value="1">巡检开启</SelectItem>
                  <SelectItem value="0">已暂停巡检</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <span className="text-xs text-ink-muted tabular-nums">
            {loading ? "加载中..." : `共 ${items.length} 位跟踪 UP`}
          </span>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-card border border-line bg-surface p-4 space-y-3"
              >
                <div className="flex items-center gap-3">
                  <Skeleton className="size-11 rounded-pill shrink-0" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3.5 w-24" />
                  </div>
                </div>
                <Skeleton className="h-8 w-full" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="rounded-card border border-line bg-surface p-8 text-center space-y-3">
            <AlertCircle
              className="mx-auto size-6 text-status-danger"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-sm text-ink-secondary">{loadError}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadTrackedUps()}
            >
              <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
              重试
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-card border border-line bg-surface p-10 text-center space-y-2">
            <p className="text-sm text-ink-secondary">
              {roleFilter || activeFilter
                ? "没有匹配当前筛选条件的跟踪 UP。"
                : "暂无跟踪 UP，在上方贴入 UID 即可拉取入库。"}
            </p>
            {roleFilter || activeFilter ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setRoleFilter("");
                  setActiveFilter("");
                }}
              >
                清空筛选
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {items.map((up) => {
              const isBusy = busyUid === up.uid;
              const isSyncing = syncingUid === up.uid;
              return (
                <article
                  key={up.uid}
                  className="rounded-card border border-line bg-surface p-4 space-y-3.5 min-w-0"
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <UploaderAvatar
                        url={up.avatarUrl}
                        name={up.name}
                        size="md"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <a
                            href={buildBilibiliSpaceUrl(up.uid)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sm font-semibold text-ink hover:text-accent transition-colors truncate"
                          >
                            <span className="truncate">{up.name}</span>
                            <ExternalLink
                              className="size-3.5 shrink-0 text-ink-muted"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </a>
                          <Badge
                            variant={TRACKED_UP_ROLE_META[up.role].variant}
                            className="shrink-0"
                          >
                            {TRACKED_UP_ROLE_META[up.role].label}
                          </Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-mono tabular-nums text-ink-muted">
                            UID {up.uid}
                          </span>
                          <div className="w-24">
                            <Select
                              value={up.role}
                              disabled={isBusy || isSyncing}
                              onValueChange={(val) =>
                                void handleRoleChange(up, val as TrackedUpRole)
                              }
                            >
                              <SelectTrigger
                                aria-label={`切换「${up.name}」角色`}
                                className="h-7 text-xs"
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
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={isBusy || isSyncing}
                        onClick={() => void handleSync(up)}
                        aria-label={`刷新「${up.name}」昵称与头像`}
                        className="size-8"
                      >
                        {isSyncing ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <RefreshCw className="size-4" strokeWidth={1.75} />
                        )}
                      </Button>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={isBusy || isSyncing}
                            aria-label={`更多操作：${up.name}`}
                            className="size-8"
                          >
                            <MoreHorizontal className="size-4" strokeWidth={1.75} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => void handleSync(up)}
                          >
                            <RefreshCw className="size-4" strokeWidth={1.75} />
                            刷新昵称与头像
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => {
                              setBlockTarget(up);
                              setBlockReason("");
                            }}
                          >
                            <ShieldBan className="size-4" strokeWidth={1.75} />
                            拉黑并清理
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => setDeleteTarget(up)}
                          >
                            <Trash2 className="size-4" strokeWidth={1.75} />
                            移出跟踪名单
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  {/* 行内 Switch 即时切换巡检与致谢 */}
                  <div className="border-t border-line pt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <Switch
                        checked={up.isActive}
                        disabled={isBusy}
                        onCheckedChange={() =>
                          void handleToggleField(up, "isActive")
                        }
                      />
                      <span
                        className={
                          up.isActive ? "text-ink font-medium" : "text-ink-muted"
                        }
                      >
                        巡检{up.isActive ? "开启" : "暂停"}
                      </span>
                    </label>

                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <Switch
                        checked={up.showInThanks}
                        disabled={isBusy}
                        onCheckedChange={() =>
                          void handleToggleField(up, "showInThanks")
                        }
                      />
                      <span
                        className={
                          up.showInThanks
                            ? "text-ink font-medium"
                            : "text-ink-muted"
                        }
                      >
                        关于页致谢{up.showInThanks ? "展示" : "隐藏"}
                      </span>
                    </label>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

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
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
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
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              确认拉黑并清理
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
