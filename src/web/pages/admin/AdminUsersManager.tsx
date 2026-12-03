import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  Ban,
  Check,
  Clock,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { siteConfig } from "@/config/site.config";
import { normalizeBilibiliUid } from "@/shared/bilibili";
import type {
  AdminLoginCodeIssueDto,
  AdminUserRecordDto,
} from "@/shared/types";
import {
  AdminApiError,
  createAdminUser,
  deleteAdminUser,
  issueAdminLoginCode,
  listAdminUsers,
  revokeAdminLoginCode,
  updateAdminUser,
} from "@/web/api/admin";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import {
  AdminConfirmDialog,
  AdminPageHeader,
  AdminStateView,
} from "@/web/components/admin";
import { resolveUserProfileUrl } from "@/web/components/domain";
import {
  Badge,
  Button,
  Input,
  Skeleton,
  Switch,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import {
  extractErrorMessage,
  formatBeijingDateTime,
  getBeijingDateFromIso,
  getTodayBeijingDate,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

const LOGIN_CODE_TTL_OPTIONS: readonly {
  minutes: number;
  label: string;
  description: string;
}[] = [
  { minutes: 15, label: "15 分钟", description: "推荐，即发即用" },
  { minutes: 60, label: "1 小时", description: "适合异步沟通发放" },
  { minutes: 1440, label: "24 小时", description: "单次最长有效期" },
];

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== "undefined") {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      document.body.removeChild(textarea);
    }
  }
  return false;
}

function formatExpiryShortBeijing(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const isoDay = getBeijingDateFromIso(iso);
  const today = getTodayBeijingDate();
  if (isoDay === today) {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: siteConfig.timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(parsed);
  }
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: siteConfig.timezone,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed);
}

function isFutureIso(iso: string | null): iso is string {
  if (!iso) return false;
  const ms = Date.parse(iso);
  return !Number.isNaN(ms) && ms > Date.now();
}

