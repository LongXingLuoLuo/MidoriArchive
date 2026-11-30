import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet } from "react-router";
import { siteConfig } from "@/config/site.config";
import type { AdminUser } from "@/shared/types";
import { AdminApiError, getAdminMe } from "@/web/api/admin";
import { extractErrorMessage } from "@/web/pages/admin/adminUtils";

type AuthState =
  | { status: "loading" }
  | { status: "authenticated"; user: AdminUser }
  | { status: "unauthorized"; message: string }
  | { status: "error"; message: string };

const PRIMARY_NAV = [
  { to: "/admin", label: "审核收件箱", end: true },
  { to: "/admin/works", label: "作品微调", end: false },
] as const;

const AUX_NAV = [
  { to: "/admin/tracked-ups", label: "跟踪 UP" },
  { to: "/admin/contributors", label: "贡献者" },
  { to: "/admin/blocklist", label: "黑名单" },
  { to: "/admin/settings", label: "设置" },
] as const;

function navItemClass(isActive: boolean): string {
  return [
    "px-3 py-1.5 text-sm rounded-control border whitespace-nowrap transition-colors duration-150 ui-focus-ring",
    isActive
      ? "bg-accent-soft border-line-accent text-accent font-medium"
      : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-muted",
  ].join(" ");
}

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
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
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
      <section
        aria-busy="true"
        className="ui-card p-8 sm:p-10 max-w-2xl mx-auto space-y-4"
      >
        <div className="flex items-center gap-2">
          <span className="ui-badge ui-badge-accent">Admin Studio</span>
          <span className="ui-badge">正在验证管理员身份...</span>
        </div>
        <h1 className="text-xl font-semibold ui-display-heading">
          正在连接边缘鉴权服务
        </h1>
        <p className="text-sm text-ink-secondary">
          正在通过 <code className="font-mono text-ink">GET /api/admin/me</code>{" "}
          校验当前访问会话，请稍候。
        </p>
      </section>
    );
  }

  if (auth.status === "unauthorized") {
    return (
      <section
        role="alert"
        className="ui-card p-6 sm:p-8 max-w-2xl mx-auto space-y-5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="ui-badge ui-badge-danger font-mono">
            401 · 访问受限
          </span>
          <span className="ui-badge">Cloudflare Access 保护</span>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight ui-display-heading">
            未通过 Cloudflare Access 认证
          </h1>
          <p className="text-sm text-ink-secondary leading-relaxed">
            管理后台（<code className="font-mono text-ink">/admin/*</code> 与{" "}
            <code className="font-mono text-ink">/api/admin/*</code>
            ）仅向站点维护者开放，当前请求未检测到有效的管理员身份凭证。
          </p>
        </div>

        <div className="ui-panel p-4 space-y-3 text-xs sm:text-sm text-ink-secondary">
          <p className="font-medium text-ink">排查与登录指引：</p>
          <ul className="space-y-2 list-disc pl-5 leading-relaxed">
            <li>
              <span className="text-ink font-medium">线上 / 预览环境：</span>
              请确认已通过 Cloudflare Access 网关完成管理员邮箱验证，然后重新检测。
            </li>
            <li>
              <span className="text-ink font-medium">本地开发联调：</span>
              检查项目根目录{" "}
              <code className="font-mono text-ink">.dev.vars</code> 中是否已配置{" "}
              <code className="font-mono text-ink">DEV_BYPASS_ACCESS=true</code>
              ，保存后重启本地开发服务。
            </li>
          </ul>
          {auth.message && (
            <p className="pt-1 border-t border-line text-xs text-ink-muted font-mono">
              服务端返回：{auth.message}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => void checkIdentity()}
            className="ui-btn-primary"
          >
            重新检测身份
          </button>
          <Link to="/" className="ui-btn-secondary">
            返回作品库
          </Link>
        </div>
      </section>
    );
  }

  if (auth.status === "error") {
    return (
      <section
        role="alert"
        className="ui-card p-6 sm:p-8 max-w-2xl mx-auto space-y-4"
      >
        <div className="flex items-center gap-2">
          <span className="ui-badge ui-badge-danger">连接异常</span>
          <span className="ui-badge">Admin Studio</span>
        </div>
        <h1 className="text-xl font-semibold ui-display-heading">
          无法加载管理后台身份信息
        </h1>
        <div className="ui-alert-danger">{auth.message}</div>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => void checkIdentity()}
            className="ui-btn-primary"
          >
            重新尝试
          </button>
          <Link to="/" className="ui-btn-secondary">
            返回作品库
          </Link>
        </div>
      </section>
    );
  }

  const { user } = auth;

  return (
    <div className="space-y-6">
      {/* 顶部后台工作台导航栏 */}
      <header className="ui-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-semibold tracking-tight ui-display-heading">
                Admin Studio · 审核收件箱
              </h1>
              <span className="ui-badge font-mono">{siteConfig.phase}</span>
            </div>
            <p className="text-xs text-ink-muted">
              一屏直改草稿场次、快速微调作品进度、维护跟踪 UP、贡献者、Opt-out 黑名单与动态配置。
            </p>
          </div>

          {/* 管理员身份徽章 */}
          <div className="ui-panel px-3 py-2 flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <span
              className={
                user.authMode === "cloudflare-access"
                  ? "ui-badge ui-badge-ok"
                  : "ui-badge ui-badge-warn"
              }
            >
              {user.authMode === "cloudflare-access"
                ? "Cloudflare Access"
                : "本地开发放行"}
            </span>
            <span
              className="text-xs font-mono text-ink truncate max-w-[220px]"
              title={user.email}
            >
              {user.email}
            </span>
          </div>
        </div>

        {/* 简洁 6 项后台导航：审核收件箱 / 作品微调 | 跟踪 UP / 贡献者 / 黑名单 / 设置 */}
        <nav
          aria-label="管理后台模块导航"
          className="flex flex-wrap items-center gap-1.5 border-t border-line pt-3"
        >
          {PRIMARY_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => navItemClass(isActive)}
            >
              {item.label}
            </NavLink>
          ))}

          <span
            aria-hidden="true"
            className="mx-1.5 h-5 w-px bg-line shrink-0"
          />

          {AUX_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => navItemClass(isActive)}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>

      <Outlet context={user} />
    </div>
  );
}
