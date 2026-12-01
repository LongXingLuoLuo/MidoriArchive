import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet } from "react-router";
import {
  AlertCircle,
  Film,
  HeartHandshake,
  Inbox,
  Radio,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldBan,
  type LucideIcon,
} from "lucide-react";
import type { AdminUser } from "@/shared/types";
import { AdminApiError, getAdminMe } from "@/web/api/admin";
import { Badge, Button, Skeleton } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { extractErrorMessage, isAbortError } from "@/web/pages/admin/adminUtils";

type AuthState =
  | { status: "loading" }
  | { status: "authenticated"; user: AdminUser }
  | { status: "unauthorized"; message: string }
  | { status: "error"; message: string };

interface AdminNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

const ADMIN_NAV: readonly AdminNavItem[] = [
  { to: "/admin", label: "审核收件箱", icon: Inbox, end: true },
  { to: "/admin/works", label: "作品微调", icon: Film },
  { to: "/admin/tracked-ups", label: "跟踪 UP", icon: Radio },
  { to: "/admin/contributors", label: "贡献者", icon: HeartHandshake },
  { to: "/admin/blocklist", label: "黑名单", icon: ShieldBan },
  { to: "/admin/settings", label: "设置", icon: Settings },
];

export function AdminStudio() {
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });
  const abortRef = useRef<AbortController | null>(null);

  const checkIdentity = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAuth({ status: "loading" });

    try {
      const user = await getAdminMe(controller.signal);
      setAuth({ status: "authenticated", user });
    } catch (err: unknown) {
      if (isAbortError(err)) return;
      if (err instanceof AdminApiError && err.status === 401) {
        setAuth({
          status: "unauthorized",
          message: err.message || "未通过 Cloudflare Access 认证",
        });
        return;
      }
      setAuth({ status: "error", message: extractErrorMessage(err) });
    }
  }, []);

  useEffect(() => {
    void checkIdentity();
    return () => {
      abortRef.current?.abort();
    };
  }, [checkIdentity]);

  if (auth.status === "loading") {
    return (
      <div
        aria-busy="true"
        className="flex-1 flex flex-col md:flex-row min-w-0 bg-canvas"
      >
        <aside className="hidden md:flex md:w-52 shrink-0 flex-col border-r border-line bg-surface-muted/45 p-3 space-y-2">
          <Skeleton className="h-5 w-28 mb-2" />
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-8 w-full rounded-md" />
          ))}
        </aside>
        <div className="flex-1 min-w-0 px-4 py-6 sm:px-8 sm:py-7">
          <div className="mx-auto max-w-6xl space-y-4">
            <Skeleton className="h-7 w-40" />
            <Skeleton className="h-8 w-full max-w-md" />
            <div className="border-t border-line pt-4 space-y-3">
              {Array.from({ length: 5 }).map((_, idx) => (
                <Skeleton key={idx} className="h-12 w-full" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (auth.status === "unauthorized") {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <section className="w-full max-w-lg rounded-lg border border-line bg-surface p-6 sm:p-8 space-y-5 shadow-card">
          <div className="flex items-center gap-2">
            <ShieldAlert
              className="size-4 text-status-danger shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <Badge variant="destructive" className="font-mono">
              401 · 访问受限
            </Badge>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-base font-semibold tracking-tight text-ink">
              未检测到有效的管理员身份凭证
            </h1>
            <p className="text-[13px] text-ink-secondary leading-relaxed">
              后台工作台仅向站点维护者开放。请确认已通过 Cloudflare Access 登录，或在本地开发环境配置{" "}
              <code className="font-mono text-xs text-ink">
                DEV_BYPASS_ACCESS=true
              </code>
              。
            </p>
            {auth.message ? (
              <p className="text-xs font-mono text-ink-muted pt-1">
                {auth.message}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void checkIdentity()}>
              <RefreshCw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              重新检测身份
            </Button>
            <Button variant="outline" asChild>
              <Link to="/">返回作品库</Link>
            </Button>
          </div>
        </section>
      </div>
    );
  }

  if (auth.status === "error") {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <section className="w-full max-w-md rounded-lg border border-line bg-surface p-6 sm:p-8 text-center space-y-4 shadow-card">
          <div className="mx-auto flex size-9 items-center justify-center rounded-full bg-status-danger-soft text-status-danger">
            <AlertCircle
              className="size-4"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </div>
          <div className="space-y-1">
            <h1 className="text-sm font-semibold text-ink">
              无法加载管理员身份信息
            </h1>
            <p className="text-[13px] text-ink-secondary">{auth.message}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button onClick={() => void checkIdentity()}>
              <RefreshCw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              重试
            </Button>
            <Button variant="outline" asChild>
              <Link to="/">返回作品库</Link>
            </Button>
          </div>
        </section>
      </div>
    );
  }

  const { user } = auth;

  return (
    <div className="flex-1 flex flex-col md:flex-row min-w-0 bg-canvas">
      {/* 移动端：顶部单行可横滚紧凑导航，零横向溢出 */}
      <nav
        aria-label="管理后台模块导航（移动端）"
        className="md:hidden border-b border-line bg-surface-muted/45 px-3 py-2 overflow-x-auto"
      >
        <div className="flex items-center gap-1 w-max">
          {ADMIN_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs whitespace-nowrap shrink-0",
                    "transition-colors duration-150 ease-out",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    isActive
                      ? "bg-accent-soft text-accent-soft-text font-semibold"
                      : "text-ink-secondary hover:bg-surface-muted hover:text-ink font-medium",
                  )
                }
              >
                <Icon
                  className="size-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      {/* 桌面端：Notion 极简左侧固定窄栏 */}
      <aside
        aria-label="管理后台侧边栏"
        className="hidden md:flex md:w-52 shrink-0 flex-col border-r border-line bg-surface-muted/45"
      >
        <div className="sticky top-12 flex flex-col h-[calc(100vh-3rem)]">
          <div className="px-4 pt-4 pb-2.5 flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-status-ok shrink-0"
            />
            <span className="text-xs font-semibold tracking-tight text-ink-secondary truncate">
              MidoriArchive 管理
            </span>
          </div>

          <nav
            aria-label="管理后台模块导航"
            className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5"
          >
            {ADMIN_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors duration-150 ease-out",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      isActive
                        ? "bg-accent-soft text-accent-soft-text font-semibold"
                        : "text-ink-secondary hover:bg-surface-muted/80 hover:text-ink font-normal",
                    )
                  }
                >
                  <Icon
                    className="size-4 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          <div className="mt-auto border-t border-line px-3.5 py-3 space-y-1">
            <div className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full shrink-0",
                  user.authMode === "cloudflare-access"
                    ? "bg-status-ok"
                    : "bg-status-warn",
                )}
              />
              <span className="text-[11px] font-medium text-ink-muted">
                {user.authMode === "cloudflare-access"
                  ? "Cloudflare Access"
                  : "本地放行"}
              </span>
            </div>
            <p
              className="text-[11px] font-mono text-ink-muted truncate"
              title={user.email}
            >
              {user.email}
            </p>
          </div>
        </div>
      </aside>

      {/* 右侧无外框纯净主画布 */}
      <div className="min-w-0 flex-1 bg-canvas px-4 py-5 sm:px-8 sm:py-7">
        <div className="mx-auto w-full max-w-6xl min-w-0">
          <Outlet context={user} />
        </div>
      </div>
    </div>
  );
}