export function AdminUsersManager() {
  const [items, setItems] = useState<AdminUserRecordDto[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [showRefreshing, setShowRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 添加协管弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [uidInput, setUidInput] = useState("");
  const [fallbackName, setFallbackName] = useState("");
  const [showFallbackName, setShowFallbackName] = useState(false);
  const [noteInput, setNoteInput] = useState("");
  const [uidError, setUidError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // 编辑备注弹窗
  const [editTarget, setEditTarget] = useState<AdminUserRecordDto | null>(null);
  const [editNote, setEditNote] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  // 一次性登录码弹窗（Step 1 配置 / Step 2 明文展示）
  const [codeTarget, setCodeTarget] = useState<AdminUserRecordDto | null>(null);
  const [ttlMinutes, setTtlMinutes] = useState<number>(15);
  const [issuingCode, setIssuingCode] = useState(false);
  const [issuedCode, setIssuedCode] = useState<AdminLoginCodeIssueDto | null>(
    null,
  );
  const [copiedCode, setCopiedCode] = useState(false);

  // 吊销登录码 & 启停锁 & UID 复制反馈
  const [revokingUid, setRevokingUid] = useState<string | null>(null);
  const pendingToggleRef = useRef<Set<string>>(new Set());
  const [copiedUid, setCopiedUid] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  // 移除协管二次确认弹窗
  const [deleteTarget, setDeleteTarget] = useState<AdminUserRecordDto | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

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

  const loadUsers = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setFetching(true);
    setLoadError(null);
    try {
      const data = await listAdminUsers(controller.signal);
      if (controller.signal.aborted) return;
      setItems(data);
      setHasLoaded(true);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setFetching(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadUsers]);

  const sortedItems = useMemo(() => {
    return [...items].sort((a, b) => {
      if (a.isEnvOwner !== b.isEnvOwner) return a.isEnvOwner ? -1 : 1;
      if (a.role !== b.role) return a.role === "owner" ? -1 : 1;
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [items]);

  const normalizedUid = uidInput.trim()
    ? normalizeBilibiliUid(uidInput)
    : null;

  const handleCopyUid = async (uid: string) => {
    const ok = await copyTextToClipboard(uid);
    if (!ok) {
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

  const openCreateModal = () => {
    setUidInput("");
    setFallbackName("");
    setShowFallbackName(false);
    setNoteInput("");
    setUidError(null);
    setCreateOpen(true);
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!normalizedUid) {
      setUidError("请输入纯数字 B 站 UID 或空间链接（space.bilibili.com/数字）");
      return;
    }

    setUidError(null);
    setCreating(true);
    try {
      const created = await createAdminUser({
        uid: normalizedUid,
        name: fallbackName.trim() || undefined,
        note: noteInput.trim() || undefined,
        isActive: true,
      });
      setCreateOpen(false);
      toast.success(`已添加协管「${created.name}」（UID ${created.uid}）`);
      await loadUsers();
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

  const handleToggleActive = async (
    record: AdminUserRecordDto,
    nextActive: boolean,
  ) => {
    if (record.isEnvOwner) return;
    if (pendingToggleRef.current.has(record.uid)) return;
    pendingToggleRef.current.add(record.uid);

    const prevActive = record.isActive;
    setItems((prev) =>
      prev.map((row) =>
        row.uid === record.uid ? { ...row, isActive: nextActive } : row,
      ),
    );

    try {
      const updated = await updateAdminUser(record.uid, {
        isActive: nextActive,
      });
      setItems((prev) =>
        prev.map((row) => (row.uid === record.uid ? updated : row)),
      );
      toast.success(
        nextActive
          ? `已启用协管「${updated.name}」`
          : `已停用协管「${updated.name}」，其当前会话已立即失效`,
      );
    } catch (err) {
      setItems((prev) =>
        prev.map((row) =>
          row.uid === record.uid ? { ...row, isActive: prevActive } : row,
        ),
      );
      toast.error(extractErrorMessage(err));
    } finally {
      pendingToggleRef.current.delete(record.uid);
    }
  };

  const openEditNoteModal = (record: AdminUserRecordDto) => {
    setEditTarget(record);
    setEditNote(record.note ?? "");
  };

  const handleSaveNote = async (event: FormEvent) => {
    event.preventDefault();
    if (!editTarget) return;

    setSavingNote(true);
    try {
      const updated = await updateAdminUser(editTarget.uid, {
        note: editNote.trim() || null,
      });
      setItems((prev) =>
        prev.map((row) => (row.uid === updated.uid ? updated : row)),
      );
      setEditTarget(null);
      toast.success(`已更新「${updated.name}」的备注`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingNote(false);
    }
  };

  const openIssueCodeModal = (record: AdminUserRecordDto) => {
    if (record.role !== "editor" || record.isEnvOwner || !record.isActive) {
      return;
    }
    setCodeTarget(record);
    setTtlMinutes(15);
    setIssuedCode(null);
    setCopiedCode(false);
  };

  const closeIssueCodeModal = () => {
    if (issuingCode) return;
    const hadIssued = Boolean(issuedCode);
    setCodeTarget(null);
    setIssuedCode(null);
    setCopiedCode(false);
    if (hadIssued) {
      void loadUsers();
    }
  };

  const handleIssueCode = async () => {
    if (!codeTarget || issuingCode) return;
    setIssuingCode(true);
    try {
      const issued = await issueAdminLoginCode(codeTarget.uid, ttlMinutes);
      setIssuedCode(issued);
      setCopiedCode(false);
      setItems((prev) =>
        prev.map((row) =>
          row.uid === codeTarget.uid
            ? { ...row, activeLoginCodeExpiresAt: issued.expiresAt }
            : row,
        ),
      );
      toast.success(`已为「${codeTarget.name}」生成一次性登录码`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setIssuingCode(false);
    }
  };

  const handleCopyIssuedCode = async () => {
    if (!issuedCode) return;
    const ok = await copyTextToClipboard(issuedCode.code);
    if (!ok) {
      toast.error("复制失败，请手动选中并复制登录码");
      return;
    }
    setCopiedCode(true);
    toast.success("已复制一次性登录码");
  };

  const handleRevokeCode = async (record: AdminUserRecordDto) => {
    if (revokingUid === record.uid) return;
    setRevokingUid(record.uid);
    try {
      await revokeAdminLoginCode(record.uid);
      setItems((prev) =>
        prev.map((row) =>
          row.uid === record.uid
            ? { ...row, activeLoginCodeExpiresAt: null }
            : row,
        ),
      );
      toast.success(`已吊销「${record.name}」的未使用登录码`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setRevokingUid((prev) => (prev === record.uid ? null : prev));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      await deleteAdminUser(target.uid);
      setDeleteTarget(null);
      setItems((prev) => prev.filter((row) => row.uid !== target.uid));
      toast.success(`已将「${target.name}」移出管理员白名单`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const showInitialSkeleton = !hasLoaded && fetching;

  return (
    <div className="space-y-4 min-w-0">
      <AdminPageHeader
        title="管理员与协管白名单"
        count={hasLoaded && items.length > 0 ? `${items.length} 位` : null}
        description="主管理员（owner）由环境变量锁定，管理白名单、操作日志与系统设置；协管（editor）拥有审核收件箱、作品、跟踪 UP、贡献者与黑名单权限，并支持签发限时一次性登录码。"
        titleIndicator={
          showRefreshing && fetching ? (
            <Loader2
              className="size-3 animate-spin text-ink-muted"
              aria-hidden="true"
            />
          ) : null
        }
        actions={
          <Button size="sm" onClick={openCreateModal}>
            <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
            添加协管
          </Button>
        }
      />

      <section
        className={cn(
          "@container min-w-0 transition-opacity duration-150",
          showRefreshing && fetching && "opacity-65",
        )}
      >
        {showInitialSkeleton ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                aria-hidden="true"
                className="flex flex-col gap-3 @[720px]:flex-row @[720px]:items-center @[720px]:justify-between px-4 py-3 min-w-0"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Skeleton className="size-9 rounded-full shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-40 max-w-[65%]" />
                    <Skeleton className="h-3 w-56 max-w-[85%]" />
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Skeleton className="h-7 w-24 rounded-md" />
                  <Skeleton className="h-5 w-9 rounded-full" />
                  <Skeleton className="size-7 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="error"
              message={loadError}
              onRetry={() => void loadUsers()}
            />
          </div>
        ) : sortedItems.length === 0 ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="empty"
              message="暂无管理员记录，点击右上角添加协管即可开始授权。"
              action={
                <Button size="sm" onClick={openCreateModal}>
                  <Plus
                    className="size-3.5"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  添加协管
                </Button>
              }
            />
          </div>
        ) : (
          <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
            {sortedItems.map((record) => {
              const profileUrl = resolveUserProfileUrl({ uid: record.uid });
              const isCopied = copiedUid === record.uid;
              const isEditorManageable =
                record.role === "editor" && !record.isEnvOwner;
              const hasActiveCode =
                isEditorManageable &&
                isFutureIso(record.activeLoginCodeExpiresAt);
              const isRevoking = revokingUid === record.uid;

              return (
                <article
                  key={record.uid}
                  className="flex flex-col gap-3 @[760px]:flex-row @[760px]:items-center @[760px]:justify-between @[760px]:gap-4 px-4 py-3 min-w-0 transition-colors duration-150 hover:bg-surface-muted/35"
                >
                  {/* 左侧身份与元信息 */}
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <UploaderAvatar
                      url={record.avatarUrl}
                      name={record.name}
                      size="md"
                      className={cn(
                        "size-9! mt-0.5 transition-opacity duration-150",
                        !record.isActive && "opacity-55",
                      )}
                    />

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        {profileUrl ? (
                          <a
                            href={profileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={record.name}
                            className={cn(
                              "group/user-link inline-flex items-center gap-1 min-w-0 max-w-full rounded-sm text-[13px] font-semibold leading-snug text-ink hover:text-accent hover:underline underline-offset-4 transition-colors duration-150 ui-focus-ring",
                              !record.isActive && "opacity-60",
                            )}
                          >
                            <span className="min-w-0 truncate">
                              {record.name}
                            </span>
                            <ExternalLink
                              className="size-3 shrink-0 text-ink-muted opacity-0 transition-opacity duration-150 group-hover/user-link:opacity-80 group-focus-visible/user-link:opacity-80"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </a>
                        ) : (
                          <span
                            className={cn(
                              "min-w-0 truncate text-[13px] font-semibold leading-snug text-ink",
                              !record.isActive && "opacity-60",
                            )}
                          >
                            {record.name}
                          </span>
                        )}

                        {record.isEnvOwner ? (
                          <Badge variant="accent" className="shrink-0">
                            <Lock
                              className="size-3"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            环境变量主管理
                          </Badge>
                        ) : record.role === "owner" ? (
                          <Badge variant="accent" className="shrink-0">
                            <ShieldCheck
                              className="size-3"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            主管理
                          </Badge>
                        ) : (
                          <Badge variant="default" className="shrink-0">
                            协管
                          </Badge>
                        )}

                        {!record.isActive && !record.isEnvOwner ? (
                          <Badge variant="outline" className="shrink-0">
                            已停用
                          </Badge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted min-w-0">
                        <button
                          type="button"
                          onClick={() => void handleCopyUid(record.uid)}
                          title="点击复制 UID"
                          aria-label={`复制 UID ${record.uid}`}
                          className="group/uid inline-flex items-center gap-1 rounded-sm font-mono text-[11px] tabular-nums text-ink-muted hover:text-ink transition-colors duration-150 cursor-pointer ui-focus-ring"
                        >
                          <span>UID {record.uid}</span>
                          {isCopied ? (
                            <Check
                              className="size-3 shrink-0 text-status-ok"
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                          ) : (
                            <Copy
                              className="size-3 shrink-0 text-ink-muted opacity-0 transition-opacity duration-150 group-hover/uid:opacity-80 group-focus-visible/uid:opacity-80"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )}
                        </button>

                        <span
                          aria-hidden="true"
                          className="text-line-strong select-none"
                        >
                          ·
                        </span>

                        <span className="font-mono text-[11px] tabular-nums">
                          {record.lastLoginAt
                            ? `最近登录 ${formatBeijingDateTime(record.lastLoginAt)}`
                            : "尚未登录"}
                        </span>
                      </div>

                      {record.note ? (
                        <p className="text-xs text-ink-secondary leading-relaxed break-words">
                          {record.note}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {/* 右侧操作区：严格隔离 owner（只读锁定）与 editor（一次性登录码 + 开关 + 编辑/移除） */}
                  <div className="flex flex-wrap items-center justify-between @[760px]:flex-nowrap @[760px]:justify-end gap-2 pt-2 border-t border-line/60 @[760px]:pt-0 @[760px]:border-t-0 shrink-0">
                    {record.isEnvOwner ? (
                      <span
                        title="由环境变量 ADMIN_OWNER_UIDS 锁定，不可在后台禁用、删除或生成一次性登录码"
                        className="inline-flex items-center gap-1.5 text-xs text-ink-muted select-none"
                      >
                        <Lock
                          className="size-3.5 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        环境变量锁定
                      </span>
                    ) : (
                      <>
                        {/* 有效一次性登录码状态与吊销（仅 editor 行） */}
                        {hasActiveCode && record.activeLoginCodeExpiresAt ? (
                          <div className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-muted/60 pl-2 pr-1 py-0.5 text-[11px] text-ink-secondary">
                            <Clock
                              className="size-3 shrink-0 text-ink-muted"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span className="font-mono tabular-nums whitespace-nowrap">
                              有效登录码至{" "}
                              {formatExpiryShortBeijing(
                                record.activeLoginCodeExpiresAt,
                              )}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isRevoking}
                              onClick={() => void handleRevokeCode(record)}
                              className="h-5 px-1.5 text-[11px] text-ink-secondary hover:text-status-danger"
                              aria-label={`吊销「${record.name}」的有效登录码`}
                            >
                              {isRevoking ? (
                                <Loader2
                                  className="size-3 animate-spin"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              ) : (
                                <Ban
                                  className="size-3"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              )}
                              吊销
                            </Button>
                          </div>
                        ) : null}

                        {/* 生成一次性登录码：严格仅在 editor 且非 envOwner 行渲染，严禁出现在 owner 行 */}
                        {isEditorManageable ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!record.isActive}
                            title={
                              record.isActive
                                ? "为该协管签发限时一次性登录码"
                                : "该协管已停用，启用后方可生成一次性登录码"
                            }
                            onClick={() => openIssueCodeModal(record)}
                          >
                            <KeyRound
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            生成登录码
                          </Button>
                        ) : null}

                        {/* 启用 / 禁用开关 */}
                        <div className="inline-flex items-center gap-1.5 pl-1">
                          <Switch
                            checked={record.isActive}
                            onCheckedChange={(checked) =>
                              void handleToggleActive(record, checked)
                            }
                            aria-label={
                              record.isActive
                                ? `停用「${record.name}」`
                                : `启用「${record.name}」`
                            }
                          />
                        </div>

                        {/* 编辑备注与移除 */}
                        <div className="inline-flex items-center gap-0.5 shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="编辑备注"
                            aria-label={`编辑「${record.name}」备注`}
                            onClick={() => openEditNoteModal(record)}
                            className="size-7 text-ink-muted hover:text-ink"
                          >
                            <Pencil
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </Button>

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="移出白名单"
                            aria-label={`移出「${record.name}」`}
                            onClick={() => setDeleteTarget(record)}
                            className="size-7 text-ink-muted hover:text-status-danger"
                          >
                            <Trash2
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 添加协管弹窗 */}
      <AdminModal
        open={createOpen}
        onClose={() => {
          if (!creating) setCreateOpen(false);
        }}
        title="添加协管"
        subtitle="输入 B 站数字 UID 或个人空间链接，服务端将自动拉取昵称与头像加入白名单。"
        size="sm"
        footer={
          <>
            <Button
              type="button"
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
              form="create-admin-user-form"
              disabled={creating || !uidInput.trim()}
            >
              {creating ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : null}
              添加协管
            </Button>
          </>
        }
      >
        <form
          id="create-admin-user-form"
          onSubmit={(e) => void handleCreate(e)}
          className="space-y-3.5"
          noValidate
        >
          <div className="space-y-1">
            <label
              htmlFor="admin-user-uid"
              className="block text-xs font-medium text-ink-secondary"
            >
              B 站 UID 或空间链接 *
            </label>
            <Input
              id="admin-user-uid"
              autoFocus
              disabled={creating}
              aria-invalid={Boolean(uidError)}
              value={uidInput}
              onChange={(e) => {
                setUidInput(e.target.value);
                if (uidError) setUidError(null);
              }}
              placeholder="12345678 或 https://space.bilibili.com/12345678"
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
            <label
              htmlFor="admin-user-note"
              className="block text-xs font-medium text-ink-secondary"
            >
              备注（选填）
            </label>
            <Input
              id="admin-user-note"
              disabled={creating}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="例如：负责周末看剧场次审核"
            />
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
                : "B 站资料拉取失败？手填兜底昵称（选填）"}
            </button>
          </div>

          {showFallbackName ? (
            <div className="space-y-1 border-t border-line pt-3">
              <label
                htmlFor="admin-user-fallback-name"
                className="block text-xs font-medium text-ink-secondary"
              >
                兜底昵称（选填）
              </label>
              <Input
                id="admin-user-fallback-name"
                disabled={creating}
                value={fallbackName}
                onChange={(e) => setFallbackName(e.target.value)}
                placeholder="拉取 B 站昵称失败时使用"
              />
            </div>
          ) : null}
        </form>
      </AdminModal>

      {/* 编辑备注弹窗 */}
      <AdminModal
        open={Boolean(editTarget)}
        onClose={() => {
          if (!savingNote) setEditTarget(null);
        }}
        title="编辑协管备注"
        subtitle={
          editTarget
            ? `${editTarget.name}（UID ${editTarget.uid}）`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={savingNote}
              onClick={() => setEditTarget(null)}
            >
              取消
            </Button>
            <Button
              type="submit"
              size="sm"
              form="edit-admin-note-form"
              disabled={savingNote}
            >
              {savingNote ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : null}
              保存备注
            </Button>
          </>
        }
      >
        <form
          id="edit-admin-note-form"
          onSubmit={(e) => void handleSaveNote(e)}
          className="space-y-3"
        >
          <div className="space-y-1">
            <label
              htmlFor="edit-admin-note-input"
              className="block text-xs font-medium text-ink-secondary"
            >
              内部备注（留空即清除）
            </label>
            <Input
              id="edit-admin-note-input"
              autoFocus
              disabled={savingNote}
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder="例如：负责游戏库整理与切片审核"
            />
          </div>
        </form>
      </AdminModal>

      {/* 生成一次性登录码弹窗（两步：选有效期 → 一次性明文展示） */}
      <AdminModal
        open={Boolean(codeTarget)}
        onClose={closeIssueCodeModal}
        title={issuedCode ? "一次性登录码已生成" : "生成协管一次性登录码"}
        subtitle={
          codeTarget
            ? `目标协管：${codeTarget.name}（UID ${codeTarget.uid}）`
            : undefined
        }
        size="sm"
        footer={
          issuedCode ? (
            <Button
              type="button"
              size="sm"
              onClick={closeIssueCodeModal}
            >
              我已复制，关闭弹窗
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={issuingCode}
                onClick={closeIssueCodeModal}
              >
                取消
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={issuingCode}
                onClick={() => void handleIssueCode()}
              >
                {issuingCode ? (
                  <Loader2
                    className="size-3.5 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <KeyRound
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
                生成一次性登录码
              </Button>
            </>
          )
        }
      >
        {!issuedCode ? (
          <div className="space-y-3.5">
            {codeTarget ? (
              <div className="flex items-center gap-2.5 rounded-md border border-line bg-surface-muted/45 px-3 py-2">
                <UploaderAvatar
                  url={codeTarget.avatarUrl}
                  name={codeTarget.name}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-ink">
                    {codeTarget.name}
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-ink-muted">
                    UID {codeTarget.uid}
                  </p>
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <span
                id="login-code-ttl-label"
                className="block text-xs font-medium text-ink-secondary"
              >
                选择有效期
              </span>
              <div
                role="radiogroup"
                aria-labelledby="login-code-ttl-label"
                className="grid grid-cols-3 gap-2"
              >
                {LOGIN_CODE_TTL_OPTIONS.map((opt) => {
                  const selected = ttlMinutes === opt.minutes;
                  return (
                    <button
                      key={opt.minutes}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={issuingCode}
                      onClick={() => setTtlMinutes(opt.minutes)}
                      className={cn(
                        "flex flex-col items-start gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ui-focus-ring",
                        selected
                          ? "border-line-strong bg-surface-muted/80 text-ink"
                          : "border-line bg-surface text-ink-secondary hover:border-line-strong/70 hover:bg-surface-muted/40 hover:text-ink",
                      )}
                    >
                      <span className="flex w-full items-center justify-between gap-1 text-xs font-semibold">
                        <span>{opt.label}</span>
                        <span
                          aria-hidden="true"
                          className={cn(
                            "inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border",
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
                        {opt.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {codeTarget && isFutureIso(codeTarget.activeLoginCodeExpiresAt) ? (
              <p className="text-xs leading-relaxed text-ink-secondary">
                该协管当前存在未使用的有效登录码，重新生成后旧码将立即自动作废。
              </p>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="rounded-md border border-line-strong bg-surface-muted/70 px-3.5 py-3 text-center space-y-2">
              <code className="block font-mono text-sm sm:text-base font-semibold tracking-wider text-ink select-all break-all">
                {issuedCode.code}
              </code>
              <p className="font-mono text-[11px] tabular-nums text-ink-muted">
                有效期至 {formatBeijingDateTime(issuedCode.expiresAt)}
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => void handleCopyIssuedCode()}
            >
              {copiedCode ? (
                <>
                  <Check
                    className="size-3.5 text-status-ok"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  已复制登录码
                </>
              ) : (
                <>
                  <Copy
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  复制登录码
                </>
              )}
            </Button>

            <div className="flex items-start gap-2 rounded-md border border-status-warn-border bg-status-warn-soft px-3 py-2.5 text-xs leading-relaxed text-status-warn">
              <AlertTriangle
                className="size-4 shrink-0 mt-0.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <p>
                此登录码仅展示这一次，关闭弹窗后将无法再次查看明文；重新生成会自动作废旧码。
              </p>
            </div>
          </div>
        )}
      </AdminModal>

      {/* 移除协管二次确认弹窗 */}
      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={`确认移出协管「${deleteTarget?.name ?? ""}」？`}
        description={
          <>
            移除 UID{" "}
            <span className="font-mono text-ink">{deleteTarget?.uid}</span>{" "}
            后，其后台访问权限与未使用的一次性登录码将立即失效（历史操作日志将完整保留备查）。
          </>
        }
        confirmLabel="确认移出"
        variant="destructive"
        busy={deleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
