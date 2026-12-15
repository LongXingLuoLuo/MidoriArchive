import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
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
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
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
import { useSlidingIndicator } from "@/web/hooks/useSlidingIndicator";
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

function ThemeIcon({
  theme,
  animate,
}: {
  theme: "light" | "dark";
  animate: boolean;
}) {
  return (
    <span
      key={theme}
      className={cn(
        "inline-flex items-center justify-center",
        animate && "ui-icon-swap",
      )}
    >
      {theme === "dark" ? (
        <Moon className="size-4" strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <Sun className="size-4" strokeWidth={1.75} aria-hidden="true" />
      )}
    </span>
  );
}

interface AdminAvatarMenuProps {
  adminUser: AdminUser;
  isAdminRoute: boolean;
  canEdit: boolean;
  editMode: boolean;
  loggingOut: boolean;
  pathname: string;
  onToggleEditMode: () => void;
  onLogout: () => void;
}

function AdminAvatarMenu({
  adminUser,
  isAdminRoute,
  canEdit,
  editMode,
  loggingOut,
  pathname,
  onToggleEditMode,
  onLogout,
}: AdminAvatarMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const openedByHoverAtRef = useRef(0);

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handlePointerEnter = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return;
    clearCloseTimer();
    if (!open) {
      openedByHoverAtRef.current = Date.now();
      setOpen(true);
    }
  };

  const handlePointerLeave = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return;
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 140);
  };

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    return () => clearCloseTimer();
  }, []);

  const adminRoleLabel = adminUser.role === "owner" ? "主管理" : "协管";
  const identityTooltip = [
    adminUser.name,
    adminRoleLabel,
    ADMIN_AUTH_MODE_LABEL[adminUser.authMode],
    adminUser.uid ? `UID ${adminUser.uid}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const showMobileEditDot = !isAdminRoute && canEdit && editMode;

  return (
    <div
      ref={containerRef}
      className="relative inline-flex items-center"
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <button
        type="button"
        onClick={() => {
          clearCloseTimer();
          if (open && Date.now() - openedByHoverAtRef.current < 300) {
            return;
          }
          setOpen((prev) => !prev);
        }}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`管理员菜单：${adminUser.name}`}
        title={identityTooltip}
        className={cn(
          "relative z-50 inline-flex size-7 items-center justify-center rounded-full cursor-pointer transition-all duration-200 ease-out motion-reduce:transition-none ui-focus-ring",
          open
            ? "-translate-x-2 translate-y-[22px] scale-[1.8] ring-2 ring-surface shadow-md"
            : "translate-x-0 translate-y-0 scale-100 hover:ring-2 hover:ring-line",
        )}
      >
        <UploaderAvatar
          url={adminUser.avatarUrl}
          name={adminUser.name}
          size="xs"
          className="size-7 text-[11px]"
        />
        {showMobileEditDot && !open ? (
          <span
            aria-hidden="true"
            className="sm:hidden pointer-events-none absolute -top-0.5 -right-0.5 size-2 rounded-full bg-status-ok ring-2 ring-surface"
          />
        ) : null}
      </button>

      {/* 隐形顶部桥接区（pt-3）防止鼠标从头像移向卡片时断开 hover */}
      <div
        role="menu"
        aria-hidden={!open}
        className={cn(
          "absolute top-full right-0 z-40 pt-3 origin-top-right transition-all duration-200 ease-out motion-reduce:transition-none",
          open
            ? "opacity-100 scale-100 translate-y-0 pointer-events-auto"
            : "opacity-0 scale-95 -translate-y-1.5 pointer-events-none",
        )}
      >
        <div className="w-52 rounded-2xl border border-line bg-surface shadow-card overflow-hidden">
          {/* 顶部左侧昵称，右侧预留给骑框放大头像 */}
          <div className="px-4 pt-3.5 pb-3 pr-16 min-w-0">
            <p className="truncate text-[15px] font-semibold tracking-tight text-ink">
              {adminUser.name}
            </p>
          </div>

          <div className="border-t border-line p-1.5 space-y-0.5">
            {!isAdminRoute && canEdit ? (
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={editMode}
                onClick={onToggleEditMode}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[13px] transition-colors duration-150 cursor-pointer ui-press ui-focus-ring",
                  editMode
                    ? "bg-accent-soft text-accent-soft-text font-medium"
                    : "text-ink hover:bg-surface-muted",
                )}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Pencil
                    className={cn(
                      "size-4",
                      editMode ? "text-accent-soft-text" : "text-ink-secondary",
                    )}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>编辑模式</span>
                </span>
                {editMode ? (
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-status-ok"
                  />
                ) : null}
              </button>
            ) : null}

            <Link
              to={isAdminRoute ? "/" : "/admin"}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[13px] text-ink hover:bg-surface-muted transition-colors duration-150 ui-press ui-focus-ring"
            >
              <span className="inline-flex items-center gap-2.5">
                {isAdminRoute ? (
                  <ArrowLeft
                    className="size-4 text-ink-secondary"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <Shield
                    className="size-4 text-ink-secondary"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
                <span>{isAdminRoute ? "前台" : "后台"}</span>
              </span>
              <ArrowRight
                className="size-3.5 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Link>

            <div className="my-1 border-t border-line" />

            <button
              type="button"
              role="menuitem"
              disabled={loggingOut}
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] text-status-danger hover:bg-status-danger-soft disabled:opacity-50 transition-colors duration-150 cursor-pointer ui-press ui-focus-ring"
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
            </button>
          </div>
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
  const [themeSwitched, setThemeSwitched] = useState(false);

  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");

  useEffect(() => {
    const updateScrolled = () => {
      setIsScrolled(window.scrollY > 8);
    };
    updateScrolled();
    window.addEventListener("scroll", updateScrolled, { passive: true });
    return () => window.removeEventListener("scroll", updateScrolled);
  }, []);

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

  const adminMoreGeneralItems = adminMoreItems.filter((item) => !item.ownerOnly);
  const adminMoreOwnerItems = adminMoreItems.filter((item) => item.ownerOnly);

  const activeAdminMoreItem = isAdminRoute
    ? (adminMoreItems.find((item) => isNavItemActive(pathname, item)) ?? null)
    : null;

  const isAboutActive = pathname === "/about" || pathname.startsWith("/about/");
  const isCreditsActive = pathname === "/credits" || pathname.startsWith("/credits/");
  const isFaqActive = pathname === "/faq" || pathname.startsWith("/faq/");
  const isPublicMoreActive = isAboutActive || isCreditsActive || isFaqActive;
  const isAdminMoreActive = Boolean(activeAdminMoreItem);

  const primaryNavItems = isAdminRoute ? adminPrimaryItems : PUBLIC_NAV_ITEMS;
  const isMoreActive = isAdminRoute ? isAdminMoreActive : isPublicMoreActive;
  const showNav = !isAdminRoute || Boolean(adminUser);

  const {
    containerRef: navRef,
    indicatorStyle: navIndicatorStyle,
    ready: navIndicatorReady,
  } = useSlidingIndicator<HTMLElement>({
    deps: [pathname, isAdminRoute, primaryNavItems.length, showNav],
  });

  const renderAdminMoreMenuItem = (item: NavItem) => {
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
        <Link to={item.to} aria-current={itemActive ? "page" : undefined}>
          <Icon
            className={cn(
              "size-4",
              itemActive ? "text-accent-soft-text" : "text-ink-secondary",
            )}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{item.label}</span>
        </Link>
      </DropdownMenuItem>
    );
  };

  return (
    <div className="relative isolate min-h-screen flex flex-col bg-canvas text-ink overflow-x-clip">
      <AmbientBackdrop />
      <header
        className={cn(
          "sticky top-0 z-30 h-12 w-full border-b transition-[background-color,border-color,backdrop-filter] duration-150",
          isScrolled
            ? "border-line bg-canvas/85 backdrop-blur-md"
            : "border-transparent bg-transparent",
        )}
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 sm:gap-2 h-full w-full px-3 sm:px-5">
          {/* 左槽：前后台统一品牌标识（后台附轻量胶囊） */}
          <div className="flex items-center justify-start gap-1.5 min-w-0">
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
            {isAdminRoute ? (
              <span className="inline-flex items-center rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium leading-none text-accent-soft-text shrink-0 select-none">
                后台
              </span>
            ) : null}
          </div>

          {/* 中槽：前后台统一核心导航 + 「更多」 + 主题切换 */}
          <div className="h-full flex items-center justify-center gap-0.5 sm:gap-1 min-w-0">
            {showNav ? (
              <nav
                ref={navRef}
                aria-label={isAdminRoute ? "后台模块导航" : "主导航"}
                className="relative h-full flex items-center gap-0.5 sm:gap-1 min-w-0"
              >
                {primaryNavItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = isNavItemActive(pathname, item);
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      data-sliding-active={isActive ? "true" : undefined}
                      aria-label={item.label}
                      title={item.label}
                      onClick={
                        !isAdminRoute && item.to === "/"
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
                    </NavLink>
                  );
                })}

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      data-sliding-active={isMoreActive ? "true" : undefined}
                      aria-label="更多"
                      title="更多"
                      className={cn(
                        "h-full inline-flex items-center justify-center min-w-8 whitespace-nowrap relative transition-colors duration-150 ui-press ui-focus-ring gap-1.5 px-1.5 sm:px-2.5 text-[13px] cursor-pointer",
                        isMoreActive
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
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="center"
                    className={isAdminRoute ? "w-36" : "w-44"}
                  >
                    {isAdminRoute ? (
                      <>
                        {adminMoreGeneralItems.map(renderAdminMoreMenuItem)}
                        {adminMoreOwnerItems.length > 0 ? (
                          <>
                            <DropdownMenuSeparator />
                            {adminMoreOwnerItems.map(renderAdminMoreMenuItem)}
                          </>
                        ) : null}
                      </>
                    ) : (
                      <>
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
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>

                {navIndicatorStyle ? (
                  <span
                    aria-hidden="true"
                    data-ready={navIndicatorReady ? "true" : "false"}
                    style={navIndicatorStyle}
                    className="ui-sliding-indicator pointer-events-none absolute bottom-0 left-0 h-0.5 px-1.5 sm:px-2"
                  >
                    <span className="block h-full w-full rounded-full bg-accent" />
                  </span>
                ) : null}
              </nav>
            ) : null}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 text-ink-secondary hover:text-ink shrink-0 ui-press"
              onClick={() => {
                setThemeSwitched(true);
                toggleTheme();
              }}
              aria-label={
                theme === "dark" ? "切换到亮色主题" : "切换到暗色主题"
              }
              aria-pressed={theme === "dark"}
              title={theme === "dark" ? "切换到亮色主题" : "切换到暗色主题"}
            >
              <ThemeIcon theme={theme} animate={themeSwitched} />
            </Button>
          </div>

          {/* 右槽：管理员快捷图标 + 悬浮放大骑框头像（未登录保留空占位维持三栏居中） */}
          <div className="flex items-center justify-end gap-2 min-w-0">
            {adminUser ? (
              <>
                {!isAdminRoute && canEdit ? (
                  <button
                    type="button"
                    onClick={toggleEditMode}
                    aria-pressed={editMode}
                    aria-label={editMode ? "关闭前台编辑模式" : "开启前台编辑模式"}
                    title={editMode ? "关闭前台编辑模式" : "开启前台编辑模式"}
                    className={cn(
                      "hidden sm:inline-flex size-8 items-center justify-center rounded-full transition-colors duration-150 cursor-pointer shrink-0 ui-press ui-focus-ring",
                      editMode
                        ? "bg-accent-soft text-accent-soft-text"
                        : "text-ink-secondary hover:bg-surface-muted hover:text-ink",
                    )}
                  >
                    <Pencil
                      className="size-4"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                ) : null}

                <Link
                  to={isAdminRoute ? "/" : "/admin"}
                  aria-label={isAdminRoute ? "返回前台" : "进入后台"}
                  title={isAdminRoute ? "返回前台" : "进入后台"}
                  className="hidden sm:inline-flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors duration-150 shrink-0 ui-press ui-focus-ring"
                >
                  {isAdminRoute ? (
                    <ArrowLeft
                      className="size-4"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : (
                    <Shield
                      className="size-4"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  )}
                </Link>

                <AdminAvatarMenu
                  adminUser={adminUser}
                  isAdminRoute={isAdminRoute}
                  canEdit={canEdit}
                  editMode={editMode}
                  loggingOut={loggingOut}
                  pathname={pathname}
                  onToggleEditMode={toggleEditMode}
                  onLogout={() => {
                    void handleAdminLogoutClick();
                  }}
                />
              </>
            ) : null}
          </div>
        </div>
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
