import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { siteConfig } from "@/config/site.config";
import type {
  AdminAuditLogDto,
  AdminAuditTargetType,
  AdminAuthMode,
  AdminUserRecordDto,
} from "@/shared/types";
import { listAdminAuditLogs, listAdminUsers } from "@/web/api/admin";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { AdminPageHeader, AdminStateView } from "@/web/components/admin";
import {
  Badge,
  Button,
  DateRangePicker,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  toast,
  type BadgeProps,
  type DateRangeValue,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { extractErrorMessage, isAbortError } from "@/web/pages/admin/adminUtils";

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

const PAGE_SIZE = 25;

const TARGET_TYPE_OPTIONS: readonly {
  value: AdminAuditTargetType;
  label: string;
}[] = [
  { value: "stream", label: "场次" },
  { value: "work", label: "作品" },
  { value: "video", label: "录播" },
  { value: "clip", label: "切片" },
  { value: "tracked_up", label: "跟踪 UP" },
  { value: "contributor", label: "贡献者" },
  { value: "blocklist", label: "黑名单" },
  { value: "admin_user", label: "管理员" },
  { value: "settings", label: "设置" },
  { value: "auth", label: "登录认证" },
];

const TARGET_TYPE_LABEL: Record<AdminAuditTargetType, string> = {
  stream: "场次",
  work: "作品",
  video: "录播",
  clip: "切片",
  tracked_up: "跟踪 UP",
  contributor: "贡献者",
  blocklist: "黑名单",
  admin_user: "管理员",
  settings: "设置",
  auth: "登录认证",
};

const AUTH_MODE_SHORT_LABEL: Record<
  AdminAuthMode,
  { label: string; variant: BadgeVariant }
> = {
  "bilibili-qr": { label: "扫码", variant: "outline" },
  "one-time-code": { label: "一次性码", variant: "outline" },
  "emergency-password": { label: "应急", variant: "warn" },
  "dev-bypass": { label: "开发", variant: "warn" },
};

interface ActionMeta {
  action: string;
  label: string;
  targetType: AdminAuditTargetType;
  variant: BadgeVariant;
}

const KNOWN_ACTIONS: readonly ActionMeta[] = [
  { action: "stream.create", label: "创建场次", targetType: "stream", variant: "success" },
  { action: "stream.import", label: "导入场次", targetType: "stream", variant: "success" },
  { action: "stream.publish", label: "发布场次", targetType: "stream", variant: "success" },
  { action: "stream.archive", label: "归档场次", targetType: "stream", variant: "warn" },
  { action: "stream.update", label: "更新场次", targetType: "stream", variant: "default" },
  { action: "stream.delete", label: "删除场次", targetType: "stream", variant: "destructive" },
  { action: "work.create", label: "创建作品", targetType: "work", variant: "success" },
  { action: "work.update", label: "更新作品", targetType: "work", variant: "default" },
  { action: "work.delete", label: "删除作品", targetType: "work", variant: "destructive" },
  { action: "video.upsert", label: "维护录播", targetType: "video", variant: "default" },
  { action: "video.delete", label: "删除录播", targetType: "video", variant: "destructive" },
  { action: "clip.create", label: "添加切片", targetType: "clip", variant: "success" },
  { action: "clip.update", label: "更新切片", targetType: "clip", variant: "default" },
  { action: "clip.delete", label: "删除切片", targetType: "clip", variant: "destructive" },
  { action: "tracked_up.upsert", label: "维护跟踪 UP", targetType: "tracked_up", variant: "default" },
  { action: "tracked_up.delete", label: "移除跟踪 UP", targetType: "tracked_up", variant: "destructive" },
  { action: "contributor.upsert", label: "维护贡献者", targetType: "contributor", variant: "default" },
  { action: "contributor.delete", label: "移除贡献者", targetType: "contributor", variant: "destructive" },
  { action: "blocklist.add", label: "加入黑名单", targetType: "blocklist", variant: "destructive" },
  { action: "blocklist.update", label: "更新黑名单", targetType: "blocklist", variant: "default" },
  { action: "blocklist.remove", label: "解除黑名单", targetType: "blocklist", variant: "warn" },
  { action: "admin_user.create", label: "添加协管", targetType: "admin_user", variant: "success" },
  { action: "admin_user.update", label: "更新协管", targetType: "admin_user", variant: "default" },
  { action: "admin_user.delete", label: "移出协管", targetType: "admin_user", variant: "destructive" },
  { action: "admin_user.issue_login_code", label: "签发登录码", targetType: "admin_user", variant: "accent" },
  { action: "admin_user.revoke_login_code", label: "吊销登录码", targetType: "admin_user", variant: "warn" },
  { action: "settings.update", label: "更新设置", targetType: "settings", variant: "default" },
  { action: "settings.reset", label: "重置设置", targetType: "settings", variant: "warn" },
  { action: "auth.bilibili_login", label: "扫码登录", targetType: "auth", variant: "success" },
  { action: "auth.one_time_login", label: "登录码登录", targetType: "auth", variant: "accent" },
  { action: "auth.emergency_login", label: "应急口令登录", targetType: "auth", variant: "warn" },
];

const ACTION_META_MAP = new Map<string, ActionMeta>(
  KNOWN_ACTIONS.map((item) => [item.action, item]),
);

function resolveActionDisplay(action: string): {
  label: string;
  variant: BadgeVariant;
} {
  const known = ACTION_META_MAP.get(action);
  if (known) return { label: known.label, variant: known.variant };
  if (action.includes("delete") || action.includes("remove")) {
    return { label: action, variant: "destructive" };
  }
  if (action.includes("create") || action.includes("publish") || action.includes("login")) {
    return { label: action, variant: "success" };
  }
  if (action.includes("revoke") || action.includes("archive")) {
    return { label: action, variant: "warn" };
  }
  return { label: action, variant: "default" };
}

function formatBeijingDateTimeSeconds(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: siteConfig.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(parsed);
}

function hasDetailContent(
  detail: Record<string, unknown> | null,
): detail is Record<string, unknown> {
  return Boolean(detail && Object.keys(detail).length > 0);
}

async function copyJson(text: string): Promise<boolean> {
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

export function AdminAuditLogsManager() {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [targetType, setTargetType] = useState<AdminAuditTargetType | "">("");
  const [actionFilter, setActionFilter] = useState("");
  const [actorUid, setActorUid] = useState("");
  const [dateRange, setDateRange] = useState<DateRangeValue>({
    from: "",
    to: "",
  });
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<AdminAuditLogDto[]>([]);
  const [total, setTotal] = useState(0);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [showRefreshing, setShowRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 管理员名册（用于操作人下拉与头像反查，加载失败静默降级）
  const [adminUsers, setAdminUsers] = useState<AdminUserRecordDto[]>([]);

  // 展开的详情行 & 复制反馈
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedQuery) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedQuery]);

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

  // 加载管理员名册用于筛选选项和头像展示
  useEffect(() => {
    const controller = new AbortController();
    void listAdminUsers(controller.signal)
      .then((users) => {
        if (!controller.signal.aborted) setAdminUsers(users);
      })
      .catch(() => {
        // Non-blocking enrichment
      });
    return () => controller.abort();
  }, []);

  const avatarByUid = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const user of adminUsers) {
      map.set(user.uid, user.avatarUrl);
    }
    return map;
  }, [adminUsers]);

  const availableActionOptions = useMemo(() => {
    if (!targetType) return KNOWN_ACTIONS;
    return KNOWN_ACTIONS.filter((item) => item.targetType === targetType);
  }, [targetType]);

  const loadLogs = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setFetching(true);
    setLoadError(null);
    try {
      const res = await listAdminAuditLogs(
        {
          q: debouncedQuery || undefined,
          targetType: targetType || undefined,
          action: actionFilter || undefined,
          actorUid: actorUid || undefined,
          from: dateRange.from || undefined,
          to: dateRange.to || undefined,
          page,
          pageSize: PAGE_SIZE,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setItems(res.items);
      setTotal(res.total);
      setHasLoaded(true);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setFetching(false);
    }
  }, [
    debouncedQuery,
    targetType,
    actionFilter,
    actorUid,
    dateRange.from,
    dateRange.to,
    page,
  ]);

  useEffect(() => {
    void loadLogs();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadLogs]);

  const hasFilters = Boolean(
    searchInput.trim() ||
      targetType ||
      actionFilter ||
      actorUid ||
      dateRange.from ||
      dateRange.to,
  );

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setTargetType("");
    setActionFilter("");
    setActorUid("");
    setDateRange({ from: "", to: "" });
    setPage(1);
  };

  const handleTargetTypeChange = (nextVal: string) => {
    const nextType = nextVal === "all" ? "" : (nextVal as AdminAuditTargetType);
    setTargetType(nextType);
    if (nextType && actionFilter) {
      const meta = ACTION_META_MAP.get(actionFilter);
      if (meta && meta.targetType !== nextType) {
        setActionFilter("");
      }
    }
    setPage(1);
  };

  const handleActionFilterChange = (nextVal: string) => {
    setActionFilter(nextVal === "all" ? "" : nextVal);
    setPage(1);
  };

  const handleActorUidChange = (nextUid: string) => {
    setActorUid(nextUid === "all" ? "" : nextUid);
    setPage(1);
  };

  const handleDateRangeChange = (nextRange: DateRangeValue) => {
    setDateRange(nextRange);
    setPage(1);
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyDetail = async (id: string, detail: Record<string, unknown>) => {
    const ok = await copyJson(JSON.stringify(detail, null, 2));
    if (!ok) {
      toast.error("复制失败，请手动选中复制");
      return;
    }
    setCopiedId(id);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
      copiedTimerRef.current = null;
    }, 1600);
    toast.success("已复制变更详情 JSON");
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const showInitialSkeleton = !hasLoaded && fetching;
  const actorKnownInList = adminUsers.some((u) => u.uid === actorUid);

  return (
    <div className="space-y-4 min-w-0">
      <AdminPageHeader
        title="操作日志"
        count={hasLoaded && total > 0 ? `共 ${total} 条` : null}
        description="全站后台写操作与管理员登录审计留痕（仅主管理员可查阅，记录只增不改不删）。"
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
                type="button"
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
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={fetching}
              onClick={() => void loadLogs()}
            >
              <RefreshCw
                className={cn("size-3.5", fetching && "animate-spin")}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              刷新
            </Button>
          </>
        }
        filters={
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {/* 关键词检索 */}
            <div className="relative w-full sm:w-56 xl:w-64 shrink-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="搜索操作人、目标标题或 ID"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    setDebouncedQuery(searchInput.trim());
                    setPage(1);
                  }
                }}
                placeholder="搜索操作人、目标或 ID..."
                className="flex h-8 w-full rounded-md border border-transparent bg-surface-muted/75 pl-8 pr-7 text-base sm:text-[13px] text-ink placeholder:text-ink-muted transition-[background-color,border-color] duration-150 hover:bg-surface-muted focus:border-line-strong focus:bg-surface focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
              />
              {searchInput ? (
                <button
                  type="button"
                  aria-label="清空搜索词"
                  onClick={() => {
                    setSearchInput("");
                    setDebouncedQuery("");
                    setPage(1);
                  }}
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

            {/* 目标模块筛选 */}
            <div className="w-32 shrink-0">
              <Select
                value={targetType || "all"}
                onValueChange={handleTargetTypeChange}
              >
                <SelectTrigger
                  aria-label="按目标模块筛选"
                  className="h-8 border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部模块</SelectItem>
                  {TARGET_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* 操作动作筛选 */}
            <div className="w-36 shrink-0">
              <Select
                value={actionFilter || "all"}
                onValueChange={handleActionFilterChange}
              >
                <SelectTrigger
                  aria-label="按动作筛选"
                  className="h-8 border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部动作</SelectItem>
                  {availableActionOptions.map((opt) => (
                    <SelectItem key={opt.action} value={opt.action}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* 操作人筛选 */}
            <div className="w-36 shrink-0">
              <Select
                value={actorUid || "all"}
                onValueChange={handleActorUidChange}
              >
                <SelectTrigger
                  aria-label="按操作人筛选"
                  className="h-8 border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部操作人</SelectItem>
                  {actorUid && !actorKnownInList ? (
                    <SelectItem value={actorUid}>UID {actorUid}</SelectItem>
                  ) : null}
                  {adminUsers.map((user) => (
                    <SelectItem key={user.uid} value={user.uid}>
                      {user.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* 时间范围筛选 */}
            <DateRangePicker
              value={dateRange}
              onChange={handleDateRangeChange}
              placeholder="时间范围"
              align="start"
              className="border-transparent bg-surface-muted/75 shadow-none hover:border-transparent hover:bg-surface-muted"
            />
          </div>
        }
      />

      {/* 日志列表容器 */}
      <section
        className={cn(
          "@container min-w-0 transition-opacity duration-150",
          showRefreshing && fetching && "opacity-65",
        )}
      >
        {showInitialSkeleton ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                aria-hidden="true"
                className="flex flex-col gap-2 @[760px]:flex-row @[760px]:items-center @[760px]:gap-4 px-4 py-3 min-w-0"
              >
                <Skeleton className="h-3.5 w-32 shrink-0" />
                <div className="flex items-center gap-2 @[760px]:w-48 shrink-0">
                  <Skeleton className="size-6 rounded-full shrink-0" />
                  <Skeleton className="h-4 w-28" />
                </div>
                <Skeleton className="h-5 w-24 rounded-md shrink-0" />
                <Skeleton className="h-4 flex-1 max-w-xs" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="error"
              message={loadError}
              onRetry={() => void loadLogs()}
            />
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="empty"
              message={
                hasFilters
                  ? "没有匹配当前筛选条件的操作日志。"
                  : "暂无操作日志记录。"
              }
              action={
                hasFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleResetFilters}
                  >
                    清空筛选
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
              {items.map((log) => {
                const actionDisplay = resolveActionDisplay(log.action);
                const authModeDisplay = AUTH_MODE_SHORT_LABEL[log.actorAuthMode];
                const hasDetail = hasDetailContent(log.detailJson);
                const isExpanded = expandedIds.has(log.id);
                const avatarUrl = log.actorUid
                  ? avatarByUid.get(log.actorUid) ?? null
                  : null;
                const moduleLabel =
                  TARGET_TYPE_LABEL[log.targetType] ?? log.targetType;
                const isCopied = copiedId === log.id;

                return (
                  <article
                    key={log.id}
                    className="px-4 py-3 min-w-0 transition-colors duration-150 hover:bg-surface-muted/30"
                  >
                    <div className="flex flex-col gap-2 @[820px]:flex-row @[820px]:items-center @[820px]:gap-4 min-w-0">
                      {/* 时间戳 */}
                      <div className="flex items-center justify-between gap-2 @[820px]:w-[148px] shrink-0">
                        <time
                          dateTime={log.createdAt}
                          className="font-mono text-xs tabular-nums text-ink-muted whitespace-nowrap"
                        >
                          {formatBeijingDateTimeSeconds(log.createdAt)}
                        </time>

                        {/* 窄屏右侧详情展开按钮 */}
                        {hasDetail ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpand(log.id)}
                            className="@[820px]:hidden h-6 px-2 text-xs text-ink-secondary"
                          >
                            <span>详情</span>
                            <ChevronDown
                              className={cn(
                                "size-3 transition-transform duration-150",
                                isExpanded && "rotate-180",
                              )}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </Button>
                        ) : null}
                      </div>

                      {/* 操作人（头像 + 昵称 + 角色 + 登录方式） */}
                      <div className="flex items-center gap-2 @[820px]:w-[228px] shrink-0 min-w-0">
                        <UploaderAvatar
                          url={avatarUrl}
                          name={log.actorName}
                          size="xs"
                          className="size-6 text-[11px]"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {log.actorUid ? (
                              <button
                                type="button"
                                title={`点击仅查看 ${log.actorName}（UID ${log.actorUid}）的操作`}
                                onClick={() =>
                                  handleActorUidChange(log.actorUid ?? "")
                                }
                                className="min-w-0 truncate text-xs font-medium text-ink hover:text-accent hover:underline underline-offset-4 cursor-pointer ui-focus-ring rounded-sm"
                              >
                                {log.actorName}
                              </button>
                            ) : (
                              <span className="min-w-0 truncate text-xs font-medium text-ink">
                                {log.actorName}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 min-w-0">
                            <Badge
                              variant={
                                log.actorRole === "owner" ? "accent" : "default"
                              }
                              className="px-1 py-0 text-[10px] leading-4"
                            >
                              {log.actorRole === "owner" ? "主管理" : "协管"}
                            </Badge>
                            <Badge
                              variant={authModeDisplay.variant}
                              className="px-1 py-0 text-[10px] leading-4"
                            >
                              {authModeDisplay.label}
                            </Badge>
                          </div>
                        </div>
                      </div>

                      {/* 动作标签 + 等宽 action key */}
                      <div className="flex flex-wrap items-center gap-1.5 @[820px]:w-[184px] shrink-0 min-w-0">
                        <Badge
                          variant={actionDisplay.variant}
                          className="shrink-0"
                        >
                          {actionDisplay.label}
                        </Badge>
                        {actionDisplay.label !== log.action ? (
                          <span
                            title={log.action}
                            className="truncate font-mono text-[11px] text-ink-muted max-w-full"
                          >
                            {log.action}
                          </span>
                        ) : null}
                      </div>

                      {/* 目标模块与目标快照 */}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="shrink-0 rounded-sm bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary">
                            {moduleLabel}
                          </span>
                          <span
                            title={log.targetLabel ?? log.targetId ?? undefined}
                            className="min-w-0 truncate text-[13px] text-ink"
                          >
                            {log.targetLabel?.trim() ||
                              log.targetId?.trim() ||
                              "—"}
                          </span>
                        </div>
                        {log.targetLabel && log.targetId ? (
                          <p className="font-mono text-[11px] tabular-nums text-ink-muted truncate">
                            ID: {log.targetId}
                          </p>
                        ) : null}
                      </div>

                      {/* 桌面端详情展开按钮 */}
                      <div className="hidden @[820px]:flex items-center justify-end w-16 shrink-0">
                        {hasDetail ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpand(log.id)}
                            className="h-7 px-2 text-xs text-ink-secondary hover:text-ink"
                          >
                            <span>详情</span>
                            <ChevronDown
                              className={cn(
                                "size-3 transition-transform duration-150",
                                isExpanded && "rotate-180",
                              )}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {/* 可展开的精简变更详情 JSON */}
                    {hasDetail && isExpanded && log.detailJson ? (
                      <div className="mt-2.5 pt-2.5 border-t border-line/70">
                        <div className="relative rounded-md border border-line bg-surface-muted/55">
                          <div className="flex items-center justify-between gap-2 border-b border-line/70 px-3 py-1.5">
                            <span className="font-mono text-[11px] text-ink-muted">
                              变更详情（detailJson）
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                void handleCopyDetail(log.id, log.detailJson!)
                              }
                              className="h-6 px-2 text-[11px] text-ink-secondary hover:text-ink"
                            >
                              {isCopied ? (
                                <>
                                  <Check
                                    className="size-3 text-status-ok"
                                    strokeWidth={2}
                                    aria-hidden="true"
                                  />
                                  已复制
                                </>
                              ) : (
                                <>
                                  <Copy
                                    className="size-3"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                  复制
                                </>
                              )}
                            </Button>
                          </div>
                          <pre className="p-3 font-mono text-xs leading-relaxed text-ink-secondary overflow-x-auto max-h-72">
                            {JSON.stringify(log.detailJson, null, 2)}
                          </pre>
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>

            {/* 分页条 */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-ink-muted">
              <span className="font-mono tabular-nums">
                第 {page} / {totalPages} 页 · 共 {total} 条
              </span>
              <div className="inline-flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || fetching}
                  onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                >
                  <ChevronLeft
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  上一页
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages || fetching}
                  onClick={() =>
                    setPage((prev) => Math.min(totalPages, prev + 1))
                  }
                >
                  下一页
                  <ChevronRight
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </Button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
