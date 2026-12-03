import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link } from "react-router";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Shield,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import { encode as encodeQr } from "uqr";
import type { AdminUser } from "@/shared/types";
import {
  AdminApiError,
  generateBilibiliQr,
  loginWithEmergencyPassword,
  loginWithOneTimeCode,
  pollBilibiliQr,
  type BilibiliQrGenerateResult,
} from "@/web/api/admin";
import { Button, Input, Skeleton } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { extractErrorMessage, isAbortError } from "@/web/pages/admin/adminUtils";

export interface AdminLoginViewProps {
  onAuthenticated: (user: AdminUser) => void;
}

type QrPhase =
  | { status: "loading" }
  | { status: "pending"; qr: BilibiliQrGenerateResult }
  | { status: "scanned"; qr: BilibiliQrGenerateResult }
  | { status: "expired"; qr: BilibiliQrGenerateResult }
  | { status: "forbidden"; message: string; qr: BilibiliQrGenerateResult }
  | { status: "error"; message: string };

type SecondaryPanel = "none" | "one-time-code" | "emergency-password";

const POLL_INTERVAL_MS = 2000;

function QrCodeSvg({ url }: { url: string }) {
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
      aria-label="B 站扫码登录二维码"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="block size-44 sm:size-48"
    >
      <rect width={size} height={size} className="fill-surface" />
      <path d={pathData} className="fill-ink" />
    </svg>
  );
}

