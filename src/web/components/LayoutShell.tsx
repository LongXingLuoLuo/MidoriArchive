import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Bot,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  FilePenLine,
  Film,
  Gamepad2,
  HeartHandshake,
  Inbox,
  Info,
  Loader2,
  LogOut,
  Menu,
  MessageSquarePlus,
  MessageSquareText,
  Moon,
  MoreHorizontal,
  Pencil,
  Radio,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldBan,
  Sun,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { siteConfig } from "@/config/site.config";
import type { AdminAuthMode, AdminUser } from "@/shared/types";
import { AmbientBackdrop } from "@/web/components/AmbientBackdrop";
import { FeedbackDialog } from "@/web/components/domain";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Switch,
  Toaster,
} from "@/web/components/ui";
import {
  AdminHeaderProvider,
  useAdminEditMode,
  useAdminHeaderLogout,
  useAdminHeaderUser,
  useAdminSession,
} from "@/web/contexts/AdminHeaderContext";
import { useSiteMeta } from "@/web/hooks/useSiteMeta";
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
  { to: "/", label: "首页", icon: Search, end: true },
  { to: "/watch", label: "影音", icon: Film, end: false },
  { to: "/games", label: "游戏", icon: Gamepad2, end: false },
  { to: "/streams", label: "直播记录", icon: CalendarDays, end: false },
];

const ADMIN_PRIMARY_NAV_ITEMS: readonly NavItem[] = [
  { to: "/admin", label: "收件箱", icon: Inbox, end: true },
  { to: "/admin/works", label: "作品", icon: Film, end: false },
  { to: "/admin/suggestions", label: "粉丝反馈", icon: MessageSquareText, end: false },
  { to: "/admin/automation", label: "自动采集", icon: Bot, end: false, ownerOnly: true },
];

const ADMIN_MORE_NAV_ITEMS: readonly NavItem[] = [
  { to: "/admin/tracked-ups", label: "跟踪 UP", icon: Radio, end: false },
  { to: "/admin/contributors", label: "贡献者", icon: HeartHandshake, end: false },
  { to: "/admin/blocklist", label: "黑名单", icon: ShieldBan, end: false },
  { to: "/admin/about-editor", label: "关于页", icon: FilePenLine, end: false, ownerOnly: true },
  { to: "/admin/users", label: "管理员", icon: UserCog, end: false, ownerOnly: true },
  { to: "/admin/audit-logs", label: "操作日志", icon: ScrollText, end: false, ownerOnly: true },
  { to: "/admin/settings", label: "设置", icon: Settings, end: false, ownerOnly: true },
];

function isNavItemActive(pathname: string, item: Pick<NavItem, "to" | "end">): boolean {
  return item.end
    ? pathname === item.to
    : pathname === item.to || pathname.startsWith(`${item.to}/`);
}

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

function ThemeIcon({ theme }: { theme: "light" | "dark" }) {
  if (theme === "dark") {
    return <Moon className="size-4" strokeWidth={1.75} aria-hidden="true" />;
  }
  return <Sun className="size-4" strokeWidth={1.75} aria-hidden="true" />;
}

