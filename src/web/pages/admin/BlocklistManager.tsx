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

export function BlocklistManager() {
  const [typeFilter, setTypeFilter] = useState<BlocklistTargetType | "">("");
  const [entries, setEntries] = useState<BlocklistEntryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 拉黑表单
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
    <div className="space-y-5 min-w-0">
      {/* 顶部拉黑并清理表单 */}
      <section className="rounded-card border border-line bg-surface p-4 sm:p-5 space-y-3.5">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-ink">黑名单与一键清理</h2>
          <p className="text-xs text-ink-muted leading-relaxed">
            支持贴入空间链接或视频链接自动提取规范值。拉黑后将连带清理关联录播、切片与课代表目录，并永久拦截后续采集；作品与场次档案完整保留。
          </p>
        </div>

        <form onSubmit={handleRequestBlock} className="space-y-3" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
            <div className="sm:col-span-3 space-y-1">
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
                  <SelectItem value="bvid">BVID（屏蔽稿件）</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="sm:col-span-4 space-y-1">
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

            <div className="sm:col-span-3 space-y-1">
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
                placeholder="例如：UP 主 Opt-out"
              />
            </div>

            <div className="sm:col-span-2 sm:pt-5">
              <Button
                type="submit"
                variant="destructive"
                disabled={submitting || !targetInput.trim()}
                className="w-full"
              >
                <ShieldBan
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                拉黑并清理
              </Button>
            </div>
          </div>
        </form>
      </section>

      {/* 黑名单列表 */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="按目标类型筛选黑名单"
            className="inline-flex items-center gap-1 rounded-control border border-line bg-surface-muted p-1"
          >
            {(
              [
                { value: "", label: "全部" },
                { value: "uid", label: "UID" },
                { value: "bvid", label: "BVID" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value || "all"}
                type="button"
                onClick={() => setTypeFilter(opt.value)}
                className={cn(
                  "px-2.5 py-1 text-xs rounded-control cursor-pointer transition-colors",
                  typeFilter === opt.value
                    ? "bg-surface text-ink font-medium shadow-card"
                    : "text-ink-secondary hover:text-ink",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span className="text-xs text-ink-muted tabular-nums">
            {loading ? "加载中..." : `共 ${entries.length} 条记录`}
          </span>
        </div>

        {loading ? (
          <div className="rounded-card border border-line bg-surface divide-y divide-line">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="p-4 flex items-center justify-between gap-3">
                <div className="space-y-2 flex-1">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3.5 w-60" />
                </div>
                <Skeleton className="h-8 w-20" />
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
              onClick={() => void loadEntries()}
            >
              <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
              重试
            </Button>
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-card border border-line bg-surface p-10 text-center space-y-2">
            <p className="text-sm text-ink-secondary">
              {typeFilter
                ? "当前类型下暂无黑名单记录。"
                : "当前黑名单为空。"}
            </p>
            {typeFilter ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setTypeFilter("")}
              >
                查看全部
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="rounded-card border border-line bg-surface divide-y divide-line">
            {entries.map((entry) => {
              const key = `${entry.targetType}:${entry.targetValue}`;
              const externalHref =
                entry.targetType === "uid"
                  ? buildBilibiliSpaceUrl(entry.targetValue)
                  : buildBilibiliUrl(entry.targetValue);

              return (
                <div
                  key={key}
                  className="p-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between min-w-0"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <Badge
                        variant={
                          entry.targetType === "uid" ? "destructive" : "warn"
                        }
                        className="font-mono"
                      >
                        {entry.targetType.toUpperCase()}
                      </Badge>
                      <a
                        href={externalHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs text-accent hover:underline truncate"
                      >
                        <span>{entry.targetValue}</span>
                        <ExternalLink
                          className="size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </a>
                      <span className="text-xs font-mono tabular-nums text-ink-muted">
                        {formatBeijingDateTime(entry.createdAt)}
                      </span>
                    </div>
                    {entry.reason ? (
                      <p className="text-xs text-ink-secondary break-words">
                        {entry.reason}
                      </p>
                    ) : null}
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRemoveTarget(entry)}
                    className="shrink-0 self-start sm:self-auto"
                  >
                    <Undo2
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    解除拉黑
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </section>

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
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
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
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              确认解除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
