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
  Plus,
  RefreshCw,
  ShieldBan,
  Undo2,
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
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
  extractErrorMessage,
  formatBeijingDateTime,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

const BLOCKLIST_GRID_COLS =
  "lg:grid lg:grid-cols-[80px_minmax(0,1fr)_minmax(0,1.5fr)_148px_88px] lg:items-center lg:gap-4";

export function BlocklistManager() {
  const [typeFilter, setTypeFilter] = useState<BlocklistTargetType | "">("");
  const [entries, setEntries] = useState<BlocklistEntryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 新增拉黑弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [targetType, setTargetType] = useState<BlocklistTargetType>("uid");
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

  const loadEntries = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setLoadError(null);
    try {
      const items = await listBlocklist(typeFilter, controller.signal);
      setEntries(items);
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [typeFilter]);

  useEffect(() => {
    void loadEntries();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadEntries]);

  const normalizedValue = targetInput.trim()
    ? targetType === "uid"
      ? normalizeBilibiliUid(targetInput)
      : normalizeBvid(targetInput)
    : null;

  const openCreateDialog = () => {
    setTargetType(typeFilter || "uid");
    setTargetInput("");
    setReasonInput("");
    setTargetError(null);
    setCreateOpen(true);
  };

  const handleRequestBlock = (e: FormEvent) => {
    e.preventDefault();
    if (!normalizedValue) {
      setTargetError(
        targetType === "uid"
          ? "请输入有效的 B 站 UID（纯数字）或空间链接"
          : "请输入有效的 BV 号（如 BV1xx411c7mD）或 B 站视频链接",
      );
      return;
    }
    setTargetError(null);
    setCreateOpen(false);
    setPendingBlock({
      targetType,
      targetValue: normalizedValue,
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
    setRemoving(true);
    try {
      await removeBlocklistEntry(entry.targetType, entry.targetValue);
      setRemoveTarget(null);
      setEntries((prev) =>
        prev.filter(
          (row) =>
            !(
              row.targetType === entry.targetType &&
              row.targetValue === entry.targetValue
            ),
        ),
      );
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
      {/* 顶部页头行：标题 + 类型下划线切换 + 新增拉黑主按钮 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-line pb-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:gap-6 min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-ink shrink-0">
            黑名单
          </h1>

          <div
            role="tablist"
            aria-label="按目标类型筛选黑名单"
            className="flex items-center gap-4 -mb-3 sm:-mb-[13px]"
          >
            {(
              [
                { value: "", label: "全部" },
                { value: "uid", label: "UID" },
                { value: "bvid", label: "BVID" },
              ] as const
            ).map((opt) => {
              const active = typeFilter === opt.value;
              return (
                <button
                  key={opt.value || "all"}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTypeFilter(opt.value)}
                  className={cn(
                    "relative pb-3 text-[13px] whitespace-nowrap cursor-pointer transition-colors duration-150",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    active
                      ? "text-ink font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-accent"
                      : "text-ink-muted hover:text-ink font-normal",
                  )}
                >
                  {opt.label}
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
          新增拉黑
        </Button>
      </div>

      {/* 极简说明与计数行 */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <p>
          支持 UID 与 BVID 级别 Opt-out 防线；拉黑后自动联动清理关联录播、切片与课代表目录，作品与场次档案完整保留。
        </p>
        <span className="font-mono tabular-nums shrink-0">
          {loading ? "..." : `${entries.length} 条`}
        </span>
      </div>

      {/* 去套盒 1px 横线表 */}
      <section className="min-w-0 border-t border-line">
        {loading ? (
          <>
            <div
              className={cn(
                "hidden px-2 py-2 border-b border-line text-xs font-medium text-ink-muted",
                BLOCKLIST_GRID_COLS,
              )}
            >
              <span>类型</span>
              <span>目标值</span>
              <span>原因</span>
              <span>拉黑时间</span>
              <span className="text-right">解除</span>
            </div>
            <div className="divide-y divide-line">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className={cn(
                    "px-2 py-3 flex items-center justify-between gap-3",
                    BLOCKLIST_GRID_COLS,
                  )}
                >
                  <Skeleton className="h-5 w-12" />
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3.5 w-44 hidden lg:block" />
                  <Skeleton className="h-3.5 w-28 hidden lg:block" />
                  <Skeleton className="h-7 w-16 ml-auto" />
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
              onClick={() => void loadEntries()}
            >
              <RefreshCw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              重试
            </Button>
          </div>
        ) : entries.length === 0 ? (
          <div className="py-14 text-center space-y-3">
            <p className="text-[13px] text-ink-secondary">
              {typeFilter
                ? "当前类型下暂无黑名单记录。"
                : "当前黑名单为空。"}
            </p>
            <div>
              {typeFilter ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setTypeFilter("")}
                >
                  查看全部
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
              )}
            </div>
          </div>
        ) : (
          <>
            <div
              className={cn(
                "hidden px-2 py-2 border-b border-line text-xs font-medium text-ink-muted",
                BLOCKLIST_GRID_COLS,
              )}
            >
              <span>类型</span>
              <span>目标值</span>
              <span>原因</span>
              <span>拉黑时间</span>
              <span className="text-right">解除</span>
            </div>

            <div className="divide-y divide-line border-b border-line">
              {entries.map((entry) => {
                const key = `${entry.targetType}:${entry.targetValue}`;
                const externalHref =
                  entry.targetType === "uid"
                    ? buildBilibiliSpaceUrl(entry.targetValue)
                    : buildBilibiliUrl(entry.targetValue);

                return (
                  <div
                    key={key}
                    className={cn(
                      "px-2 py-2.5 flex flex-col gap-2 transition-colors duration-150 hover:bg-surface-muted/50 min-w-0",
                      BLOCKLIST_GRID_COLS,
                    )}
                  >
                    {/* 第 1 列：类型 */}
                    <div className="flex items-center justify-between gap-2 lg:block">
                      <Badge
                        variant={
                          entry.targetType === "uid" ? "destructive" : "warn"
                        }
                        className="font-mono"
                      >
                        {entry.targetType.toUpperCase()}
                      </Badge>
                      <span className="lg:hidden text-[11px] font-mono tabular-nums text-ink-muted">
                        {formatBeijingDateTime(entry.createdAt)}
                      </span>
                    </div>

                    {/* 第 2 列：目标值 */}
                    <div className="min-w-0">
                      <a
                        href={externalHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs text-ink hover:underline underline-offset-4 max-w-full"
                      >
                        <span className="truncate">{entry.targetValue}</span>
                        <ExternalLink
                          className="size-3 shrink-0 text-ink-muted"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </a>
                    </div>

                    {/* 第 3 列：原因 */}
                    <div className="min-w-0">
                      {entry.reason ? (
                        <p className="text-xs text-ink-secondary break-words">
                          {entry.reason}
                        </p>
                      ) : (
                        <span className="text-xs text-ink-muted/75">—</span>
                      )}
                    </div>

                    {/* 第 4 列：拉黑时间（桌面端） */}
                    <span className="hidden lg:block text-xs font-mono tabular-nums text-ink-muted">
                      {formatBeijingDateTime(entry.createdAt)}
                    </span>

                    {/* 第 5 列：解除 */}
                    <div className="flex items-center justify-end shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setRemoveTarget(entry)}
                        className="text-ink-secondary hover:text-ink"
                      >
                        <Undo2
                          className="size-3"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        解除
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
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
              贴入空间链接或视频链接自动提取规范值，下一步将进行不可逆清理确认。
            </DialogDescription>
          </DialogHeader>

          <DialogBody>
            <form
              id="create-blocklist-form"
              onSubmit={handleRequestBlock}
              className="space-y-3.5"
              noValidate
            >
              <div className="space-y-1">
                <label className="block text-xs font-medium text-ink-secondary">
                  目标类型
                </label>
                <Select
                  value={targetType}
                  onValueChange={(val) => {
                    setTargetType(val as BlocklistTargetType);
                    setTargetError(null);
                  }}
                >
                  <SelectTrigger aria-label="选择拉黑目标类型">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="uid">UID（屏蔽 UP 主）</SelectItem>
                    <SelectItem value="bvid">BVID（屏蔽单条稿件）</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="block-value"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  {targetType === "uid"
                    ? "B 站 UID 或空间链接 *"
                    : "BV 号或 B 站视频链接 *"}
                </label>
                <Input
                  id="block-value"
                  autoFocus
                  aria-invalid={Boolean(targetError)}
                  value={targetInput}
                  onChange={(e) => {
                    setTargetInput(e.target.value);
                    if (targetError) setTargetError(null);
                  }}
                  placeholder={
                    targetType === "uid"
                      ? "123456 或 space.bilibili.com/123456"
                      : "BV1xx411c7mD 或 bilibili.com/video/BV..."
                  }
                  className="font-mono"
                />
                {targetError ? (
                  <p className="text-xs text-status-danger">{targetError}</p>
                ) : targetInput.trim() ? (
                  normalizedValue ? (
                    <p className="text-xs font-mono text-status-warn">
                      规范值：{targetType.toUpperCase()} {normalizedValue}
                    </p>
                  ) : (
                    <p className="text-xs text-status-danger">
                      {targetType === "uid"
                        ? "无法识别 UID，请输入纯数字或空间链接"
                        : "无法识别 BV 号，请输入 BV 编号或视频链接"}
                    </p>
                  )
                ) : null}
              </div>

              <div className="space-y-1">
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

      {/* 拉黑并清理二次确认 AlertDialog */}
      <AlertDialog
        open={Boolean(pendingBlock)}
        onOpenChange={(open) => {
          if (!open && !submitting) setPendingBlock(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              确认拉黑 {pendingBlock?.targetType.toUpperCase()}{" "}
              {pendingBlock?.targetValue}？
            </AlertDialogTitle>
            <AlertDialogDescription>
              此操作不可撤销，将在同一事务中执行以下连带清理：停用对应跟踪 UP 及关于页致谢、移除对应贡献者记录、删除关联录播源与切片、清空其课代表目录，并永久拦截后续采集。已收录的作品与直播场次档案本身会完整保留。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={submitting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmBlock();
              }}
            >
              {submitting ? (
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

      {/* 解除拉黑确认 AlertDialog */}
      <AlertDialog
        open={Boolean(removeTarget)}
        onOpenChange={(open) => {
          if (!open && !removing) setRemoveTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认解除黑名单限制？</AlertDialogTitle>
            <AlertDialogDescription>
              解除 {removeTarget?.targetType.toUpperCase()}{" "}
              {removeTarget?.targetValue}{" "}
              后，该目标将不再被采集与录入拦截（此前已清理的历史录播或切片不会自动恢复）。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={removing}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmRemove();
              }}
            >
              {removing ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              确认解除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
