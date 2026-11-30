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
      <div aria-busy="true" className="space-y-5">
        <div className="rounded-card border border-line bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-6 w-36" />
            <Skeleton className="h-6 w-48" />
          </div>
          <div className="flex gap-2 border-t border-line pt-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-8 w-20" />
            ))}
          </div>
        </div>
        <div className="rounded-card border border-line bg-surface p-5 space-y-3">
          <Skeleton className="h-9 w-full max-w-md" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    );
  }

  if (auth.status === "unauthorized") {
    return (
      <section className="mx-auto max-w-xl rounded-card border border-line bg-surface p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-2">
          <ShieldAlert
            className="size-5 text-status-danger shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <Badge variant="destructive" className="font-mono">
            401 · 访问受限
          </Badge>
        </div>

        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold tracking-tight text-ink">
            未检测到有效的管理员身份凭证
          </h1>
          <p className="text-sm text-ink-secondary leading-relaxed">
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

        <div className="flex flex-wrap items-center gap-2.5">
          <Button onClick={() => void checkIdentity()}>
            <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
            重新检测身份
          </Button>
          <Button variant="outline" asChild>
            <Link to="/">返回作品库</Link>
          </Button>
        </div>
      </section>
    );
  }

  if (auth.status === "error") {
    return (
      <section className="mx-auto max-w-lg rounded-card border border-line bg-surface p-6 sm:p-8 text-center space-y-4">
        <div className="mx-auto flex size-10 items-center justify-center rounded-pill bg-status-danger-soft text-status-danger">
          <AlertCircle className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h1 className="text-base font-semibold text-ink">
            无法加载管理员身份信息
          </h1>
          <p className="text-sm text-ink-secondary">{auth.message}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <Button onClick={() => void checkIdentity()}>
            <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
            重试
          </Button>
          <Button variant="outline" asChild>
            <Link to="/">返回作品库</Link>
          </Button>
        </div>
      </section>
    );
  }

  const { user } = auth;

  return (
    <div className="space-y-5 min-w-0">
      <header className="rounded-card border border-line bg-surface px-4 py-3.5 sm:px-5 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-base font-semibold tracking-tight text-ink truncate">
              后台管理
            </h1>
            <span className="text-xs text-ink-muted hidden sm:inline">
              · 审核收件箱与档案维护
            </span>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <Badge
              variant={
                user.authMode === "cloudflare-access" ? "success" : "warn"
              }
            >
              {user.authMode === "cloudflare-access" ? "Access" : "本地放行"}
            </Badge>
            <span
              className="text-xs font-mono text-ink-secondary truncate max-w-[200px] sm:max-w-[260px]"
              title={user.email}
            >
              {user.email}
            </span>
          </div>
        </div>

        <nav
          aria-label="管理后台模块导航"
          className="flex items-center gap-1 overflow-x-auto border-t border-line pt-2.5 -mx-1 px-1"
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
                    "inline-flex items-center gap-1.5 rounded-control border px-2.5 py-1.5 text-sm whitespace-nowrap shrink-0",
                    "transition-[background-color,border-color,color] duration-150 ease-out",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    isActive
                      ? "border-line-accent bg-accent-soft text-accent font-medium"
                      : "border-transparent text-ink-secondary hover:bg-surface-muted hover:text-ink",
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
        </nav>
      </header>

      <Outlet context={user} />
    </div>
  );
}
