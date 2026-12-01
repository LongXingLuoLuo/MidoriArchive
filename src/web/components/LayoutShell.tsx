import {
  BookMarked,
  BookOpen,
  Moon,
  Shield,
  Sun,
} from "lucide-react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { siteConfig } from "@/config/site.config";
import type { ThemeId } from "@/shared/types";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Toaster,
} from "@/web/components/ui";
import { useTheme } from "@/web/hooks/useTheme";
import { cn } from "@/web/lib/utils";

const PUBLIC_NAV_ITEMS = [
  { to: "/", label: "作品库", matchWorks: true },
  { to: "/streams", label: "直播记录", matchWorks: false },
  { to: "/about", label: "关于", matchWorks: false },
] as const;

function ThemeIcon({ theme }: { theme: ThemeId }) {
  if (theme === "midnight-tea") {
    return <Moon className="size-4" strokeWidth={1.75} aria-hidden="true" />;
  }
  if (theme === "warm-paper") {
    return <BookOpen className="size-4" strokeWidth={1.75} aria-hidden="true" />;
  }
  return <Sun className="size-4" strokeWidth={1.75} aria-hidden="true" />;
}

export function LayoutShell() {
  const { theme, setTheme, themes } = useTheme();
  const { pathname } = useLocation();
  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink overflow-x-clip">
      <header className="sticky top-0 z-30 h-12 border-b border-line bg-surface/92 backdrop-blur-md transition-colors duration-150">
        <div
          className={cn(
            "h-full flex items-center justify-between gap-2 sm:gap-4",
            isAdminRoute
              ? "w-full px-3 sm:px-5"
              : "max-w-6xl mx-auto px-3 sm:px-6",
          )}
        >
          <Link
            to="/"
            className="group inline-flex items-center gap-1.5 sm:gap-2 min-w-0 shrink rounded-md py-1 ui-focus-ring"
          >
            <BookMarked
              className="size-4 shrink-0 text-ink"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="truncate text-[13px] sm:text-sm font-semibold tracking-tight ui-display-heading">
              {siteConfig.name}
            </span>
            <span
              aria-hidden="true"
              className="hidden sm:inline-block size-1.5 rounded-full bg-status-ok shrink-0"
            />
          </Link>

          <nav
            aria-label="主导航"
            className="flex items-center gap-0.5 sm:gap-1 min-w-0 shrink-0"
          >
            {PUBLIC_NAV_ITEMS.map((item) => {
              const isActive = item.matchWorks
                ? pathname === "/" || pathname.startsWith("/works/")
                : pathname === item.to || pathname.startsWith(`${item.to}/`);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  className={cn(
                    "px-2 sm:px-2.5 py-1 text-xs sm:text-[13px] rounded-md whitespace-nowrap transition-colors duration-150 ui-focus-ring",
                    isActive
                      ? "bg-accent-soft text-accent-soft-text font-medium"
                      : "text-ink-secondary hover:text-ink hover:bg-surface-muted/70",
                  )}
                >
                  {item.label}
                </NavLink>
              );
            })}
          </nav>

          <div className="flex items-center gap-1 shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 text-ink-secondary hover:text-ink"
                  aria-label="切换页面主题"
                  title="切换主题"
                >
                  <ThemeIcon theme={theme} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuLabel>界面主题</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup
                  value={theme}
                  onValueChange={(value) => setTheme(value as ThemeId)}
                >
                  {themes.map((item) => (
                    <DropdownMenuRadioItem key={item.id} value={item.id}>
                      <span className="flex flex-col">
                        <span className="text-[13px] leading-tight">
                          {item.label}
                        </span>
                        <span className="text-[11px] text-ink-muted leading-tight mt-0.5">
                          {item.description}
                        </span>
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <NavLink
              to="/admin"
              title="管理后台"
              aria-label="进入管理后台"
              className={({ isActive }) =>
                cn(
                  "inline-flex items-center justify-center gap-1.5 h-7 min-w-7 px-2 sm:px-2.5 text-xs rounded-md border whitespace-nowrap transition-colors duration-150 ui-focus-ring",
                  isActive
                    ? "bg-accent-soft border-line text-accent-soft-text font-medium"
                    : "border-transparent text-ink-muted hover:text-ink hover:bg-surface-muted/70",
                )
              }
            >
              <Shield
                className="size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">管理</span>
            </NavLink>
          </div>
        </div>
      </header>

      {isAdminRoute ? (
        <main className="flex-1 w-full min-w-0 flex flex-col">
          <Outlet />
        </main>
      ) : (
        <>
          <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-7 min-w-0">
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
