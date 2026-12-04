import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  Film,
  Gamepad2,
  HeartHandshake,
  Inbox,
  Info,
  Loader2,
  LogOut,
  Moon,
  Pencil,
  Radio,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldBan,
  Sun,
  UserCog,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useSearchParams,
} from "react-router";
import { siteConfig } from "@/config/site.config";
import type { AdminAuthMode } from "@/shared/types";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Toaster,
  toast,
} from "@/web/components/ui";
import {
  AdminHeaderProvider,
  useAdminEditMode,
  useAdminHeaderLogout,
  useAdminHeaderUser,
  useAdminSession,
} from "@/web/contexts/AdminHeaderContext";
import { useTheme } from "@/web/hooks/useTheme";
import { cn } from "@/web/lib/utils";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end: boolean;
  ownerOnly?: boolean;
}

const PUBLIC_NAV_ITEMS: readonly NavItem[] = [
  { to: "/", label: "影音", icon: Film, end: true },
  { to: "/games", label: "游戏", icon: Gamepad2, end: false },
  { to: "/streams", label: "直播记录", icon: CalendarDays, end: false },
  { to: "/about", label: "关于", icon: Info, end: false },
];

const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  { to: "/admin", label: "收件箱", icon: Inbox, end: true },
  { to: "/admin/works", label: "作品", icon: Film, end: false },
  { to: "/admin/tracked-ups", label: "跟踪 UP", icon: Radio, end: false },
  { to: "/admin/contributors", label: "贡献者", icon: HeartHandshake, end: false },
  { to: "/admin/blocklist", label: "黑名单", icon: ShieldBan, end: false },
  { to: "/admin/users", label: "管理员", icon: UserCog, end: false, ownerOnly: true },
  { to: "/admin/audit-logs", label: "日志", icon: ScrollText, end: false, ownerOnly: true },
  { to: "/admin/settings", label: "设置", icon: Settings, end: false, ownerOnly: true },
];

const ADMIN_AUTH_MODE_LABEL: Record<AdminAuthMode, string> = {
  "bilibili-qr": "B 站扫码登录",
  "one-time-code": "一次性登录码",
  "emergency-password": "应急口令登录",
  "dev-bypass": "本地开发免登",
};

const ADMIN_AUTH_MODE_SHORT: Record<
  Exclude<AdminAuthMode, "bilibili-qr">,
  { label: string; variant: "outline" | "warn" }
> = {
  "one-time-code": { label: "一次性码", variant: "outline" },
  "emergency-password": { label: "应急模式", variant: "warn" },
  "dev-bypass": { label: "开发免登", variant: "warn" },
};

const ROUTE_SEARCH_CONFIG: Record<
  string,
  { placeholder: string; ariaLabel: string }
> = {
  "/": { placeholder: "搜索影音…", ariaLabel: "搜索影音" },
  "/games": { placeholder: "搜索游戏…", ariaLabel: "搜索游戏" },
  "/streams": { placeholder: "搜索场次…", ariaLabel: "搜索直播记录" },
};

function ThemeIcon({ theme }: { theme: "light" | "dark" }) {
  if (theme === "dark") {
    return <Moon className="size-4" strokeWidth={1.75} aria-hidden="true" />;
  }
  return <Sun className="size-4" strokeWidth={1.75} aria-hidden="true" />;
}

