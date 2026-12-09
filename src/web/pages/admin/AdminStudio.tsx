import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { Link, Outlet, useLocation } from "react-router";
import { AlertCircle, AlertTriangle, Lock, RefreshCw } from "lucide-react";
import type { AdminUser } from "@/shared/types";
import { AdminApiError, getAdminMe } from "@/web/api/admin";
import { Badge, Button, Skeleton, toast } from "@/web/components/ui";
import {
  useSetAdminHeaderLogout,
  useAdminSession,
} from "@/web/contexts/AdminHeaderContext";
import { AdminLoginView } from "@/web/pages/admin/AdminLoginView";
import { extractErrorMessage, isAbortError } from "@/web/pages/admin/adminUtils";

type AuthState =
  | { status: "loading" }
  | { status: "authenticated"; user: AdminUser }
  | { status: "unauthorized"; message: string }
  | { status: "error"; message: string };

const OWNER_ONLY_PREFIXES = [
  "/admin/users",
  "/admin/about-editor",
  "/admin/audit-logs",
  "/admin/automation",
  "/admin/settings",
] as const;

function isOwnerOnlyPath(pathname: string): boolean {
  return OWNER_ONLY_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

interface AdminRouteErrorBoundaryProps {
  resetKey: string;
  children: ReactNode;
}

interface AdminRouteErrorBoundaryState {
  error: Error | null;
}

class AdminRouteErrorBoundary extends Component<
  AdminRouteErrorBoundaryProps,
  AdminRouteErrorBoundaryState
> {
  state: AdminRouteErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AdminRouteErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[AdminRouteErrorBoundary]", error, info.componentStack);
  }

  componentDidUpdate(prevProps: AdminRouteErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private handleReset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    const message = extractErrorMessage(error);

    return (
      <div className="py-10 flex items-center justify-center">
        <section
          role="alert"
          className="w-full max-w-md rounded-card border border-line bg-surface p-6 sm:p-8 text-center space-y-4 shadow-card"
        >
          <div className="mx-auto flex size-9 items-center justify-center rounded-full bg-status-danger-soft text-status-danger">
            <AlertTriangle
              className="size-4"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-sm font-semibold text-ink">
              页面渲染出现异常
            </h1>
            <p className="text-[13px] leading-relaxed text-ink-secondary">
              {message || "当前管理页面遇到未预期的错误，你可以重试加载或刷新页面。"}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button size="sm" onClick={this.handleReset}>
              <RefreshCw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              重试加载
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => window.location.reload()}
            >
              刷新页面
            </Button>
            <Button size="sm" variant="ghost" asChild>
              <Link to="/">返回前台</Link>
            </Button>
          </div>
        </section>
      </div>
    );
  }
}

export function AdminStudio() {
  const { pathname } = useLocation();
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });
  const abortRef = useRef<AbortController | null>(null);
  const { setUser } = useAdminSession();
  const setAdminHeaderLogout = useSetAdminHeaderLogout();

  const checkIdentity = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAuth({ status: "loading" });

    try {
      const user = await getAdminMe(controller.signal);
      setUser(user);
      setAuth({ status: "authenticated", user });
    } catch (err: unknown) {
      if (isAbortError(err)) return;
      if (err instanceof AdminApiError && err.status === 401) {
        setUser(null);
        setAuth({
          status: "unauthorized",
          message: err.message || "登录状态已失效，请重新登录管理后台",
        });
        return;
      }
      setAuth({ status: "error", message: extractErrorMessage(err) });
    }
  }, [setUser]);

  const handleAuthenticated = useCallback((user: AdminUser) => {
    abortRef.current?.abort();
    setUser(user);
    setAuth({ status: "authenticated", user });
    toast.success(`欢迎回来，${user.name}`);
  }, [setUser]);

  useEffect(() => {
    void checkIdentity();
    return () => {
      abortRef.current?.abort();
    };
  }, [checkIdentity]);

  useEffect(() => {
    setAdminHeaderLogout(checkIdentity);
    return () => setAdminHeaderLogout(null);
  }, [checkIdentity, setAdminHeaderLogout]);

  if (auth.status === "loading") {
    return (
      <div
        aria-busy="true"
        className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-7 min-w-0 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-8 w-28" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-8 w-44 rounded-lg" />
          <Skeleton className="h-8 w-60 rounded-md" />
        </div>
        <div className="border-t border-line pt-4 space-y-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <Skeleton key={idx} className="h-12 w-full rounded-md" />
          ))}
        </div>
      </div>
    );
  }

  if (auth.status === "unauthorized") {
    return <AdminLoginView onAuthenticated={handleAuthenticated} />;
  }

  if (auth.status === "error") {
    return (
      <div className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-10 flex items-center justify-center">
        <section className="w-full max-w-md rounded-card border border-line bg-surface p-6 sm:p-8 text-center space-y-4 shadow-card">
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

  if (user.role !== "owner" && isOwnerOnlyPath(pathname)) {
    return (
      <div className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-10 flex items-center justify-center">
        <section className="w-full max-w-md rounded-card border border-line bg-surface p-6 sm:p-8 text-center space-y-4 shadow-card">
          <div className="mx-auto flex size-9 items-center justify-center rounded-full border border-line bg-surface-muted text-ink-secondary">
            <Lock className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-center">
              <Badge variant="outline" className="font-mono">
                403 · 仅主管理员可访问
              </Badge>
            </div>
            <h1 className="text-sm font-semibold text-ink">
              当前账号为协管权限，无法访问此页面
            </h1>
            <p className="text-[13px] leading-relaxed text-ink-secondary">
              自动采集、关于页、管理员、操作日志与系统设置仅对主管理员开放。你可以继续使用收件箱、作品、粉丝反馈、跟踪 UP、贡献者与黑名单管理功能。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button size="sm" asChild>
              <Link to="/admin">返回审核收件箱</Link>
            </Button>
            <Button size="sm" variant="outline" asChild>
              <Link to="/">返回前台</Link>
            </Button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className={`w-full ${pathname === "/admin/about-editor" ? "max-w-[1600px]" : "max-w-6xl"} mx-auto px-3 sm:px-6 py-5 sm:py-7 min-w-0`}>
      <AdminRouteErrorBoundary resetKey={pathname}>
        <Outlet context={user} />
      </AdminRouteErrorBoundary>
    </div>
  );
}
