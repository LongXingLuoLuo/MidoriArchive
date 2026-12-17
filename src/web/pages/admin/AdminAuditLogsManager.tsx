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
import { ACTION_META_MAP, KNOWN_ACTIONS, resolveActionDisplay, resolveAuditTarget } from "./auditLogDisplay";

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
  { value: "suggestion", label: "粉丝反馈" },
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
  suggestion: "粉丝反馈",
  blocklist: "黑名单",
  admin_user: "管理员",
  settings: "设置",
  auth: "登录认证",
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface AuditActionMeta {
  action: string;
  label: string;
  targetType: AdminAuditTargetType;
  variant: BadgeVariant;
}

const EXTRA_KNOWN_ACTIONS: readonly AuditActionMeta[] = [
  { action: "stream.auto_publish", label: "自动发布场次", targetType: "stream", variant: "accent" },
  { action: "stream.video_order", label: "调整录播排序", targetType: "stream", variant: "default" },
  { action: "video.batch_incomplete", label: "批量标记录播", targetType: "video", variant: "warn" },
  { action: "settings.prune", label: "清理图片缓存", targetType: "settings", variant: "warn" },
  { action: "archive_sync.settings.update", label: "更新采集配置", targetType: "settings", variant: "default" },
  { action: "archive_sync.run", label: "执行自动采集", targetType: "settings", variant: "accent" },
  { action: "tracker.bili.qr_generate", label: "发起节点扫码", targetType: "settings", variant: "default" },
  { action: "tracker.bili.qr_confirmed", label: "完成节点扫码", targetType: "settings", variant: "success" },
  { action: "tracker.bili.qr_cancel", label: "取消节点扫码", targetType: "settings", variant: "warn" },
];

const ALL_KNOWN_ACTIONS: readonly AuditActionMeta[] = [
  ...KNOWN_ACTIONS,
  ...EXTRA_KNOWN_ACTIONS.filter((item) => !ACTION_META_MAP.has(item.action)),
];

const ALL_ACTION_META_MAP = new Map<string, AuditActionMeta>(
  ALL_KNOWN_ACTIONS.map((item) => [item.action, item]),
);

function resolveFullActionDisplay(action: string): {
  label: string;
  variant: BadgeVariant;
} {
  const known = ALL_ACTION_META_MAP.get(action);
  if (known) return { label: known.label, variant: known.variant };
  return resolveActionDisplay(action);
}

const AUTH_MODE_TEXT: Record<AdminAuthMode, string> = {
  "bilibili-qr": "B 站扫码",
  "one-time-code": "一次性码",
  "emergency-password": "应急口令",
  "dev-bypass": "开发模式",
  system: "系统自动",
};

function resolveActorDisplay(
  log: Pick<AdminAuditLogDto, "actorName" | "actorRole" | "actorAuthMode">,
): {
  name: string;
  badge: { label: string; variant: BadgeVariant } | null;
  summaryTitle: string;
} {
  if (log.actorAuthMode === "system") {
    const systemName = log.actorName.trim() || "系统自动";
    return {
      name: systemName,
      badge: { label: "系统", variant: "accent" },
      summaryTitle:
        systemName === "系统自动" ? "系统自动" : `${systemName}（系统自动）`,
    };
  }

  const rawName = log.actorName.trim() || "未知操作人";
  const cleanedName =
    log.actorAuthMode === "emergency-password"
      ? rawName.replace(/[（(]应急[）)]$/, "").trim() || rawName
      : rawName;

  let badge: { label: string; variant: BadgeVariant } | null = null;
  if (log.actorAuthMode === "emergency-password") {
    badge = { label: "应急", variant: "warn" };
  } else if (log.actorAuthMode === "dev-bypass") {
    badge = { label: "开发", variant: "warn" };
  } else if (log.actorRole === "editor") {
    badge = { label: "协管", variant: "default" };
  }

  const roleLabel = log.actorRole === "owner" ? "主管理" : "协管";
  const authLabel = AUTH_MODE_TEXT[log.actorAuthMode] ?? log.actorAuthMode;
  return {
    name: cleanedName,
    badge,
    summaryTitle: `${cleanedName}（${roleLabel} · ${authLabel}）`,
  };
}

