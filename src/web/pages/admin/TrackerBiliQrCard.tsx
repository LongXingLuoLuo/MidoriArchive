import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  QrCode,
  RefreshCw,
  Smartphone,
  UserCheck,
  X,
} from "lucide-react";
import { encode as encodeQr } from "uqr";
import { getCookieStateMeta } from "@/shared/ingest";
import {
  AdminApiError,
  cancelTrackerBiliQr,
  generateTrackerBiliQr,
  getTrackerBiliAuth,
  pollTrackerBiliQr,
  type TrackerBiliAuthStatusDto,
  type TrackerBiliCookieState,
  type TrackerBiliQrPollResultDto,
  type TrackerBiliQrSessionDto,
} from "@/web/api/admin";
import { AdminStateView } from "@/web/components/admin";
import { Badge, Button, Skeleton, toast, type BadgeProps } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  extractErrorMessage,
  formatBeijingDateTime,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

export interface TrackerBiliQrCardProps {
  canAccessAdmin: boolean;
  onAuthConfirmed?: () => void;
}

type QrPhase =
  | { status: "idle" }
  | { status: "generating" }
  | { status: "waiting"; session: TrackerBiliQrSessionDto; message?: string }
  | { status: "scanned"; session: TrackerBiliQrSessionDto; message?: string }
  | { status: "expired"; session: TrackerBiliQrSessionDto; message?: string }
  | { status: "error"; message: string; session?: TrackerBiliQrSessionDto };

const POLL_INTERVAL_MS = 2000;

function resolveCookieBadge(state: TrackerBiliCookieState): {
  label: string;
  variant: NonNullable<BadgeProps["variant"]>;
} {
  const meta = getCookieStateMeta(state);
  if (meta.tone === "ok") return { label: meta.label, variant: "success" };
  if (meta.tone === "warn") return { label: meta.label, variant: "warn" };
  if (meta.tone === "danger") return { label: meta.label, variant: "destructive" };
  if (state === "none") return { label: "未登录", variant: "warn" };
  if (state === "error") return { label: "校验异常", variant: "destructive" };
  return { label: meta.label, variant: "default" };
}

function formatQrError(err: unknown): string {
  if (err instanceof AdminApiError) {
    if (err.code === "SESSION_NOT_FOUND") {
      return "扫码会话已失效或已被取消，请重新生成二维码。";
    }
    if (err.code === "AUTH_VERIFY_FAILED") {
      return "新凭据验证未通过，国内节点原有凭据已保留，请重新扫码尝试。";
    }
    return err.message;
  }
  return extractErrorMessage(err);
}

function computeDeadlineMs(expiresInSec: number): number {
  const safeSec = Number.isFinite(expiresInSec) ? Math.max(0, expiresInSec) : 0;
  return Date.now() + safeSec * 1000;
}

function computeRemainingSecFromDeadline(deadlineMs: number | null): number {
  if (deadlineMs === null || !Number.isFinite(deadlineMs)) return 0;
  return Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
}

function TrackerQrCodeSvg({ url }: { url: string }) {
  const { size, pathData } = useMemo(() => {
    const encoded = encodeQr(url, { ecc: "M", border: 3 });
    const parts: string[] = [];
    for (let row = 0; row < encoded.size; row += 1) {
      const rowCells = encoded.data[row];
      for (let col = 0; col < encoded.size; col += 1) {
        if (rowCells[col]) {
          parts.push(`M${col},${row}h1v1h-1z`);
        }
      }
    }
    return { size: encoded.size, pathData: parts.join("") };
  }, [url]);

  return (
    <svg
      role="img"
      aria-label="国内节点 B 站登录二维码"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="block size-40 sm:size-44"
    >
      <rect width={size} height={size} className="fill-surface" />
      <path d={pathData} className="fill-ink" />
    </svg>
  );
}