export function AdminLoginView({ onAuthenticated }: AdminLoginViewProps) {
  const [qrPhase, setQrPhase] = useState<QrPhase>({ status: "loading" });
  const [secondaryPanel, setSecondaryPanel] = useState<SecondaryPanel>("none");

  // 一次性登录码表单
  const [oneTimeCode, setOneTimeCode] = useState("");
  const [oneTimeError, setOneTimeError] = useState<string | null>(null);
  const [submittingOneTime, setSubmittingOneTime] = useState(false);

  // 应急口令表单
  const [emergencyPassword, setEmergencyPassword] = useState("");
  const [showEmergencyPassword, setShowEmergencyPassword] = useState(false);
  const [emergencyError, setEmergencyError] = useState<string | null>(null);
  const [submittingEmergency, setSubmittingEmergency] = useState(false);

  const onAuthenticatedRef = useRef(onAuthenticated);
  onAuthenticatedRef.current = onAuthenticated;

  const generateAbortRef = useRef<AbortController | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    pollAbortRef.current?.abort();
    pollAbortRef.current = null;
  }, []);

  const loadQr = useCallback(async () => {
    stopPolling();
    generateAbortRef.current?.abort();
    const controller = new AbortController();
    generateAbortRef.current = controller;

    setQrPhase({ status: "loading" });

    try {
      const qr = await generateBilibiliQr(controller.signal);
      if (controller.signal.aborted) return;
      setQrPhase({ status: "pending", qr });
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setQrPhase({ status: "error", message: extractErrorMessage(err) });
    }
  }, [stopPolling]);

  useEffect(() => {
    void loadQr();
    return () => {
      generateAbortRef.current?.abort();
      stopPolling();
    };
  }, [loadQr, stopPolling]);

  const activeQr =
    qrPhase.status === "pending" || qrPhase.status === "scanned"
      ? qrPhase.qr
      : null;

  useEffect(() => {
    if (!activeQr) return;

    let cancelled = false;
    const currentQr = activeQr;

    const scheduleNext = () => {
      if (cancelled) return;
      pollTimerRef.current = window.setTimeout(() => {
        pollTimerRef.current = null;
        void runPoll();
      }, POLL_INTERVAL_MS);
    };

    const runPoll = async () => {
      if (cancelled) return;
      const controller = new AbortController();
      pollAbortRef.current = controller;

      try {
        const result = await pollBilibiliQr(
          currentQr.qrcodeKey,
          controller.signal,
        );
        if (cancelled || controller.signal.aborted) return;

        if (result.status === "confirmed") {
          stopPolling();
          onAuthenticatedRef.current(result.user);
          return;
        }

        if (result.status === "expired") {
          stopPolling();
          setQrPhase({ status: "expired", qr: currentQr });
          return;
        }

        if (result.status === "scanned") {
          setQrPhase((prev) =>
            prev.status === "scanned" ? prev : { status: "scanned", qr: currentQr },
          );
          scheduleNext();
          return;
        }

        // pending
        setQrPhase((prev) =>
          prev.status === "pending" ? prev : { status: "pending", qr: currentQr },
        );
        scheduleNext();
      } catch (err) {
        if (cancelled || controller.signal.aborted || isAbortError(err)) return;

        if (err instanceof AdminApiError && err.status === 403) {
          stopPolling();
          setQrPhase({
            status: "forbidden",
            message: err.message,
            qr: currentQr,
          });
          return;
        }

        stopPolling();
        setQrPhase({ status: "error", message: extractErrorMessage(err) });
      }
    };

    scheduleNext();

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [activeQr?.qrcodeKey, stopPolling]);

  const handleToggleSecondary = (panel: Exclude<SecondaryPanel, "none">) => {
    setSecondaryPanel((prev) => (prev === panel ? "none" : panel));
  };

  const handleOneTimeSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = oneTimeCode.trim();
    if (!trimmed) {
      setOneTimeError("请输入一次性登录码");
      return;
    }

    setOneTimeError(null);
    setSubmittingOneTime(true);
    try {
      const user = await loginWithOneTimeCode(trimmed);
      stopPolling();
      onAuthenticatedRef.current(user);
    } catch (err) {
      setOneTimeError(extractErrorMessage(err));
    } finally {
      setSubmittingOneTime(false);
    }
  };

  const handleEmergencySubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!emergencyPassword) {
      setEmergencyError("请输入主管理员应急口令");
      return;
    }

    setEmergencyError(null);
    setSubmittingEmergency(true);
    try {
      const user = await loginWithEmergencyPassword(emergencyPassword);
      stopPolling();
      onAuthenticatedRef.current(user);
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 503) {
        setEmergencyError(
          err.message || "服务端未配置应急口令，该登录方式已关闭",
        );
      } else {
        setEmergencyError(extractErrorMessage(err));
      }
    } finally {
      setSubmittingEmergency(false);
    }
  };

  const qrUrl = "qr" in qrPhase ? qrPhase.qr.url : null;

  return (
    <div className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-8 sm:py-12 flex items-center justify-center">
      <section className="w-full max-w-md rounded-card border border-line bg-surface shadow-card overflow-hidden">
        {/* 卡片头部 */}
        <div className="px-6 pt-6 pb-4 text-center space-y-1.5">
          <div className="mx-auto inline-flex size-9 items-center justify-center rounded-lg border border-line bg-surface-muted text-ink">
            <Shield className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <h1 className="text-base font-semibold tracking-tight text-ink">
            管理后台登录
          </h1>
          <p className="text-xs text-ink-secondary">
            使用白名单内的 B 站账号扫码验证身份
          </p>
        </div>

        {/* 主视图：B 站扫码区 */}
        <div className="px-6 pb-5 flex flex-col items-center">
          <div className="relative">
            {qrPhase.status === "loading" ? (
              <div className="rounded-lg border border-line bg-surface-muted/50 p-3">
                <Skeleton className="size-44 sm:size-48 rounded-md" />
              </div>
            ) : qrPhase.status === "error" ? (
              <div className="flex size-50 sm:size-54 flex-col items-center justify-center gap-3 rounded-lg border border-line bg-surface-muted/40 p-4 text-center">
                <AlertCircle
                  className="size-5 text-status-danger shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <p className="text-xs leading-relaxed text-ink-secondary">
                  {qrPhase.message}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void loadQr()}
                >
                  <RefreshCw
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  重新获取二维码
                </Button>
              </div>
            ) : (
              /* data-theme="light" 确保暗色主题下仍为深色模块配亮色静默区，纯语义 Token 零硬编码色值 */
              <div
                data-theme="light"
                className="relative rounded-lg border border-line bg-surface p-3 text-ink shadow-card"
              >
                <div
                  className={cn(
                    "transition-opacity duration-150",
                    (qrPhase.status === "expired" ||
                      qrPhase.status === "forbidden") &&
                      "opacity-20",
                  )}
                >
                  {qrUrl ? <QrCodeSvg url={qrUrl} /> : null}
                </div>

                {qrPhase.status === "expired" ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 rounded-lg bg-surface/80 p-4 text-center backdrop-blur-[1px]">
                    <p className="text-xs font-medium text-ink">二维码已过期</p>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void loadQr()}
                    >
                      <RefreshCw
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      二维码已过期，点击刷新
                    </Button>
                  </div>
                ) : null}

                {qrPhase.status === "forbidden" ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-lg bg-surface/85 p-4 text-center backdrop-blur-[1px]">
                    <ShieldAlert
                      className="size-5 text-status-danger shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <p className="text-xs font-medium text-ink">账号未在白名单内</p>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {/* 实时扫码状态提示 */}
          <div className="mt-3.5 min-h-6 flex items-center justify-center text-center">
            {qrPhase.status === "loading" ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                <Loader2
                  className="size-3.5 animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                正在生成二维码…
              </span>
            ) : qrPhase.status === "pending" ? (
              <div className="inline-flex items-center gap-2 text-xs text-ink-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <Smartphone
                    className="size-3.5 text-ink-muted shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  打开 B 站 App 扫码登录
                </span>
                <button
                  type="button"
                  onClick={() => void loadQr()}
                  aria-label="刷新二维码"
                  title="刷新二维码"
                  className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors duration-150 cursor-pointer ui-focus-ring"
                >
                  <RefreshCw
                    className="size-3"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              </div>
            ) : qrPhase.status === "scanned" ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-status-ok-border bg-status-ok-soft px-2.5 py-1 text-xs font-medium text-status-ok">
                <CheckCircle2
                  className="size-3.5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                已扫码，请在手机端确认登录
              </span>
            ) : qrPhase.status === "expired" ? (
              <span className="text-xs text-status-warn">
                二维码已失效，请刷新后重新扫描
              </span>
            ) : null}
          </div>

          {/* 403 非白名单明确提示（完整透传后端含 UID 信息） */}
          {qrPhase.status === "forbidden" ? (
            <div
              role="alert"
              className="mt-3 w-full rounded-md border border-status-danger-border bg-status-danger-soft px-3 py-2.5 space-y-2.5 text-left"
            >
              <p className="text-xs leading-relaxed text-status-danger break-words">
                {qrPhase.message}
              </p>
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void loadQr()}
                >
                  <RefreshCw
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  切换账号重新扫码
                </Button>
              </div>
            </div>
          ) : null}

          {/* 透明安全说明 */}
          <p className="mt-4 text-[11px] leading-relaxed text-ink-muted text-center max-w-xs">
            仅用于核验你的 B 站 UID 是否在管理员白名单内；核验完成后服务端当场销毁临时登录态，绝不保存任何账号凭据。
          </p>
        </div>

        {/* 底部折叠次级入口 */}
        <div className="border-t border-line bg-surface-muted/35 px-6 py-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              aria-expanded={secondaryPanel === "one-time-code"}
              onClick={() => handleToggleSecondary("one-time-code")}
              className={cn(
                "inline-flex items-center justify-between gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 cursor-pointer ui-focus-ring",
                secondaryPanel === "one-time-code"
                  ? "border-line-strong bg-surface text-ink shadow-card"
                  : "border-line bg-surface/60 text-ink-secondary hover:border-line-strong hover:bg-surface hover:text-ink",
              )}
            >
              <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                <KeyRound
                  className="size-3.5 shrink-0 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="truncate">使用一次性登录码登录</span>
              </span>
              <ChevronDown
                className={cn(
                  "size-3.5 shrink-0 text-ink-muted transition-transform duration-150",
                  secondaryPanel === "one-time-code" && "rotate-180",
                )}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              aria-expanded={secondaryPanel === "emergency-password"}
              onClick={() => handleToggleSecondary("emergency-password")}
              className={cn(
                "inline-flex items-center justify-between gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 cursor-pointer ui-focus-ring",
                secondaryPanel === "emergency-password"
                  ? "border-line-strong bg-surface text-ink shadow-card"
                  : "border-line bg-surface/60 text-ink-secondary hover:border-line-strong hover:bg-surface hover:text-ink",
              )}
            >
              <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                <Lock
                  className="size-3.5 shrink-0 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="truncate">主管理员应急口令登录</span>
              </span>
              <ChevronDown
                className={cn(
                  "size-3.5 shrink-0 text-ink-muted transition-transform duration-150",
                  secondaryPanel === "emergency-password" && "rotate-180",
                )}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          </div>

          {secondaryPanel === "one-time-code" ? (
            <form
              onSubmit={(e) => void handleOneTimeSubmit(e)}
              className="space-y-2.5 pt-1"
              noValidate
            >
              <div className="space-y-1">
                <label
                  htmlFor="admin-one-time-code"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  协管一次性登录码
                </label>
                <Input
                  id="admin-one-time-code"
                  type="text"
                  autoComplete="one-time-code"
                  spellCheck={false}
                  autoFocus
                  disabled={submittingOneTime}
                  aria-invalid={Boolean(oneTimeError)}
                  value={oneTimeCode}
                  onChange={(e) => {
                    setOneTimeCode(e.target.value);
                    if (oneTimeError) setOneTimeError(null);
                  }}
                  placeholder="MIDORI-XXXX-XXXX-XXXX-XXXX"
                  className="font-mono uppercase"
                />
                {oneTimeError ? (
                  <p className="text-xs text-status-danger">{oneTimeError}</p>
                ) : null}
              </div>
              <Button
                type="submit"
                size="sm"
                className="w-full"
                disabled={submittingOneTime || !oneTimeCode.trim()}
              >
                {submittingOneTime ? (
                  <Loader2
                    className="size-3.5 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : null}
                核销并登录
              </Button>
            </form>
          ) : null}

          {secondaryPanel === "emergency-password" ? (
            <form
              onSubmit={(e) => void handleEmergencySubmit(e)}
              className="space-y-2.5 pt-1"
              noValidate
            >
              <div className="space-y-1">
                <label
                  htmlFor="admin-emergency-password"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  应急口令（仅限主管理员）
                </label>
                <div className="relative">
                  <Input
                    id="admin-emergency-password"
                    type={showEmergencyPassword ? "text" : "password"}
                    autoComplete="current-password"
                    autoFocus
                    disabled={submittingEmergency}
                    aria-invalid={Boolean(emergencyError)}
                    value={emergencyPassword}
                    onChange={(e) => {
                      setEmergencyPassword(e.target.value);
                      if (emergencyError) setEmergencyError(null);
                    }}
                    placeholder="输入环境变量配置的应急口令"
                    className="pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmergencyPassword((prev) => !prev)}
                    aria-label={
                      showEmergencyPassword ? "隐藏应急口令" : "显示应急口令"
                    }
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-6 items-center justify-center rounded-sm text-ink-muted hover:text-ink cursor-pointer ui-focus-ring"
                  >
                    {showEmergencyPassword ? (
                      <EyeOff
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <Eye
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </div>
                {emergencyError ? (
                  <p className="text-xs text-status-danger">{emergencyError}</p>
                ) : null}
              </div>
              <Button
                type="submit"
                size="sm"
                className="w-full"
                disabled={submittingEmergency || !emergencyPassword}
              >
                {submittingEmergency ? (
                  <Loader2
                    className="size-3.5 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : null}
                使用应急口令登录
              </Button>
            </form>
          ) : null}

          <div className="pt-1 flex justify-center">
            <Link
              to="/"
              className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink transition-colors duration-150 ui-focus-ring rounded-sm px-1 py-0.5"
            >
              <ArrowLeft
                className="size-3"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              返回前台作品库
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