function resolveCleanTargetLabel(
  log: Pick<
    AdminAuditLogDto,
    "action" | "targetLabel" | "targetId" | "detailJson"
  >,
  moduleLabel: string,
): string {
  const label = log.targetLabel?.trim();
  if (label && !UUID_RE.test(label)) return label;
  const fallback = resolveAuditTarget(log);
  if (fallback && !UUID_RE.test(fallback)) return fallback;
  return `${moduleLabel}记录`;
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
    if (!targetType) return ALL_KNOWN_ACTIONS;
    return ALL_KNOWN_ACTIONS.filter((item) => item.targetType === targetType);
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
      const meta = ALL_ACTION_META_MAP.get(actionFilter);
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
                const actionDisplay = resolveFullActionDisplay(log.action);
                const actorDisplay = resolveActorDisplay(log);
                const hasDetail = hasDetailContent(log.detailJson);
                const trimmedTargetId = log.targetId?.trim() || null;
                const hasExpandable = hasDetail || Boolean(trimmedTargetId);
                const isExpanded = expandedIds.has(log.id);
                const avatarUrl = log.actorUid
                  ? avatarByUid.get(log.actorUid) ?? null
                  : null;
                const moduleLabel =
                  TARGET_TYPE_LABEL[log.targetType] ?? log.targetType;
                const targetDisplay = resolveCleanTargetLabel(log, moduleLabel);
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
                        {hasExpandable ? (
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

                      {/* 操作人（头像 + 名称 + 最多 1 个精简角标） */}
                      <div className="flex items-center gap-2 @[820px]:w-[208px] shrink-0 min-w-0">
                        <UploaderAvatar
                          url={avatarUrl}
                          name={actorDisplay.name}
                          size="xs"
                          className="size-6 text-[11px]"
                        />
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          {log.actorUid ? (
                            <button
                              type="button"
                              title={`点击仅查看 ${actorDisplay.summaryTitle}（UID ${log.actorUid}）的操作`}
                              onClick={() =>
                                handleActorUidChange(log.actorUid ?? "")
                              }
                              className="min-w-0 truncate text-xs font-medium text-ink hover:text-accent hover:underline underline-offset-4 cursor-pointer ui-focus-ring rounded-sm"
                            >
                              {actorDisplay.name}
                            </button>
                          ) : (
                            <span
                              title={actorDisplay.summaryTitle}
                              className="min-w-0 truncate text-xs font-medium text-ink"
                            >
                              {actorDisplay.name}
                            </span>
                          )}
                          {actorDisplay.badge ? (
                            <Badge
                              variant={actorDisplay.badge.variant}
                              className="shrink-0 px-1.5 py-0 text-[10px] leading-4"
                            >
                              {actorDisplay.badge.label}
                            </Badge>
                          ) : null}
                        </div>
                      </div>

                      {/* 动作标签 */}
                      <div className="flex flex-wrap items-center gap-1.5 @[820px]:w-[152px] shrink-0 min-w-0">
                        <Badge
                          variant={actionDisplay.variant}
                          className="shrink-0"
                          title={log.action}
                        >
                          {actionDisplay.label}
                        </Badge>
                      </div>

                      {/* 目标模块与目标快照 */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="shrink-0 rounded-sm bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary">
                            {moduleLabel}
                          </span>
                          <span
                            title={targetDisplay}
                            className="min-w-0 truncate text-[13px] text-ink"
                          >
                            {targetDisplay}
                          </span>
                        </div>
                      </div>

                      {/* 桌面端详情展开按钮 */}
                      <div className="hidden @[820px]:flex items-center justify-end w-16 shrink-0">
                        {hasExpandable ? (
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

                    {/* 可展开的内部 ID 与精简变更详情 JSON */}
                    {hasExpandable && isExpanded ? (
                      <div className="mt-2.5 pt-2.5 border-t border-line/70 space-y-2">
                        {trimmedTargetId ? (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                            <span className="text-ink-muted shrink-0">
                              目标 ID
                            </span>
                            <code className="font-mono text-[11px] tabular-nums text-ink-secondary break-all">
                              {trimmedTargetId}
                            </code>
                          </div>
                        ) : null}
                        {hasDetail && log.detailJson ? (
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
                        ) : null}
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
