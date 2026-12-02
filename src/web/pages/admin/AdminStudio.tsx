import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Outlet } from "react-router";
import {
  AlertCircle,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import type { AdminUser } from "@/shared/types";
import { AdminApiError, getAdminMe } from "@/web/api/admin";
import { Badge, Button, Skeleton } from "@/web/components/ui";
import { useSetAdminHeaderUser } from "@/web/contexts/AdminHeaderContext";
import { extractErrorMessage, isAbortError } from "@/web/pages/admin/adminUtils";

type AuthState =
  | { status: "loading" }
  | { status: "authenticated"; user: AdminUser }
  | { status: "unauthorized"; message: string }
  | { status: "error"; message: string };

export function AdminStudio() {
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });
  const abortRef = useRef<AbortController | null>(null);
  const setAdminHeaderUser = useSetAdminHeaderUser();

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

  useEffect(() => {
    if (auth.status === "authenticated") {
      setAdminHeaderUser(auth.user);
    } else {
      setAdminHeaderUser(null);
    }
    return () => {
      setAdminHeaderUser(null);
    };
  }, [auth, setAdminHeaderUser]);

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
    return (
      <div className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-10 flex items-center justify-center">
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
      <div className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-10 flex items-center justify-center">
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
    <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-7 min-w-0">
      <Outlet context={user} />
    </div>
  );
}