function AdminIdentityCard({ adminUser }: { adminUser: AdminUser }) {
  const adminRoleLabel = adminUser.role === "owner" ? "主管理" : "协管";
  const adminAuthModeShort =
    adminUser.authMode !== "bilibili-qr"
      ? ADMIN_AUTH_MODE_SHORT[adminUser.authMode]
      : null;

  return (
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
            variant={adminUser.role === "owner" ? "accent" : "default"}
            className="shrink-0"
          >
            {adminRoleLabel}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 min-w-0">
          <span className="truncate text-[11px] text-ink-muted leading-tight">
            {ADMIN_AUTH_MODE_LABEL[adminUser.authMode]}
            {adminUser.uid ? ` · UID ${adminUser.uid}` : ""}
          </span>
          {adminAuthModeShort ? (
            <Badge
              variant={adminAuthModeShort.variant}
              className="h-4 px-1 py-0 text-[10px] leading-none shrink-0"
            >
              {adminAuthModeShort.label}
            </Badge>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function LayoutShellInner() {
  const { theme, toggleTheme } = useTheme();
  const siteMeta = useSiteMeta();
  const { pathname } = useLocation();
  const adminUser = useAdminHeaderUser();
  const adminLogout = useAdminHeaderLogout();
  const { logout: sessionLogout } = useAdminSession();
  const { canEdit, editMode, toggleEditMode } = useAdminEditMode();
  const [loggingOut, setLoggingOut] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");

  useEffect(() => {
    if (isAdminRoute) {
      setIsScrolled(false);
      return;
    }
    const updateScrolled = () => {
      setIsScrolled(window.scrollY > 8);
    };
    updateScrolled();
    window.addEventListener("scroll", updateScrolled, { passive: true });
    return () => window.removeEventListener("scroll", updateScrolled);
  }, [isAdminRoute]);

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

  const adminPrimaryItems: readonly NavItem[] =
    isAdminRoute && adminUser
      ? ADMIN_PRIMARY_NAV_ITEMS.filter(
          (item) => !item.ownerOnly || adminUser.role === "owner",
        )
      : [];

  const adminMoreItems: readonly NavItem[] =
    isAdminRoute && adminUser
      ? ADMIN_MORE_NAV_ITEMS.filter(
          (item) => !item.ownerOnly || adminUser.role === "owner",
        )
      : [];

  const activeAdminMoreItem = isAdminRoute
    ? (adminMoreItems.find((item) => isNavItemActive(pathname, item)) ?? null)
    : null;
  const activeAdminNavItem = isAdminRoute
    ? ([...adminPrimaryItems, ...adminMoreItems].find((item) =>
        isNavItemActive(pathname, item),
      ) ?? null)
    : null;
  const currentAdminPageTitle = adminUser
    ? (activeAdminNavItem?.label ?? "管理后台")
    : "管理后台";

  const isAboutActive = pathname === "/about" || pathname.startsWith("/about/");
  const isCreditsActive = pathname === "/credits" || pathname.startsWith("/credits/");
  const isFaqActive = pathname === "/faq" || pathname.startsWith("/faq/");
  const isPublicMoreActive = isAboutActive || isCreditsActive || isFaqActive;
  const isAdminMoreActive = Boolean(activeAdminMoreItem);
  const adminRoleLabel = adminUser?.role === "owner" ? "主管理" : "协管";
  const showForegroundEditingIndicator = !isAdminRoute && canEdit && editMode;
  const ActiveAdminMoreIcon = activeAdminMoreItem?.icon ?? MoreHorizontal;

  return (
    <div className="relative isolate min-h-screen flex flex-col bg-canvas text-ink overflow-x-clip">
      {!isAdminRoute ? <AmbientBackdrop /> : null}
      <header
        className={cn(
          "sticky top-0 z-30 h-12 w-full border-b transition-[background-color,border-color,backdrop-filter] duration-150",
          isAdminRoute
            ? "border-line bg-surface"
            : isScrolled
              ? "border-line bg-canvas/85 backdrop-blur-md"
              : "border-transparent bg-transparent",
        )}
      >
        {isAdminRoute ? (
          <div className="flex md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center justify-between gap-2 h-full w-full px-3 sm:px-5">
            {/* 后台左槽：桌面端品牌，移动端品牌 + 当前页标题 */}
            <div className="flex items-center justify-start gap-2 min-w-0">
              <Link
                to="/"
                aria-label={siteMeta.name}
                className="group inline-flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0 rounded-md py-1 ui-press ui-focus-ring"
              >
                <img
                  src="/favicon.svg"
                  alt=""
                  aria-hidden="true"
                  className="size-5 shrink-0"
                />
                <span className="hidden md:inline truncate text-sm font-semibold tracking-tight ui-display-heading">
                  {siteMeta.name}
                </span>
              </Link>
              <span
                aria-hidden="true"
                className="md:hidden text-xs text-line-strong select-none shrink-0"
              >
                /
              </span>
              <span className="md:hidden truncate text-[13px] font-semibold tracking-tight text-ink min-w-0">
                {currentAdminPageTitle}
              </span>
            </div>

            {/* 后台中槽：桌面端高频 4 项 + 更多（子页激活时直显子页名） */}
            <div className="hidden md:flex h-full items-center justify-center gap-1 min-w-0">
              {adminUser ? (
                <nav
                  aria-label="后台模块导航"
                  className="h-full flex items-center gap-1 min-w-0"
                >
                  {adminPrimaryItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = isNavItemActive(pathname, item);
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end}
                        aria-label={item.label}
                        title={item.label}
                        className={cn(
                          "h-full inline-flex items-center justify-center whitespace-nowrap relative transition-colors duration-150 ui-press ui-focus-ring gap-1.5 px-2.5 text-[13px]",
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
                        <span>{item.label}</span>
                        {isActive ? (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute bottom-0 inset-x-2 h-0.5 rounded-full bg-accent"
                          />
                        ) : null}
                      </NavLink>
                    );
                  })}

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={
                          activeAdminMoreItem
                            ? `更多（当前：${activeAdminMoreItem.label}）`
                            : "更多"
                        }
                        title={activeAdminMoreItem?.label ?? "更多"}
                        className={cn(
                          "h-full inline-flex items-center justify-center whitespace-nowrap relative transition-colors duration-150 ui-press ui-focus-ring gap-1.5 px-2.5 text-[13px] cursor-pointer",
                          isAdminMoreActive
                            ? "text-ink font-medium"
                            : "text-ink-secondary hover:text-ink data-[state=open]:text-ink",
                        )}
                      >
                        <ActiveAdminMoreIcon
                          className="size-4 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{activeAdminMoreItem?.label ?? "更多"}</span>
                        <ChevronDown
                          className="size-3.5 text-ink-muted shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        {isAdminMoreActive ? (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute bottom-0 inset-x-2 h-0.5 rounded-full bg-accent"
                          />
                        ) : null}
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      {adminMoreItems.map((item) => {
                        const Icon = item.icon;
                        const itemActive = isNavItemActive(pathname, item);
                        return (
                          <DropdownMenuItem
                            key={item.to}
                            asChild
                            className={cn(
                              itemActive &&
                                "bg-accent-soft text-accent-soft-text font-medium focus:bg-accent-soft focus:text-accent-soft-text",
                            )}
                          >
                            <Link
                              to={item.to}
                              aria-current={itemActive ? "page" : undefined}
                            >
                              <Icon
                                className={cn(
                                  "size-4",
                                  itemActive
                                    ? "text-accent-soft-text"
                                    : "text-ink-secondary",
                                )}
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                              <span>{item.label}</span>
                            </Link>
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </nav>
              ) : null}
            </div>

            {/* 后台右槽：主题切换恒靠右 + 桌面账号菜单 / 移动端完整导航汉堡菜单 */}
            <div className="flex items-center justify-end gap-1.5 shrink-0 min-w-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 text-ink-secondary hover:text-ink shrink-0 ui-press"
                onClick={toggleTheme}
                aria-label={
                  theme === "dark" ? "切换到亮色主题" : "切换到暗色主题"
                }
                aria-pressed={theme === "dark"}
                title={theme === "dark" ? "切换到亮色主题" : "切换到暗色主题"}
              >
                <ThemeIcon theme={theme} />
              </Button>

              {adminUser ? (
                <>
                  {/* 桌面端管理员账号下拉 */}
                  <div className="hidden md:flex items-center">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={`管理员菜单：${adminUser.name}（${adminRoleLabel}）`}
                          title={`${adminUser.name} · ${adminRoleLabel}`}
                          className="inline-flex items-center gap-1.5 h-8 pl-1 pr-1.5 xl:pr-2 rounded-md border border-transparent text-xs text-ink-secondary hover:text-ink hover:bg-surface-muted/70 data-[state=open]:bg-surface-muted data-[state=open]:text-ink cursor-pointer transition-colors duration-150 shrink-0 min-w-0 ui-press ui-focus-ring"
                        >
                          <UploaderAvatar
                            url={adminUser.avatarUrl}
                            name={adminUser.name}
                            size="xs"
                            className="size-6 text-[11px] shrink-0"
                          />
                          <span className="hidden xl:inline truncate max-w-[6.5rem] font-medium text-ink">
                            {adminUser.name}
                          </span>
                          <ChevronDown
                            className="size-3.5 text-ink-muted shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-64">
                        <AdminIdentityCard adminUser={adminUser} />
                        <DropdownMenuSeparator />
                        <DropdownMenuItem asChild>
                          <Link to="/">
                            <ArrowLeft
                              className="size-4 text-ink-secondary"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>返回前台浏览</span>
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

                  {/* 移动端汉堡导航菜单（完整后台入口 + 退出登录） */}
                  <div className="md:hidden flex items-center">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="打开后台导航菜单"
                          title="导航菜单"
                          className="size-8 text-ink-secondary hover:text-ink shrink-0 ui-press"
                        >
                          <Menu
                            className="size-4"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="end"
                        className="w-64 max-h-[calc(100vh-4rem)] overflow-y-auto"
                      >
                        <AdminIdentityCard adminUser={adminUser} />
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="text-[11px] font-medium text-ink-muted">
                          工作台
                        </DropdownMenuLabel>
                        {adminPrimaryItems.map((item) => {
                          const Icon = item.icon;
                          const itemActive = isNavItemActive(pathname, item);
                          return (
                            <DropdownMenuItem
                              key={item.to}
                              asChild
                              className={cn(
                                itemActive &&
                                  "bg-accent-soft text-accent-soft-text font-medium focus:bg-accent-soft focus:text-accent-soft-text",
                              )}
                            >
                              <Link
                                to={item.to}
                                aria-current={itemActive ? "page" : undefined}
                              >
                                <Icon
                                  className={cn(
                                    "size-4",
                                    itemActive
                                      ? "text-accent-soft-text"
                                      : "text-ink-secondary",
                                  )}
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                <span>{item.label}</span>
                              </Link>
                            </DropdownMenuItem>
                          );
                        })}
                        {adminMoreItems.length > 0 ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuLabel className="text-[11px] font-medium text-ink-muted">
                              更多管理
                            </DropdownMenuLabel>
                            {adminMoreItems.map((item) => {
                              const Icon = item.icon;
                              const itemActive = isNavItemActive(pathname, item);
                              return (
                                <DropdownMenuItem
                                  key={item.to}
                                  asChild
                                  className={cn(
                                    itemActive &&
                                      "bg-accent-soft text-accent-soft-text font-medium focus:bg-accent-soft focus:text-accent-soft-text",
                                  )}
                                >
                                  <Link
                                    to={item.to}
                                    aria-current={itemActive ? "page" : undefined}
                                  >
                                    <Icon
                                      className={cn(
                                        "size-4",
                                        itemActive
                                          ? "text-accent-soft-text"
                                          : "text-ink-secondary",
                                      )}
                                      strokeWidth={1.75}
                                      aria-hidden="true"
                                    />
                                    <span>{item.label}</span>
                                  </Link>
                                </DropdownMenuItem>
                              );
                            })}
                          </>
                        ) : null}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem asChild>
                          <Link to="/">
                            <ArrowLeft
                              className="size-4 text-ink-secondary"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>返回前台浏览</span>
                          </Link>
                        </DropdownMenuItem>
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
                </>
              ) : null}
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 sm:gap-2 h-full w-full px-3 sm:px-5">
          {/* 左槽：前后台统一品牌标识 */}
          <div className="flex items-center justify-start min-w-0">
            <Link
              to="/"
              aria-label={siteMeta.name}
              className="group inline-flex items-center gap-1.5 sm:gap-2 min-w-0 shrink rounded-md py-1 ui-press ui-focus-ring"
            >
              <img
                src="/favicon.svg"
                alt=""
                aria-hidden="true"
                className="size-5 shrink-0"
              />
              <span className="hidden sm:inline truncate text-[13px] sm:text-sm font-semibold tracking-tight ui-display-heading">
                {siteMeta.name}
              </span>
            </Link>
          </div>

          {/* 中槽：核心导航 + 「更多」 + 主题切换 */}
          <div className="h-full flex items-center justify-center gap-0.5 sm:gap-1 min-w-0">
              <nav
                aria-label="主导航"
                className="h-full flex items-center gap-0.5 sm:gap-1 min-w-0"
              >
                {PUBLIC_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = isNavItemActive(pathname, item);
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      aria-label={item.label}
                      title={item.label}
                      onClick={
                        item.to === "/"
                          ? (event) => {
                              if (
                                event.defaultPrevented ||
                                event.button !== 0 ||
                                event.metaKey ||
                                event.ctrlKey ||
                                event.shiftKey ||
                                event.altKey
                              ) {
                                return;
                              }
                              window.setTimeout(() => {
                                window.dispatchEvent(
                                  new CustomEvent("midori:focus-search"),
                                );
                              }, 0);
                            }
                          : undefined
                      }
                      className={cn(
                        "h-full inline-flex items-center justify-center min-w-8 whitespace-nowrap relative transition-colors duration-150 ui-press ui-focus-ring gap-1.5 px-1.5 sm:px-2.5 text-[13px]",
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
                      <span className="hidden sm:inline">{item.label}</span>
                      {isActive ? (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-0 inset-x-1.5 sm:inset-x-2 h-0.5 rounded-full bg-accent"
                        />
                      ) : null}
                    </NavLink>
                  );
                })}

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="更多"
                      title="更多"
                      className={cn(
                        "h-full inline-flex items-center justify-center min-w-8 whitespace-nowrap relative transition-colors duration-150 ui-press ui-focus-ring gap-1.5 px-1.5 sm:px-2.5 text-[13px] cursor-pointer",
                        isPublicMoreActive
                          ? "text-ink font-medium"
                          : "text-ink-secondary hover:text-ink data-[state=open]:text-ink",
                      )}
                    >
                      <MoreHorizontal
                        className="size-4 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className="hidden sm:inline">更多</span>
                      <ChevronDown
                        className="hidden sm:inline size-3.5 text-ink-muted shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      {isPublicMoreActive ? (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-0 inset-x-1.5 sm:inset-x-2 h-0.5 rounded-full bg-accent"
                        />
                      ) : null}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem
                      asChild
                      className={cn(
                        isAboutActive &&
                          "bg-accent-soft text-accent-soft-text font-medium focus:bg-accent-soft focus:text-accent-soft-text",
                      )}
                    >
                      <Link
                        to="/about"
                        aria-current={isAboutActive ? "page" : undefined}
                      >
                        <Info
                          className={cn(
                            "size-4",
                            isAboutActive
                              ? "text-accent-soft-text"
                              : "text-ink-secondary",
                          )}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>关于本站</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      asChild
                      className={cn(
                        isCreditsActive &&
                          "bg-accent-soft text-accent-soft-text font-medium focus:bg-accent-soft focus:text-accent-soft-text",
                      )}
                    >
                      <Link
                        to="/credits"
                        aria-current={isCreditsActive ? "page" : undefined}
                      >
                        <HeartHandshake
                          className={cn(
                            "size-4",
                            isCreditsActive
                              ? "text-accent-soft-text"
                              : "text-ink-secondary",
                          )}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>致谢名单</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      asChild
                      className={cn(
                        isFaqActive &&
                          "bg-accent-soft text-accent-soft-text font-medium focus:bg-accent-soft focus:text-accent-soft-text",
                      )}
                    >
                      <Link
                        to="/faq"
                        aria-current={isFaqActive ? "page" : undefined}
                      >
                        <CircleHelp
                          className={cn(
                            "size-4",
                            isFaqActive
                              ? "text-accent-soft-text"
                              : "text-ink-secondary",
                          )}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>常见问题与声明</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setFeedbackOpen(true)}>
                      <MessageSquarePlus
                        className="size-4 text-ink-secondary"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>反馈与协助</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </nav>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 text-ink-secondary hover:text-ink shrink-0 ui-press"
              onClick={toggleTheme}
              aria-label={
                theme === "dark" ? "切换到亮色主题" : "切换到暗色主题"
              }
              aria-pressed={theme === "dark"}
              title={theme === "dark" ? "切换到亮色主题" : "切换到暗色主题"}
            >
              <ThemeIcon theme={theme} />
            </Button>
          </div>

          {/* 右槽：管理员控制区（未登录保留空占位以维持三栏居中） */}
          <div className="flex items-center justify-end min-w-0">
            {adminUser ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`管理员菜单：${adminUser.name}（${adminRoleLabel}${showForegroundEditingIndicator ? "，前台编辑模式已开启" : ""}）`}
                    title={`${adminUser.name} · ${adminRoleLabel}${showForegroundEditingIndicator ? " · 编辑中" : ""}`}
                    className="inline-flex items-center gap-1.5 h-8 w-8 justify-center sm:w-auto sm:pl-1 sm:pr-1.5 xl:pr-2 rounded-md border border-transparent text-xs text-ink-secondary hover:text-ink hover:bg-surface-muted/70 data-[state=open]:bg-surface-muted data-[state=open]:text-ink cursor-pointer transition-colors duration-150 shrink-0 min-w-0 ui-press ui-focus-ring"
                  >
                    <span className="relative inline-flex shrink-0">
                      <UploaderAvatar
                        url={adminUser.avatarUrl}
                        name={adminUser.name}
                        size="xs"
                        className="size-6 text-[11px]"
                      />
                      {showForegroundEditingIndicator ? (
                        <span
                          aria-hidden="true"
                          className="sm:hidden pointer-events-none absolute -top-0.5 -right-0.5 size-2 rounded-full bg-status-ok ring-2 ring-surface"
                        />
                      ) : null}
                    </span>
                    <span className="hidden xl:inline truncate max-w-[6.5rem] font-medium text-ink">
                      {adminUser.name}
                    </span>
                    {showForegroundEditingIndicator ? (
                      <span className="hidden sm:inline-flex items-center gap-1 rounded-sm bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium leading-none text-accent-soft-text shrink-0">
                        <span
                          aria-hidden="true"
                          className="size-1.5 rounded-full bg-status-ok"
                        />
                        <span>编辑中</span>
                      </span>
                    ) : null}
                    <ChevronDown
                      className="hidden sm:block size-3.5 text-ink-muted shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <AdminIdentityCard adminUser={adminUser} />
                  <DropdownMenuSeparator />
                  {canEdit ? (
                    <DropdownMenuItem
                      role="menuitemcheckbox"
                      aria-checked={editMode}
                      onSelect={(event) => {
                        event.preventDefault();
                        toggleEditMode();
                      }}
                    >
                      <Pencil
                        className="size-4 text-ink-secondary"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>前台编辑模式</span>
                      <Switch
                        checked={editMode}
                        tabIndex={-1}
                        aria-hidden="true"
                        className="pointer-events-none ml-auto scale-90"
                      />
                    </DropdownMenuItem>
                  ) : null}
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
            ) : null}
          </div>
        </div>
        )}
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
              <p className="leading-relaxed max-w-3xl">
                {siteMeta.disclaimer}
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 shrink-0">
                <span>北京时间记录</span>
                <span aria-hidden="true">·</span>
                <span>{siteConfig.license} 开源</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setFeedbackOpen(true)}
                  className="inline-flex items-center gap-1 text-ink-secondary hover:text-ink underline-offset-4 hover:underline cursor-pointer transition-colors duration-150 ui-focus-ring rounded-sm"
                >
                  <MessageSquarePlus
                    className="size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>反馈与协助</span>
                </button>
              </div>
            </div>
          </footer>

          <FeedbackDialog
            open={feedbackOpen}
            onOpenChange={setFeedbackOpen}
            context={{ kind: "site" }}
          />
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
