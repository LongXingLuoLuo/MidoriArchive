import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Loader2,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Trash2,
  Unlink,
} from "lucide-react";
import type { ClipDto, WorkDto } from "@/shared/types";
import {
  createAdminClip,
  deleteAdminClip,
  listAdminClips,
  updateAdminClip,
} from "@/web/api/admin";
import { AdminConfirmDialog, AdminStateView } from "@/web/components/admin";
import { ClipRow, ClipRowSkeleton } from "@/web/components/domain";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import {
  VIDEO_AVAILABILITY_META,
  extractErrorMessage,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

export interface WorkClipsModalProps {
  work: WorkDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged?: () => void;
}

export function WorkClipsModal({
  work,
  open,
  onOpenChange,
  onChanged,
}: WorkClipsModalProps) {
  const [clips, setClips] = useState<ClipDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [bvidInput, setBvidInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const [busyClipId, setBusyClipId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClipDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const workId = work?.id ?? null;

  const loadClips = useCallback(
    async (targetWorkId: string, options?: { silent?: boolean }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (!options?.silent) {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const items = await listAdminClips(
          { workId: targetWorkId },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setClips(items);
        setHasLoaded(true);
      } catch (err) {
        if (isAbortError(err)) return;
        setLoadError(extractErrorMessage(err));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!open || !workId) {
      abortRef.current?.abort();
      setBvidInput("");
      setInputError(null);
      setDeleteTarget(null);
      return;
    }

    setClips([]);
    setHasLoaded(false);
    setLoadError(null);
    setBvidInput("");
    setInputError(null);
    setDeleteTarget(null);
    void loadClips(workId);

    return () => {
      abortRef.current?.abort();
    };
  }, [open, workId, loadClips]);

  const handleAddClip = async (e: FormEvent) => {
    e.preventDefault();
    if (!work || adding) return;

    const bvid = bvidInput.trim();
    if (!bvid) {
      setInputError("请粘贴 B 站切片链接或 BV 号");
      return;
    }

    setInputError(null);
    setAdding(true);
    try {
      const { merged } = await createAdminClip({
        bvid,
        workId: work.id,
      });
      onChanged?.();
      setBvidInput("");
      toast.success(merged ? "已合并关联到本作品" : "已添加切片");
      await loadClips(work.id, { silent: hasLoaded });
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setAdding(false);
    }
  };

  const handleToggleAvailability = async (clip: ClipDto) => {
    if (busyClipId === clip.id) return;
    const nextAvailability =
      clip.availability === "active" ? "broken" : "active";

    setBusyClipId(clip.id);
    try {
      const updated = await updateAdminClip(clip.id, {
        availability: nextAvailability,
      });
      onChanged?.();
      setClips((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      toast.success(
        nextAvailability === "broken"
          ? "已将切片标记为已失效"
          : "已恢复切片为可用",
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setBusyClipId((current) => (current === clip.id ? null : current));
    }
  };

  const handleUnbindClip = async (clip: ClipDto) => {
    if (busyClipId === clip.id) return;

    setBusyClipId(clip.id);
    try {
      await updateAdminClip(clip.id, { workId: null });
      onChanged?.();
      setClips((prev) => prev.filter((item) => item.id !== clip.id));
      toast.success("已从本作品解绑切片");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setBusyClipId((current) => (current === clip.id ? null : current));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;

    setDeleting(true);
    try {
      await deleteAdminClip(target.id);
      onChanged?.();
      setClips((prev) => prev.filter((item) => item.id !== target.id));
      setDeleteTarget(null);
      toast.success("已永久删除切片");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const subtitle = work
    ? loading && !hasLoaded
      ? `《${work.title}》 · 加载中...`
      : loadError && !hasLoaded
        ? `《${work.title}》`
        : `《${work.title}》 · 共 ${clips.length} 条切片`
    : undefined;

  return (
    <>
      <AdminModal
        open={open && Boolean(work)}
        onClose={() => {
          if (!adding && !deleting) {
            onOpenChange(false);
          }
        }}
        title="管理切片"
        subtitle={subtitle}
        size="md"
        footer={
          <Button
            variant="outline"
            size="sm"
            disabled={adding || deleting}
            onClick={() => onOpenChange(false)}
          >
            关闭
          </Button>
        }
      >
        {work ? (
          <div className="space-y-4 min-w-0">
            {/* 顶部极简添加栏 */}
            <form onSubmit={handleAddClip} className="space-y-1.5" noValidate>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  type="text"
                  aria-label="B 站切片链接或 BV 号"
                  aria-invalid={Boolean(inputError)}
                  placeholder="贴 B 站切片链接或 BV 号..."
                  value={bvidInput}
                  disabled={adding}
                  onChange={(e) => {
                    setBvidInput(e.target.value);
                    if (inputError) setInputError(null);
                  }}
                  className="flex-1 min-w-0"
                />
                <Button
                  type="submit"
                  disabled={adding}
                  aria-busy={adding || undefined}
                  className="shrink-0"
                >
                  {adding ? (
                    <Loader2
                      className="size-3.5 animate-spin"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : (
                    <Plus
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  )}
                  <span>添加切片</span>
                </Button>
              </div>
              {inputError ? (
                <p className="text-xs text-status-danger">{inputError}</p>
              ) : null}
            </form>

            {/* 正文切片列表 */}
            {loading ? (
              <div className="rounded-md border border-line bg-surface divide-y divide-line overflow-hidden">
                <ClipRowSkeleton density="compact" count={3} />
              </div>
            ) : loadError ? (
              <AdminStateView
                variant="error"
                message={loadError}
                onRetry={() => void loadClips(work.id)}
                className="border-t border-line"
              />
            ) : clips.length === 0 ? (
              <AdminStateView
                variant="empty"
                message="当前作品暂无切片，可粘贴 B 站视频链接手动添加。"
                className="border-t border-line"
              />
            ) : (
              <div className="rounded-md border border-line bg-surface divide-y divide-line overflow-hidden">
                {clips.map((clip) => {
                  const isActive = clip.availability === "active";
                  const isRowBusy = busyClipId === clip.id;

                  return (
                    <ClipRow
                      key={clip.id}
                      clip={clip}
                      density="compact"
                      showPubDate
                      className={cn(!isActive && "opacity-75")}
                      trailing={
                        <div className="flex items-center gap-1.5">
                          {!isActive ? (
                            <Badge variant={VIDEO_AVAILABILITY_META.broken.variant}>
                              {VIDEO_AVAILABILITY_META.broken.label}
                            </Badge>
                          ) : null}

                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                disabled={isRowBusy}
                                aria-busy={isRowBusy || undefined}
                                aria-label={`管理切片：${clip.title}`}
                                className="size-8 text-ink-muted hover:text-ink"
                              >
                                {isRowBusy ? (
                                  <Loader2
                                    className="size-4 animate-spin"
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
                                onSelect={() =>
                                  void handleToggleAvailability(clip)
                                }
                              >
                                {isActive ? (
                                  <AlertTriangle
                                    className="size-4"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <RotateCcw
                                    className="size-4"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                )}
                                {isActive ? "标记为已失效" : "恢复为可用"}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() => void handleUnbindClip(clip)}
                              >
                                <Unlink
                                  className="size-4"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                从本作品解绑
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onSelect={() => setDeleteTarget(clip)}
                              >
                                <Trash2
                                  className="size-4"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                永久删除切片
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      }
                    />
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </AdminModal>

      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !deleting) setDeleteTarget(null);
        }}
        title="确认永久删除切片？"
        description={
          <>
            即将从档案馆中永久删除切片「{deleteTarget?.title}」（
            <span className="font-mono">{deleteTarget?.bvid}</span>
            ），删除后将同时移除其与作品及直播场次的关联记录。此操作不可撤销。
          </>
        }
        confirmLabel="永久删除"
        variant="destructive"
        busy={deleting}
        onConfirm={handleConfirmDelete}
      />
    </>
  );
}