export function TrackerBiliQrCard({
  canAccessAdmin,
  onAuthConfirmed,
}: TrackerBiliQrCardProps) {
  // 1. 已保存的国内节点 Cookie 状态
  const [auth, setAuth] = useState<TrackerBiliAuthStatusDto | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // 2. 远程扫码登录会话状态机
  const [qrPhase, setQrPhase] = useState<QrPhase>({ status: "idle" });
  const [remainingSec, setRemainingSec] = useState(0);

  const onAuthConfirmedRef = useRef(onAuthConfirmed);
  onAuthConfirmedRef.current = onAuthConfirmed;

  const mountedRef = useRef(true);
  const authAbortRef = useRef<AbortController | null>(null);
  const authSeqRef = useRef(0);
  const genSeqRef = useRef(0);
  const pollTimerRef = useRef<number | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const pollInFlightRef = useRef(false);
  const deadlineReachedRef = useRef(false);
  const expiresAtMsRef = useRef<number | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);

  const abortAuthLoad = useCallback(() => {
    authSeqRef.current += 1;
    authAbortRef.current?.abort();
    authAbortRef.current = null;
  }, []);

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const stopPolling = useCallback(() => {
    clearPollTimer();
    pollAbortRef.current?.abort();
    pollAbortRef.current = null;
    pollInFlightRef.current = false;
    deadlineReachedRef.current = false;
  }, [clearPollTimer]);

  const cancelRemoteSessionSilently = useCallback((sessionId: string | null) => {
    if (!sessionId) return;
    if (activeSessionIdRef.current === sessionId) {
      activeSessionIdRef.current = null;
    }
    void cancelTrackerBiliQr(sessionId).catch(() => {
      // 取消待登录会话失败时静默忽略，不影响本地状态回收
    });
  }, []);

  const loadAuth = useCallback(
    async (options?: { notifyOnError?: boolean }) => {
      authAbortRef.current?.abort();
      const seq = ++authSeqRef.current;
      const controller = new AbortController();
      authAbortRef.current = controller;

      setLoadingAuth(true);
      setAuthError(null);
      try {
        const res = await getTrackerBiliAuth(controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          seq !== authSeqRef.current
        ) {
          return;
        }
        setAuth(res.auth);
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          isAbortError(err) ||
          seq !== authSeqRef.current
        ) {
          return;
        }
        const message = extractErrorMessage(err);
        if (options?.notifyOnError) {
          toast.error(message);
        } else {
          setAuthError(message);
        }
      } finally {
        if (authAbortRef.current === controller) {
          authAbortRef.current = null;
        }
        if (
          mountedRef.current &&
          !controller.signal.aborted &&
          seq === authSeqRef.current
        ) {
          setLoadingAuth(false);
        }
      }
    },
    [],
  );

  // 挂载或凭据就绪时自动加载已保存 Cookie 状态
  useEffect(() => {
    if (!canAccessAdmin) {
      abortAuthLoad();
      setAuth(null);
      setAuthError(null);
      setLoadingAuth(false);
      genSeqRef.current += 1;
      stopPolling();
      expiresAtMsRef.current = null;
      cancelRemoteSessionSilently(activeSessionIdRef.current);
      setQrPhase({ status: "idle" });
      return;
    }

    void loadAuth();
    return () => {
      abortAuthLoad();
    };
  }, [
    canAccessAdmin,
    loadAuth,
    abortAuthLoad,
    stopPolling,
    cancelRemoteSessionSilently,
  ]);

  // 组件卸载时彻底回收轮询与在途会话
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortAuthLoad();
      genSeqRef.current += 1;
      stopPolling();
      expiresAtMsRef.current = null;
      cancelRemoteSessionSilently(activeSessionIdRef.current);
    };
  }, [abortAuthLoad, stopPolling, cancelRemoteSessionSilently]);

  const activeSession =
    qrPhase.status === "waiting" || qrPhase.status === "scanned"
      ? qrPhase.session
      : null;
  const activeSessionId = activeSession?.sessionId ?? null;

  // 实时倒计时（基于本地截止时间戳每秒刷新；到期仅停止安排新轮询，不 abort 在途 poll）
  useEffect(() => {
    if (!activeSession || !activeSessionId) return;

    const currentSession = activeSession;

    const updateRemaining = () => {
      const next = computeRemainingSecFromDeadline(expiresAtMsRef.current);
      setRemainingSec(next);
      if (next <= 0) {
        clearPollTimer();
        deadlineReachedRef.current = true;
        if (!pollInFlightRef.current) {
          activeSessionIdRef.current = null;
          expiresAtMsRef.current = null;
          setQrPhase({
            status: "expired",
            session: currentSession,
            message: "二维码已过期",
          });
        }
      }
    };

    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [activeSessionId, clearPollTimer]);

  // 2000ms 递归 setTimeout 串行轮询
  useEffect(() => {
    if (!activeSession || !activeSessionId) return;

    let cancelled = false;
    const currentSession = activeSession;

    const scheduleNext = () => {
      if (cancelled || deadlineReachedRef.current) return;
      pollTimerRef.current = window.setTimeout(() => {
        pollTimerRef.current = null;
        void runPoll();
      }, POLL_INTERVAL_MS);
    };

    const runPoll = async () => {
      if (cancelled || deadlineReachedRef.current) return;
      const controller = new AbortController();
      pollAbortRef.current = controller;
      pollInFlightRef.current = true;

      try {
        const res = await pollTrackerBiliQr(
          currentSession.sessionId,
          controller.signal,
        );
        if (cancelled || controller.signal.aborted || !mountedRef.current) return;

        const result: TrackerBiliQrPollResultDto = res.result;

        if (result.status === "confirmed") {
          stopPolling();
          activeSessionIdRef.current = null;
          expiresAtMsRef.current = null;
          setQrPhase({ status: "idle" });
          const accountLabel = result.uname
            ? result.mid
              ? `${result.uname}（UID: ${result.mid}）`
              : result.uname
            : result.mid
              ? `UID: ${result.mid}`
              : "国内节点小号";
          toast.success(`B 站小号登录成功：${accountLabel}`);
          void loadAuth({ notifyOnError: true });
          onAuthConfirmedRef.current?.();
          return;
        }

        if (result.status === "expired") {
          stopPolling();
          activeSessionIdRef.current = null;
          expiresAtMsRef.current = null;
          setQrPhase({
            status: "expired",
            session: currentSession,
            message: result.message || "二维码已过期",
          });
          return;
        }

        // 若本地倒计时在本次在途轮询期间已归零且仍未确认，切到 expired
        if (deadlineReachedRef.current) {
          stopPolling();
          activeSessionIdRef.current = null;
          expiresAtMsRef.current = null;
          setRemainingSec(0);
          setQrPhase({
            status: "expired",
            session: currentSession,
            message: "二维码已过期",
          });
          return;
        }

        // 根据每次 waiting / scanned 响应的 expiresInSec 重新校准本地截止时间
        const nextDeadlineMs = computeDeadlineMs(result.expiresInSec);
        expiresAtMsRef.current = nextDeadlineMs;
        const nextRemaining = computeRemainingSecFromDeadline(nextDeadlineMs);
        setRemainingSec(nextRemaining);

        if (nextRemaining <= 0) {
          stopPolling();
          activeSessionIdRef.current = null;
          expiresAtMsRef.current = null;
          setQrPhase({
            status: "expired",
            session: currentSession,
            message: "二维码已过期",
          });
          return;
        }

        if (result.status === "scanned") {
          setQrPhase((prev) =>
            prev.status === "scanned" &&
            prev.session.sessionId === currentSession.sessionId
              ? prev
              : {
                  status: "scanned",
                  session: currentSession,
                  message: result.message,
                },
          );
          scheduleNext();
          return;
        }

        // waiting
        setQrPhase((prev) =>
          prev.status === "waiting" &&
          prev.session.sessionId === currentSession.sessionId
            ? prev
            : {
                status: "waiting",
                session: currentSession,
                message: result.message,
              },
        );
        scheduleNext();
      } catch (err) {
        if (
          cancelled ||
          controller.signal.aborted ||
          isAbortError(err) ||
          !mountedRef.current
        ) {
          return;
        }

        stopPolling();
        expiresAtMsRef.current = null;
        if (err instanceof AdminApiError && err.code === "SESSION_NOT_FOUND") {
          activeSessionIdRef.current = null;
        }
        setQrPhase({
          status: "error",
          message: formatQrError(err),
          session: currentSession,
        });
        // 遇到 502 / 超时 / 网络错误等不确定结果时，核对远端实际已保存凭据状态
        void loadAuth();
      } finally {
        if (pollAbortRef.current === controller) {
          pollAbortRef.current = null;
        }
        pollInFlightRef.current = false;
      }
    };

    scheduleNext();

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [activeSessionId, stopPolling, loadAuth]);

  const handleStartQr = useCallback(
    async (options?: { recheckAuth?: boolean }) => {
      if (!canAccessAdmin) return;
      const hadActiveSession = activeSessionIdRef.current !== null;
      stopPolling();
      expiresAtMsRef.current = null;
      cancelRemoteSessionSilently(activeSessionIdRef.current);

      if (options?.recheckAuth || hadActiveSession) {
        void loadAuth();
      }

      const seq = ++genSeqRef.current;
      setQrPhase({ status: "generating" });

      try {
        const res = await generateTrackerBiliQr();
        if (!mountedRef.current || seq !== genSeqRef.current) {
          void cancelTrackerBiliQr(res.session.sessionId).catch(() => {});
          return;
        }
        const deadlineMs = computeDeadlineMs(res.session.expiresInSec);
        activeSessionIdRef.current = res.session.sessionId;
        expiresAtMsRef.current = deadlineMs;
        deadlineReachedRef.current = false;
        setRemainingSec(computeRemainingSecFromDeadline(deadlineMs));
        setQrPhase({ status: "waiting", session: res.session });
      } catch (err) {
        if (!mountedRef.current || seq !== genSeqRef.current) return;
        setQrPhase({ status: "error", message: formatQrError(err) });
      }
    },
    [canAccessAdmin, stopPolling, cancelRemoteSessionSilently, loadAuth],
  );

  const handleCancelQr = useCallback(() => {
    genSeqRef.current += 1;
    stopPolling();
    expiresAtMsRef.current = null;
    cancelRemoteSessionSilently(activeSessionIdRef.current);
    setQrPhase({ status: "idle" });
    if (canAccessAdmin) {
      void loadAuth();
    }
  }, [canAccessAdmin, stopPolling, cancelRemoteSessionSilently, loadAuth]);

  const cookieBadge = auth ? resolveCookieBadge(auth.state) : null;
  const qrSession = "session" in qrPhase ? qrPhase.session : undefined;

  return (
    <section className="rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <QrCode className="size-4 text-accent" aria-hidden="true" />
            国内节点 B 站小号登录（Bili Gateway Cookie）
          </h3>
          <p className="text-xs text-ink-secondary">
            远程扫码为国内节点{" "}
            <span className="font-mono">bili-live-tracker</span>{" "}
            更新采集专用小号凭据，供 Bili Gateway 网关稳定拉取 B 站投稿与元数据。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canAccessAdmin || loadingAuth}
            onClick={() => void loadAuth({ notifyOnError: Boolean(auth) })}
          >
            {loadingAuth ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            刷新状态
          </Button>

          {qrPhase.status === "idle" && (
            <Button
              type="button"
              size="sm"
              disabled={!canAccessAdmin}
              onClick={() => void handleStartQr()}
            >
              <QrCode aria-hidden="true" />
              扫码登录 / 更新小号
            </Button>
          )}
        </div>
      </div>

      <div className="mt-4 space-y-4 border-t border-line pt-4">
        {!canAccessAdmin ? (
          <p className="text-xs text-ink-muted">
            请先在上方配置国内节点地址与{" "}
            <span className="font-mono">ADMIN_API_TOKEN</span>{" "}
            后查看节点小号状态或发起远程扫码登录。
          </p>
        ) : (
          <>
            {/* 区块 A：已保存的国内节点 Cookie 状态 */}
            <div>
              {loadingAuth && !auth ? (
                <Skeleton className="h-14 w-full rounded-lg" />
              ) : authError && !auth ? (
                <AdminStateView
                  variant="error"
                  message={authError}
                  onRetry={() => void loadAuth()}
                />
              ) : auth && cookieBadge ? (
                <div className="space-y-2 rounded-lg border border-line bg-canvas px-3.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-ink-secondary">
                        已保存节点凭据
                      </span>
                      <Badge variant={cookieBadge.variant}>
                        {cookieBadge.label}
                      </Badge>
                    </div>
                    {auth.updatedAt && (
                      <span className="text-xs text-ink-muted tabular-nums">
                        更新于 {formatBeijingDateTime(auth.updatedAt)}
                      </span>
                    )}
                  </div>

                  {auth.uname || auth.mid ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                        <UserCheck
                          className="size-3.5 text-ink-muted"
                          aria-hidden="true"
                        />
                        {auth.uname || "已登录账号"}
                      </span>
                      {auth.mid !== undefined && (
                        <span className="font-mono text-ink-secondary tabular-nums">
                          UID: {auth.mid}
                        </span>
                      )}
                    </div>
                  ) : auth.state === "none" ? (
                    <p className="text-xs text-ink-muted">
                      国内节点尚未保存 B 站小号 Cookie，点击右上角「扫码登录 /
                      更新小号」完成授权。
                    </p>
                  ) : null}

                  {(auth.state === "error" || auth.message) && (
                    <div
                      className={cn(
                        "flex items-start gap-1.5 text-xs leading-relaxed",
                        auth.state === "error" || auth.state === "expired"
                          ? "text-status-danger"
                          : "text-ink-secondary",
                      )}
                    >
                      <AlertTriangle
                        className="mt-0.5 size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="break-words">
                        {auth.message || "向 B 站实时校验节点 Cookie 状态失败，请稍后重试。"}
                      </span>
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            {/* 区块 B：远程扫码登录会话（独立状态机） */}
            {qrPhase.status !== "idle" && (
              <div className="border-t border-line pt-4">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                  {/* 左侧二维码展示区 */}
                  <div className="flex shrink-0 flex-col items-center">
                    {qrPhase.status === "generating" ? (
                      <div className="rounded-lg border border-line bg-surface-muted/50 p-3">
                        <Skeleton className="size-40 rounded-md sm:size-44" />
                      </div>
                    ) : qrSession ? (
                      /* data-theme="light" 确保暗色主题下仍为深色模块配亮色静默区，纯语义 Token 零硬编码色值 */
                      <div
                        data-theme="light"
                        className="relative rounded-lg border border-line bg-surface p-2.5 text-ink shadow-card"
                      >
                        <div
                          className={cn(
                            "transition-opacity duration-150",
                            (qrPhase.status === "expired" ||
                              qrPhase.status === "error") &&
                              "opacity-20",
                          )}
                        >
                          {qrSession.url ? (
                            <TrackerQrCodeSvg url={qrSession.url} />
                          ) : (
                            <img
                              src={qrSession.qrDataUrl}
                              alt="国内节点 B 站登录二维码"
                              className="block size-40 sm:size-44"
                            />
                          )}
                        </div>

                        {qrPhase.status === "expired" && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-lg bg-surface/85 p-3 text-center backdrop-blur-[1px]">
                            <p className="text-xs font-medium text-ink">
                              二维码已过期
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => void handleStartQr({ recheckAuth: true })}
                            >
                              <RefreshCw aria-hidden="true" />
                              重新生成二维码
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex size-45 flex-col items-center justify-center gap-2 rounded-lg border border-line bg-canvas p-4 text-center sm:size-49">
                        <AlertCircle
                          className="size-5 shrink-0 text-status-danger"
                          aria-hidden="true"
                        />
                        <p className="text-xs text-ink-secondary">
                          无法生成二维码
                        </p>
                      </div>
                    )}
                  </div>

                  {/* 右侧状态指引与操作区 */}
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-ink">
                        远程扫码会话
                      </span>
                      {(qrPhase.status === "waiting" ||
                        qrPhase.status === "scanned") && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-line bg-canvas px-2 py-0.5 text-xs text-ink-secondary tabular-nums">
                          <Clock className="size-3 text-ink-muted" aria-hidden="true" />
                          剩余 {remainingSec} 秒
                        </span>
                      )}
                    </div>

                    {qrPhase.status === "generating" ? (
                      <div className="inline-flex items-center gap-1.5 text-xs text-ink-secondary">
                        <Loader2
                          className="size-3.5 animate-spin"
                          aria-hidden="true"
                        />
                        正在向国内节点申请 B 站登录二维码…
                      </div>
                    ) : qrPhase.status === "waiting" ? (
                      <div className="flex items-start gap-2 text-xs leading-relaxed text-ink-secondary">
                        <Smartphone
                          className="mt-0.5 size-4 shrink-0 text-ink-muted"
                          aria-hidden="true"
                        />
                        <span>
                          请使用手机 B 站 App 扫描二维码（建议使用采集专用小号）
                        </span>
                      </div>
                    ) : qrPhase.status === "scanned" ? (
                      <div className="inline-flex items-center gap-1.5 rounded-md border border-status-ok-border bg-status-ok-soft px-2.5 py-1.5 text-xs font-medium text-status-ok">
                        <CheckCircle2
                          className="size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        已扫码，请在手机 B 站上确认登录
                      </div>
                    ) : qrPhase.status === "expired" ? (
                      <div className="flex items-start gap-1.5 text-xs leading-relaxed text-status-warn">
                        <AlertTriangle
                          className="mt-0.5 size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>二维码已过期，请重新生成二维码后再扫描。</span>
                      </div>
                    ) : (
                      <div
                        role="alert"
                        className="flex items-start gap-1.5 rounded-md border border-status-danger-border bg-status-danger-soft px-3 py-2 text-xs leading-relaxed text-status-danger"
                      >
                        <AlertCircle
                          className="mt-0.5 size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="break-words">{qrPhase.message}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        type="button"
                        variant={
                          qrPhase.status === "expired" ||
                          qrPhase.status === "error"
                            ? "default"
                            : "outline"
                        }
                        size="sm"
                        disabled={qrPhase.status === "generating"}
                        onClick={() => void handleStartQr({ recheckAuth: true })}
                      >
                        {qrPhase.status === "generating" ? (
                          <Loader2 className="animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw aria-hidden="true" />
                        )}
                        {qrPhase.status === "expired" ||
                        qrPhase.status === "error"
                          ? "重新生成二维码"
                          : "刷新二维码"}
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleCancelQr}
                      >
                        <X aria-hidden="true" />
                        取消扫码
                      </Button>
                    </div>

                    <p className="text-xs leading-relaxed text-ink-muted">
                      扫码确认后将自动校验并更新国内节点本地存储的小号
                      Cookie；「取消扫码」仅关闭本次待登录会话，不会清除已保存的凭据。
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
