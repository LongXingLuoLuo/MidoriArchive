import { Link, NavLink, Outlet } from "react-router";
import { siteConfig } from "@/config/site.config";
import { useTheme } from "@/web/hooks/useTheme";

const NAV_ITEMS = [
  { to: "/", label: "档案首页", end: true },
  { to: "/works", label: "作品档案", end: false },
  { to: "/about", label: "关于", end: false },
  { to: "/admin", label: "管理后台", end: false },
] as const;

export function LayoutShell() {
  const { theme, setTheme, themes } = useTheme();

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-line bg-surface/90 backdrop-blur-md transition-colors duration-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* 左侧：站点标识 */}
          <Link
            to="/"
            className="group inline-flex items-center gap-3 min-w-0 rounded-control ui-focus-ring"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-line-accent bg-accent-soft text-accent transition-colors duration-200 group-hover:bg-accent group-hover:text-accent-ink"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-5 w-5"
              >
                <path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
                <path d="M9 4v16" />
                <path d="M13 9h4" />
                <path d="M13 13h3" />
              </svg>
            </span>
            <span className="min-w-0">
              <span className="block truncate text-base font-semibold tracking-tight ui-display-heading">
                {siteConfig.name}
              </span>
              <span className="block truncate text-xs text-ink-muted">
                {siteConfig.subtitle}
              </span>
            </span>
          </Link>

          {/* 中间：主导航 */}
          <nav
            aria-label="主导航"
            className="flex items-center gap-1 overflow-x-auto"
          >
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  [
                    "px-3 py-1.5 text-sm rounded-control border whitespace-nowrap transition-colors duration-150 ui-focus-ring",
                    isActive
                      ? "bg-accent-soft border-line-accent text-accent font-medium"
                      : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-muted",
                  ].join(" ")
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          {/* 右侧：主题皮肤切换器 */}
          <div
            role="group"
            aria-label="切换页面主题皮肤"
            className="inline-flex items-center gap-1 self-start md:self-auto rounded-control border border-line bg-surface-muted p-1"
          >
            {themes.map((item) => {
              const isSelected = theme === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTheme(item.id)}
                  aria-pressed={isSelected}
                  title={item.description}
                  className={[
                    "px-2.5 py-1 text-xs rounded-control cursor-pointer whitespace-nowrap transition-all duration-150 ui-focus-ring",
                    isSelected
                      ? "bg-accent text-accent-ink font-medium shadow-card"
                      : "text-ink-secondary hover:text-ink hover:bg-surface",
                  ].join(" ")}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        <Outlet />
      </main>

      <footer className="mt-auto border-t border-line bg-surface/70">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-xs text-ink-muted">
          <p className="leading-relaxed max-w-2xl">{siteConfig.disclaimer}</p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="ui-badge font-mono">{siteConfig.timezone}</span>
            <span className="ui-badge">{siteConfig.license} 开源</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