function LayoutShellInner() {
  const { theme, toggleTheme } = useTheme();
  const { pathname } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const adminUser = useAdminHeaderUser();
  const adminLogout = useAdminHeaderLogout();
  const { logout: sessionLogout } = useAdminSession();
  const { canEdit, editMode, toggleEditMode } = useAdminEditMode();
  const [loggingOut, setLoggingOut] = useState(false);

  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");
  const searchConfig = ROUTE_SEARCH_CONFIG[pathname] ?? null;
  const qParam = searchConfig ? (searchParams.get("q") ?? "") : "";

  const [searchInput, setSearchInput] = useState(qParam);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const debounceRef = useRef<number | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement | null>(null);

  const clearPendingDebounce = useCallback(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  // URL ?q= 外部变更（如点击清空筛选、浏览器前进/后退）时同步回输入框
  useEffect(() => {
    clearPendingDebounce();
    setSearchInput(qParam);
  }, [qParam, clearPendingDebounce]);

  // 路由切换时收起窄屏展开搜索条并取消未落地的防抖写入
  useEffect(() => {
    setMobileSearchOpen(false);
    clearPendingDebounce();
  }, [pathname, clearPendingDebounce]);

  // 卸载清理定时器
  useEffect(() => {
    return () => {
      clearPendingDebounce();
    };
  }, [clearPendingDebounce]);

  // 窄屏展开原位搜索条时自动聚焦输入框
  useEffect(() => {
    if (mobileSearchOpen) {
      const rafId = window.requestAnimationFrame(() => {
        mobileInputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [mobileSearchOpen]);

  const commitSearch = useCallback(
    (value: string) => {
      clearPendingDebounce();
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const trimmed = value.trim();
          if (trimmed) next.set("q", trimmed);
          else next.delete("q");
          return next;
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [clearPendingDebounce, setSearchParams],
  );

  const handleSearchInputChange = (nextValue: string) => {
    setSearchInput(nextValue);
    clearPendingDebounce();
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      commitSearch(nextValue);
    }, 300);
  };

  const handleSearchKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitSearch(searchInput);
    }
  };

  const handleClearSearch = () => {
    setSearchInput("");
    commitSearch("");
  };

  const handleCloseMobileSearch = () => {
    setMobileSearchOpen(false);
    window.requestAnimationFrame(() => {
      mobileTriggerRef.current?.focus();
    });
  };

  const effectiveLogout = adminLogout ?? sessionLogout;

  const handleAdminLogoutClick = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await effectiveLogout();
    } finally {
      setLoggingOut(false);
    }
  };

  const navItems: readonly NavItem[] = isAdminRoute
    ? adminUser
      ? ADMIN_NAV_ITEMS.filter(
          (item) => !item.ownerOnly || adminUser.role === "owner",
        )
      : []
    : PUBLIC_NAV_ITEMS;
  const hasActiveQuery = qParam.trim().length > 0;
  const adminRoleLabel = adminUser?.role === "owner" ? "主管理" : "协管";
  const adminAuthModeShort =
    adminUser && adminUser.authMode !== "bilibili-qr"
      ? ADMIN_AUTH_MODE_SHORT[adminUser.authMode]
      : null;

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink overflow-x-clip">
      <header className="sticky top-0 z-30 h-12 w-full border-b border-line bg-surface transition-colors duration-150">
        <div className="flex items-center justify-between gap-1.5 sm:gap-2 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] h-full w-full px-3 sm:px-5">
          {/* 左槽：前台为品牌标识，后台为返回前台 */}
          <div className="flex items-center justify-start min-w-0 shrink-0 lg:shrink">
            {isAdminRoute ? (
              <Link
                to="/"
                aria-label="返回前台"
                title="返回前台"
                className="inline-flex items-center gap-1.5 h-8 px-1.5 sm:px-2 -ml-1 rounded-md text-xs sm:text-[13px] font-medium text-ink-secondary hover:text-ink hover:bg-surface-muted/70 whitespace-nowrap transition-colors duration-150 ui-focus-ring"
              >
                <ArrowLeft
                  className="size-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">返回前台</span>
              </Link>
            ) : (
              <Link
                to="/"
                aria-label={siteConfig.name}
                className="group inline-flex items-center gap-1.5 sm:gap-2 min-w-0 shrink rounded-md py-1 ui-focus-ring"
              >
                <img
                  src="/favicon.svg"
                  alt=""
                  aria-hidden="true"
                  className="size-5 shrink-0"
                />
                <span className="hidden sm:inline truncate text-[13px] sm:text-sm font-semibold tracking-tight ui-display-heading">
                  {siteConfig.name}
                </span>
              </Link>
            )}
          </div>

          {/* 中槽：前台 4 入口 / 后台按角色动态裁剪模块，统一底沿 2px 指示线 */}
          <nav
            aria-label={isAdminRoute ? "后台模块导航" : "主导航"}
            className="h-full flex items-center gap-0.5 sm:gap-1 min-w-0"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.end
                ? pathname === item.to
                : pathname === item.to || pathname.startsWith(`${item.to}/`);
              const labelClass = isAdminRoute
                ? navItems.length > 5
                  ? "hidden lg:inline"
                  : "hidden md:inline"
                : "hidden sm:inline";
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  aria-label={item.label}
                  title={item.label}
                  className={cn(
                    "h-full inline-flex items-center justify-center min-w-8 whitespace-nowrap relative transition-colors duration-150 ui-focus-ring",
                    isAdminRoute
                      ? "gap-1 xl:gap-1.5 px-1.5 sm:px-2 xl:px-2.5 text-xs xl:text-[13px]"
                      : "gap-1.5 px-1.5 sm:px-2.5 text-[13px]",
                    isActive
                      ? "text-ink font-medium"
                      : "text-ink-secondary hover:text-ink",
                  )}
                >
                  <Icon
                    className="size-4 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className={labelClass}>{item.label}</span>
                  {isActive ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-0 inset-x-1.5 sm:inset-x-2 h-0.5 rounded-full bg-accent"
                    />
                  ) : null}
                </NavLink>
              );
            })}
          </nav>

          {/* 右槽：前台搜索+主题+已登录管理员控制区 / 后台主题+管理员登录态 */}
          <div className="flex items-center justify-end gap-0.5 sm:gap-1 shrink-0 min-w-0">
            {!isAdminRoute && searchConfig ? (
              <>
                {/* 桌面宽屏（lg+）常驻定宽搜索框 */}
                <div className="hidden lg:block relative w-44 xl:w-56 shrink-0">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(event) =>
                      handleSearchInputChange(event.target.value)
                    }
                    onKeyDown={handleSearchKeyDown}
                    placeholder={searchConfig.placeholder}
                    aria-label={searchConfig.ariaLabel}
                    className="h-8 w-full rounded-md border border-transparent bg-surface-muted/75 pl-8 pr-7 text-[13px] text-ink placeholder:text-ink-muted hover:bg-surface-muted focus:border-line-strong focus:bg-surface focus:outline-none transition-[border-color,background-color] duration-150 [&::-webkit-search-cancel-button]:appearance-none"
                  />
                  {searchInput.length > 0 ? (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      aria-label="清空搜索"
                      className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex size-6 items-center justify-center rounded-sm text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer transition-colors duration-150 ui-focus-ring"
                    >
                      <X
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  ) : null}
                </div>

                {/* 中窄屏（< lg）搜索触发按钮 */}
                <Button
                  ref={mobileTriggerRef}
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="lg:hidden relative size-8 text-ink-secondary hover:text-ink"
                  onClick={() => setMobileSearchOpen(true)}
                  aria-label={searchConfig.ariaLabel}
                  aria-expanded={mobileSearchOpen}
                  title={searchConfig.placeholder}
                >
                  <Search
                    className="size-4"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  {hasActiveQuery ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-accent"
                    />
                  ) : null}
                </Button>
              </>
            ) : null}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 text-ink-secondary hover:text-ink shrink-0"
              onClick={toggleTheme}
              aria-label={
                theme === "dark" ? "切换到亮色主题" : "切换到暗色主题"
              }
              aria-pressed={theme === "dark"}
              title={theme === "dark" ? "切换到亮色主题" : "切换到暗色主题"}
            >
              <ThemeIcon theme={theme} />
            </Button>

            {isAdminRoute ? (
              adminUser ? (
                <div className="inline-flex items-center gap-1 min-w-0 shrink-0">
                  <div
                    title={`${adminUser.name} · ${adminRoleLabel} · ${ADMIN_AUTH_MODE_LABEL[adminUser.authMode]}${adminUser.uid ? ` (UID ${adminUser.uid})` : ""}`}
                    aria-label={`当前管理员：${adminUser.name}（${adminRoleLabel}，${ADMIN_AUTH_MODE_LABEL[adminUser.authMode]}）`}
                    className="inline-flex items-center gap-1.5 h-8 pl-1 pr-1.5 rounded-md text-xs text-ink-secondary select-none min-w-0 max-w-[16rem]"
                  >
                    <UploaderAvatar
                      url={adminUser.avatarUrl}
                      name={adminUser.name}
                      size="xs"
                      className="size-6 text-[11px]"
                    />
                    <span className="hidden xl:inline truncate max-w-[6.5rem] font-medium text-ink">
                      {adminUser.name}
                    </span>
                    <Badge
                      variant={adminUser.role === "owner" ? "accent" : "default"}
                      className="hidden sm:inline-flex shrink-0"
                    >
                      {adminRoleLabel}
                    </Badge>
                    {adminAuthModeShort ? (
                      <Badge
                        variant={adminAuthModeShort.variant}
                        className="hidden 2xl:inline-flex shrink-0"
                      >
                        {adminAuthModeShort.label}
                      </Badge>
                    ) : null}
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={loggingOut}
                    onClick={() => void handleAdminLogoutClick()}
                    aria-label="退出登录"
                    title="退出登录"
                    className="size-8 text-ink-secondary hover:text-status-danger shrink-0"
                  >
                    {loggingOut ? (
                      <Loader2
                        className="size-3.5 animate-spin"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <LogOut
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                  </Button>
                </div>
              ) : null
            ) : adminUser ? (
              <div className="inline-flex items-center gap-0.5 sm:gap-1 min-w-0 shrink-0">
                {canEdit ? (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={toggleEditMode}
                    aria-pressed={editMode}
                    aria-label={editMode ? "退出编辑模式" : "开启编辑模式"}
                    title={editMode ? "退出编辑模式" : "开启编辑模式"}
                    className={cn(
                      "relative h-8 w-8 px-0 sm:w-auto sm:px-2.5 gap-1.5 text-xs shrink-0",
                      editMode
                        ? "bg-accent-soft text-accent-soft-text border-line-accent hover:bg-accent-soft/80 hover:text-accent-soft-text"
                        : "text-ink-secondary hover:text-ink",
                    )}
                  >
                    <Pencil
                      className="size-3.5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="hidden sm:inline">
                      {editMode ? "编辑中" : "编辑"}
                    </span>
                    {editMode ? (
                      <span
                        aria-hidden="true"
                        className="sm:hidden pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-status-ok"
                      />
                    ) : null}
                  </Button>
                ) : null}

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={`管理员菜单：${adminUser.name}（${adminRoleLabel}）`}
                      title={`${adminUser.name} · ${adminRoleLabel}`}
                      className="inline-flex items-center gap-1.5 h-8 w-8 justify-center sm:w-auto sm:pl-1 sm:pr-1.5 xl:pr-2 rounded-md border border-transparent text-xs text-ink-secondary hover:text-ink hover:bg-surface-muted/70 data-[state=open]:bg-surface-muted data-[state=open]:text-ink cursor-pointer transition-colors duration-150 shrink-0 min-w-0 ui-focus-ring"
                    >
                      <UploaderAvatar
                        url={adminUser.avatarUrl}
                        name={adminUser.name}
                        size="xs"
                        className="size-6 text-[11px]"
                      />
                      <span className="hidden xl:inline truncate max-w-[6.5rem] font-medium text-ink">
                        {adminUser.name}
                      </span>
                      <ChevronDown
                        className="hidden sm:block size-3.5 text-ink-muted shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60">
                    <div className="px-2.5 py-2 flex items-center gap-2.5 min-w-0">
                      <UploaderAvatar
                        url={adminUser.avatarUrl}
                        name={adminUser.name}
                        size="sm"
                        className="size-8 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate text-[13px] font-medium text-ink">
                            {adminUser.name}
                          </span>
                          <Badge
                            variant={
                              adminUser.role === "owner" ? "accent" : "default"
                            }
                            className="shrink-0"
                          >
                            {adminRoleLabel}
                          </Badge>
                        </div>
                        <p className="truncate text-[11px] text-ink-muted leading-tight mt-0.5">
                          {ADMIN_AUTH_MODE_LABEL[adminUser.authMode]}
                          {adminUser.uid ? ` · UID ${adminUser.uid}` : ""}
                        </p>
                      </div>
                    </div>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link to="/admin">
                        <Shield
                          className="size-4 text-ink-secondary"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>进入管理后台</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={loggingOut}
                      onSelect={() => {
                        void handleAdminLogoutClick();
                      }}
                    >
                      {loggingOut ? (
                        <Loader2
                          className="size-4 animate-spin"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <LogOut
                          className="size-4"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                      <span>{loggingOut ? "正在退出…" : "退出登录"}</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : null}
          </div>
        </div>

        {/* 中窄屏（< lg）顶导内部原位覆盖搜索条，保持顶导恒定 48px */}
        {!isAdminRoute && searchConfig && mobileSearchOpen ? (
          <div
            role="search"
            className="lg:hidden absolute inset-0 z-10 flex items-center gap-2 bg-surface px-3 sm:px-5"
          >
            <div className="relative flex-1 min-w-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                ref={mobileInputRef}
                type="search"
                value={searchInput}
                onChange={(event) =>
                  handleSearchInputChange(event.target.value)
                }
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    handleCloseMobileSearch();
                    return;
                  }
                  handleSearchKeyDown(event);
                }}
                placeholder={searchConfig.placeholder}
                aria-label={searchConfig.ariaLabel}
                className="h-8 w-full rounded-md border border-line-strong bg-surface pl-9 pr-8 text-base sm:text-[13px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none transition-colors duration-150 [&::-webkit-search-cancel-button]:appearance-none"
              />
              {searchInput.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    handleClearSearch();
                    mobileInputRef.current?.focus();
                  }}
                  aria-label="清空搜索"
                  className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex size-6 items-center justify-center rounded-sm text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer transition-colors duration-150 ui-focus-ring"
                >
                  <X
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              ) : null}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleCloseMobileSearch}
              className="h-8 px-2.5 text-xs text-ink-secondary hover:text-ink shrink-0"
            >
              取消
            </Button>
          </div>
        ) : null}
      </header>

      {isAdminRoute ? (
        <main className="flex-1 w-full min-w-0 flex flex-col">
          <Outlet />
        </main>
      ) : (
        <>
          <main className="flex-1 w-full min-w-0">
            <Outlet />
          </main>

          <footer className="mt-auto border-t border-line bg-surface/60">
            <div className="max-w-6xl mx-auto px-3 sm:px-6 py-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs text-ink-muted">
              <p className="leading-relaxed max-w-2xl">
                {siteConfig.disclaimer}
              </p>
              <div className="flex items-center gap-3 shrink-0">
                <span>北京时间记录</span>
                <span aria-hidden="true">·</span>
                <span>{siteConfig.license} 开源</span>
              </div>
            </div>
          </footer>
        </>
      )}

      <Toaster />
    </div>
  );
}

export function LayoutShell() {
  return (
    <AdminHeaderProvider>
      <LayoutShellInner />
    </AdminHeaderProvider>
  );
}
