import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileEdit,
  History,
  ListChecks,
  Loader2,
  MessageSquarePlus,
  PlusCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { normalizeBilibiliUid, normalizeBvid } from "@/shared/bilibili";
import { CLIPS_ENABLED } from "@/shared/features";
import { parseTimelineText } from "@/shared/timelineParser";
import {
  isGameCategory,
  SUGGESTION_TOPIC_VALUES,
  type PublicStreamDetailDto,
  type PublicWorkDetailDto,
  type SuggestionChallengeDto,
  type SuggestionPayload,
  type SuggestionReceiptDto,
  type SuggestionStatus,
  type SuggestionSubmitResponse,
  type SuggestionTopic,
  type SuggestionType,
} from "@/shared/types";
import { formatVideoPartLabel } from "@/shared/videoSources";
import { isAbortError } from "@/web/api/public";
import {
  fetchSuggestionChallenge,
  fetchSuggestionReceipts,
  submitPublicSuggestion,
  SuggestionApiError,
  type SubmitSuggestionRequest,
} from "@/web/api/suggestions";
import {
  Badge,
  Button,
  DatePicker,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Textarea,
  toast,
} from "@/web/components/ui";
import { useTheme } from "@/web/hooks/useTheme";
import {
  clearFeedbackReceipts,
  loadFeedbackReceipts,
  loadSavedSubmitter,
  removeFeedbackReceipt,
  saveFeedbackReceipt,
  saveSubmitter,
  type StoredFeedbackReceipt,
} from "@/web/lib/feedbackReceipts";
import { cn } from "@/web/lib/utils";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: "light" | "dark" | "auto";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        },
      ) => string;
      remove?: (widgetId: string) => void;
    };
  }
}

export type FeedbackContext =
  | { kind: "work"; detail: PublicWorkDetailDto }
  | { kind: "stream"; detail: PublicStreamDetailDto }
  | { kind: "site" };

export interface FeedbackDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: FeedbackContext;
  initialTab?: "submit" | "receipts";
  defaultType?: Exclude<SuggestionType, "site_feedback">;
  defaultSiteTopic?: SuggestionTopic;
}

type FeedbackTab = "submit" | "receipts";
type ContextSuggestionType = Exclude<SuggestionType, "site_feedback">;

interface ReportableSourceItem {
  key: string;
  targetKind: "stream_video" | "clip";
  bvid: string;
  title: string;
  uploaderName: string;
  streamId: string | null;
  meta: string;
}

const CONTEXT_SCENARIOS: ReadonlyArray<{
  type: ContextSuggestionType;
  label: string;
  hint: string;
  icon: typeof AlertTriangle;
}> = [
  {
    type: "report_broken",
    label: "报失效",
    hint: CLIPS_ENABLED ? "录播或切片无法播放" : "录播无法播放",
    icon: AlertTriangle,
  },
  {
    type: "add_source",
    label: CLIPS_ENABLED ? "补录播 / 切片" : "补充录播",
    hint: CLIPS_ENABLED ? "补充遗漏的 B 站视频" : "补充遗漏的场次录播",
    icon: PlusCircle,
  },
  {
    type: "progress_update",
    label: "补进度 / 时间轴",
    hint: "集数、进度或课代表目录",
    icon: ListChecks,
  },
  {
    type: "correction",
    label: "信息纠错",
    hint: "标题、关联或分类有误",
    icon: FileEdit,
  },
];

const SITE_TOPICS: ReadonlyArray<{
  value: SuggestionTopic;
  label: string;
  hint: string;
}> = [
  {
    value: "missing_stream",
    label: "漏场 / 漏档提醒",
    hint: "某天直播或档期未收录",
  },
  {
    value: "bug",
    label: "页面异常",
    hint: "显示错位、跳转或功能异常",
  },
  {
    value: "feature_request",
    label: "功能建议",
    hint: "体验改进或新需求建议",
  },
  {
    value: "other",
    label: "其他反馈",
    hint: "常规建议、协作联系或 UP 主隐藏/移除外链申请",
  },
];

const WORK_CORRECTION_FIELDS = [
  "作品标题 / 别名",
  "作品分类 / 状态",
  "总集数",
  "封面 / 海报",
  "关联场次",
  "其他信息",
] as const;

const STREAM_CORRECTION_FIELDS = [
  "场次标题",
  "开播时间 / 时长",
  "场次标签",
  "关联作品",
  "其他信息",
] as const;

const SUGGESTION_TYPE_LABEL: Record<SuggestionType, string> = {
  report_broken: "失效上报",
  add_source: "补充来源",
  progress_update: "进度 / 目录",
  correction: "信息纠错",
  site_feedback: "全站反馈",
};

const SUGGESTION_STATUS_META: Record<
  SuggestionStatus,
  { label: string; variant: "warn" | "success" | "default" }
> = {
  pending: { label: "待处理", variant: "warn" },
  approved: { label: "已采纳", variant: "success" },
  rejected: { label: "暂未采纳", variant: "default" },
};

const SENTINEL_NONE = "__none__";
const TURNSTILE_SCRIPT_ID = "midori-cf-turnstile-script";
const TURNSTILE_LOAD_ERROR_MESSAGE =
  "人机验证加载失败，请检查网络或刷新页面后重试";

function formatReceiptTime(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return iso;
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(time));
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

function compactPreview(text: string, max = 90): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max)}…`;
}

function ensureTurnstileScript(): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new Error("Turnstile unavailable"));
  }
  if (window.turnstile) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const existing = document.getElementById(
      TURNSTILE_SCRIPT_ID,
    ) as HTMLScriptElement | null;
    if (existing) {
      if (window.turnstile) {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error("Turnstile load failed")),
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.id = TURNSTILE_SCRIPT_ID;
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Turnstile load failed"));
    document.head.appendChild(script);
  });
}

function TurnstileWidget({
  siteKey,
  theme,
  onToken,
  onError,
}: {
  siteKey: string;
  theme: "light" | "dark";
  onToken: (token: string) => void;
  onError: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onTokenRef = useRef(onToken);
  const onErrorRef = useRef(onError);
  onTokenRef.current = onToken;
  onErrorRef.current = onError;

  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let widgetId: string | null = null;

    setLoading(true);
    setLoadFailed(false);
    ensureTurnstileScript()
      .then(() => {
        if (!active || !containerRef.current || !window.turnstile) return;
        containerRef.current.innerHTML = "";
        widgetId = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme,
          callback: (token) => {
            if (active) {
              setLoadFailed(false);
              onTokenRef.current(token);
            }
          },
          "expired-callback": () => {
            if (active) onTokenRef.current("");
          },
          "error-callback": () => {
            if (active) {
              setLoading(false);
              setLoadFailed(true);
              onTokenRef.current("");
              onErrorRef.current();
            }
          },
        });
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setLoading(false);
          setLoadFailed(true);
          onTokenRef.current("");
          onErrorRef.current();
        }
      });

    return () => {
      active = false;
      if (widgetId && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // ignore
        }
      }
    };
  }, [siteKey, theme]);

  return (
    <div className="space-y-2">
      {loading && (
        <div className="flex items-center gap-2 text-xs text-ink-muted py-2">
          <Loader2
            className="size-3.5 animate-spin"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>正在加载验证组件…</span>
        </div>
      )}
      {loadFailed ? (
        <p className="text-xs text-status-danger leading-relaxed">
          {TURNSTILE_LOAD_ERROR_MESSAGE}
        </p>
      ) : (
        <div ref={containerRef} className="min-h-[65px]" />
      )}
    </div>
  );
}

export function FeedbackDialog({
  open,
  onOpenChange,
  context,
  initialTab = "submit",
  defaultType,
  defaultSiteTopic,
}: FeedbackDialogProps) {
  const idPrefix = useId();
  const { theme } = useTheme();

  const submitTabId = `${idPrefix}-tab-submit`;
  const receiptsTabId = `${idPrefix}-tab-receipts`;
  const submitPanelId = `${idPrefix}-panel-submit`;
  const receiptsPanelId = `${idPrefix}-panel-receipts`;

  const [activeTab, setActiveTab] = useState<FeedbackTab>(initialTab);
  const [receipts, setReceipts] = useState<StoredFeedbackReceipt[]>([]);
  const [receiptStatusMap, setReceiptStatusMap] = useState<
    Record<string, SuggestionReceiptDto>
  >({});
  const [receiptsLoading, setReceiptsLoading] = useState(false);
  const [receiptsError, setReceiptsError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  // Form timing & honeypot
  const openedAtRef = useRef<number>(Date.now());
  const [honeypot, setHoneypot] = useState("");

  // Context type
  const [contextType, setContextType] = useState<ContextSuggestionType>(
    defaultType ?? "report_broken",
  );

  // report_broken state
  const [selectedSourceKey, setSelectedSourceKey] = useState<string>("");

  // add_source state
  const [addSourceKind, setAddSourceKind] = useState<"stream_video" | "clip">(
    "stream_video",
  );
  const effectiveAddSourceKind: "stream_video" | "clip" = CLIPS_ENABLED
    ? addSourceKind
    : "stream_video";
  const [addSourceStreamId, setAddSourceStreamId] = useState<string>("");
  const [addSourceBvid, setAddSourceBvid] = useState("");

  // progress_update state
  const [progressMode, setProgressMode] = useState<"progress" | "chapter_notes">(
    "progress",
  );
  const [progressStreamId, setProgressStreamId] = useState<string>(SENTINEL_NONE);
  const [progressWorkId, setProgressWorkId] = useState<string>("");
  const [episodeEndInput, setEpisodeEndInput] = useState("");
  const [currentEpisodeInput, setCurrentEpisodeInput] = useState("");
  const [progressSummaryInput, setProgressSummaryInput] = useState("");
  const [progressNoteInput, setProgressNoteInput] = useState("");
  const [chapterStreamId, setChapterStreamId] = useState<string>("");
  const [chapterBvid, setChapterBvid] = useState<string>("");
  const [timelineText, setTimelineText] = useState("");

  // correction state
  const [correctionField, setCorrectionField] = useState<string>("");
  const [correctionValue, setCorrectionValue] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");

  // site_feedback state
  const [siteTopic, setSiteTopic] = useState<SuggestionTopic>(
    defaultSiteTopic ?? "missing_stream",
  );
  const [siteStreamDate, setSiteStreamDate] = useState("");
  const [siteSummary, setSiteSummary] = useState("");

  // shared note & submitter
  const [note, setNote] = useState("");
  const [submitterOpen, setSubmitterOpen] = useState(false);
  const [submitterName, setSubmitterName] = useState("");
  const [submitterUid, setSubmitterUid] = useState("");

  // submission & challenge states
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    response: SuggestionSubmitResponse;
    type: SuggestionType;
  } | null>(null);
  const [activeChallenge, setActiveChallenge] =
    useState<SuggestionChallengeDto | null>(null);
  const [useMathFallback, setUseMathFallback] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [challengeAnswer, setChallengeAnswer] = useState("");
  const [refreshingChallenge, setRefreshingChallenge] = useState(false);

  const reportableSources = useMemo<ReportableSourceItem[]>(() => {
    if (context.kind === "work") {
      const items: ReportableSourceItem[] = [];
      for (const stream of context.detail.streams) {
        for (const video of stream.videos) {
          if (video.availability !== "active") continue;
          const partLabel = formatVideoPartLabel(video);
          items.push({
            key: `sv:${stream.streamId}:${video.id}`,
            targetKind: "stream_video",
            bvid: video.bvid,
            title: video.title,
            uploaderName: video.uploaderName,
            streamId: stream.streamId,
            meta: `${stream.streamDate} · ${stream.title}${partLabel ? ` · ${partLabel}` : ""}`,
          });
        }
      }
      if (CLIPS_ENABLED) {
        for (const clip of context.detail.clips) {
          if (clip.availability !== "active") continue;
          items.push({
            key: `clip:${clip.id}`,
            targetKind: "clip",
            bvid: clip.bvid,
            title: clip.title,
            uploaderName: clip.uploaderName,
            streamId: clip.streamId,
            meta: "相关切片",
          });
        }
      }
      return items;
    }

    if (context.kind === "stream") {
      const items: ReportableSourceItem[] = [];
      for (const video of context.detail.videos) {
        if (video.availability !== "active") continue;
        const partLabel = formatVideoPartLabel(video);
        items.push({
          key: `sv:${video.id}`,
          targetKind: "stream_video",
          bvid: video.bvid,
          title: video.title,
          uploaderName: video.uploaderName,
          streamId: context.detail.id,
          meta: partLabel ? `完整录播 · ${partLabel}` : "完整录播",
        });
      }
      if (CLIPS_ENABLED) {
        for (const clip of context.detail.clips) {
          if (clip.availability !== "active") continue;
          items.push({
            key: `clip:${clip.id}`,
            targetKind: "clip",
            bvid: clip.bvid,
            title: clip.title,
            uploaderName: clip.uploaderName,
            streamId: context.detail.id,
            meta: "相关切片",
          });
        }
      }
      return items;
    }

    return [];
  }, [context]);

  const streamsWithVideos = useMemo(() => {
    if (context.kind === "work") {
      return context.detail.streams.filter((s) => s.videos.length > 0);
    }
    return [];
  }, [context]);

  const contextKey =
    context.kind === "work"
      ? `work:${context.detail.work.id}`
      : context.kind === "stream"
        ? `stream:${context.detail.id}`
        : "site";

  const refreshReceiptsFromServer = useCallback(
    async (itemsToQuery: StoredFeedbackReceipt[], signal?: AbortSignal) => {
      if (itemsToQuery.length === 0) {
        setReceiptStatusMap({});
        setReceiptsError(null);
        return;
      }
      setReceiptsLoading(true);
      setReceiptsError(null);
      try {
        const dtos = await fetchSuggestionReceipts(
          itemsToQuery.map((item) => ({
            id: item.id,
            receiptToken: item.receiptToken,
          })),
          signal,
        );
        if (signal?.aborted) return;
        const nextMap: Record<string, SuggestionReceiptDto> = {};
        for (const dto of dtos) {
          nextMap[dto.id] = dto;
        }
        setReceiptStatusMap(nextMap);
      } catch (err: unknown) {
        if (isAbortError(err)) return;
        setReceiptsError(
          err instanceof Error ? err.message : "刷新反馈状态失败",
        );
      } finally {
        if (!signal?.aborted) {
          setReceiptsLoading(false);
        }
      }
    },
    [],
  );

  // Initialize state when dialog opens or context changes
  useEffect(() => {
    if (!open) return;

    openedAtRef.current = Date.now();
    setHoneypot("");
    setActiveTab(initialTab);
    setConfirmClear(false);

    const loadedReceipts = loadFeedbackReceipts();
    setReceipts(loadedReceipts);

    const savedSubmitter = loadSavedSubmitter();
    setSubmitterName(savedSubmitter.name);
    setSubmitterUid(savedSubmitter.uid);
    setSubmitterOpen(Boolean(savedSubmitter.name || savedSubmitter.uid));

    const nextDefaultType: ContextSuggestionType =
      defaultType ??
      (reportableSources.length > 0 ? "report_broken" : "add_source");
    setContextType(nextDefaultType);
    setSelectedSourceKey(reportableSources[0]?.key ?? "");

    if (context.kind === "work") {
      setAddSourceKind(
        !CLIPS_ENABLED || context.detail.streams.length > 0
          ? "stream_video"
          : "clip",
      );
      setAddSourceStreamId(context.detail.streams[0]?.streamId ?? "");
      setProgressStreamId(
        context.detail.streams[0]?.streamId ?? SENTINEL_NONE,
      );
      setProgressWorkId(context.detail.work.id);
      const firstWithVideo = context.detail.streams.find(
        (s) => s.videos.length > 0,
      );
      setChapterStreamId(firstWithVideo?.streamId ?? "");
      const preferredVideo =
        firstWithVideo?.videos.find((v) => v.availability === "active") ??
        firstWithVideo?.videos[0];
      setChapterBvid(preferredVideo?.bvid ?? "");
      setCorrectionField(WORK_CORRECTION_FIELDS[0]);
    } else if (context.kind === "stream") {
      setAddSourceKind("stream_video");
      setAddSourceStreamId(context.detail.id);
      setProgressStreamId(context.detail.id);
      setProgressWorkId(context.detail.works[0]?.workId ?? "");
      const preferredVideo =
        context.detail.videos.find((v) => v.availability === "active") ??
        context.detail.videos[0];
      setChapterStreamId(context.detail.id);
      setChapterBvid(preferredVideo?.bvid ?? "");
      setCorrectionField(STREAM_CORRECTION_FIELDS[0]);
    } else {
      setSiteTopic(defaultSiteTopic ?? SUGGESTION_TOPIC_VALUES[0]);
    }

    setAddSourceBvid("");
    setProgressMode("progress");
    setEpisodeEndInput("");
    setCurrentEpisodeInput("");
    setProgressSummaryInput("");
    setProgressNoteInput("");
    setTimelineText("");
    setCorrectionValue("");
    setCorrectionReason("");
    setSiteStreamDate("");
    setSiteSummary("");
    setNote("");
    setSubmitError(null);
    setSubmittedResult(null);
    setActiveChallenge(null);
    setUseMathFallback(false);
    setTurnstileToken("");
    setChallengeAnswer("");
  }, [open, contextKey, initialTab, defaultType, defaultSiteTopic]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-refresh receipts when switching to or opening the receipts tab
  useEffect(() => {
    if (!open || activeTab !== "receipts") return;
    const controller = new AbortController();
    const current = loadFeedbackReceipts();
    setReceipts(current);
    void refreshReceiptsFromServer(current, controller.signal);
    return () => controller.abort();
  }, [open, activeTab, refreshReceiptsFromServer]);

  // Keep chapter video synced when stream changes in work context
  const chapterVideos = useMemo(() => {
    if (context.kind === "work") {
      const stream = context.detail.streams.find(
        (s) => s.streamId === chapterStreamId,
      );
      return stream?.videos ?? [];
    }
    if (context.kind === "stream") {
      return context.detail.videos;
    }
    return [];
  }, [context, chapterStreamId]);

  useEffect(() => {
    if (chapterVideos.length === 0) {
      if (chapterBvid !== "") setChapterBvid("");
      return;
    }
    if (!chapterVideos.some((v) => v.bvid === chapterBvid)) {
      const preferred =
        chapterVideos.find((v) => v.availability === "active") ??
        chapterVideos[0];
      setChapterBvid(preferred?.bvid ?? "");
    }
  }, [chapterVideos, chapterBvid]);

  const timelinePreview = useMemo(() => {
    if (!timelineText.trim()) return null;
    return parseTimelineText(timelineText);
  }, [timelineText]);

  const activeProgressWork = useMemo(() => {
    if (context.kind === "work") return context.detail.work;
    if (context.kind === "stream") {
      return (
        context.detail.works.find((sw) => sw.workId === progressWorkId)
          ?.work ?? null
      );
    }
    return null;
  }, [context, progressWorkId]);

  const effectiveProgressStreamId =
    context.kind === "stream"
      ? context.detail.id
      : progressStreamId === SENTINEL_NONE
        ? null
        : progressStreamId || null;

  const correctionFields =
    context.kind === "stream"
      ? STREAM_CORRECTION_FIELDS
      : WORK_CORRECTION_FIELDS;

  const normalizedAddSourceBvid = useMemo(() => {
    if (!addSourceBvid.trim()) return null;
    return normalizeBvid(addSourceBvid);
  }, [addSourceBvid]);

  const resetForAnotherSubmission = () => {
    openedAtRef.current = Date.now();
    setSubmittedResult(null);
    setSubmitError(null);
    setActiveChallenge(null);
    setTurnstileToken("");
    setChallengeAnswer("");
    setAddSourceBvid("");
    setEpisodeEndInput("");
    setCurrentEpisodeInput("");
    setProgressSummaryInput("");
    setProgressNoteInput("");
    setTimelineText("");
    setCorrectionValue("");
    setCorrectionReason("");
    setSiteStreamDate("");
    setSiteSummary("");
    setNote("");
  };

  const handleRefreshMathChallenge = async () => {
    if (refreshingChallenge) return;
    setRefreshingChallenge(true);
    try {
      const next = await fetchSuggestionChallenge();
      setActiveChallenge(next);
      setUseMathFallback(
        (prev) =>
          next.mathChallenge !== null && (prev || !next.turnstileSiteKey),
      );
      setChallengeAnswer("");
      setTurnstileToken("");
      setSubmitError(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "刷新验证题失败");
    } finally {
      setRefreshingChallenge(false);
    }
  };

  const handleTurnstileError = useCallback(() => {
    setTurnstileToken("");
    if (activeChallenge?.mathChallenge !== null && activeChallenge?.mathChallenge !== undefined) {
      setUseMathFallback(true);
      setSubmitError(null);
      return;
    }
    setSubmitError(TURNSTILE_LOAD_ERROR_MESSAGE);
  }, [activeChallenge]);

  const buildRequestAndMeta = ():
    | {
        ok: true;
        request: SubmitSuggestionRequest;
        contextLabel: string;
        summaryPreview: string;
        submitterToSave: { name: string; uid: string };
      }
    | { ok: false; error: string } => {
    const pageUrl =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : undefined;

    const trimmedName = submitterName.trim();
    const rawUid = submitterUid.trim();
    let normalizedUid: string | null = null;
    if (rawUid) {
      normalizedUid = normalizeBilibiliUid(rawUid);
      if (!normalizedUid) {
        return {
          ok: false,
          error: "B 站 UID 需为纯数字或空间主页链接（space.bilibili.com/数字）",
        };
      }
    }

    const submitterPayload =
      trimmedName || normalizedUid
        ? {
            ...(trimmedName ? { name: trimmedName } : {}),
            ...(normalizedUid ? { uid: normalizedUid } : {}),
          }
        : undefined;

    const trimmedNote = note.trim() || undefined;
    const baseCommon: Partial<SuggestionPayload> = {
      ...(submitterPayload ? { submitter: submitterPayload } : {}),
      ...(pageUrl ? { pageUrl } : {}),
      ...(trimmedNote ? { note: trimmedNote } : {}),
    };

    const submitterToSave = {
      name: trimmedName,
      uid: normalizedUid ?? "",
    };

    if (context.kind === "site") {
      const trimmedSummary = siteSummary.trim();
      if (trimmedSummary.length < 5 || trimmedSummary.length > 200) {
        return { ok: false, error: "请填写 5–200 字的反馈简述" };
      }
      const topicMeta = SITE_TOPICS.find((t) => t.value === siteTopic);
      const payload: SuggestionPayload = {
        ...baseCommon,
        topic: siteTopic,
        ...(siteTopic === "missing_stream" && siteStreamDate
          ? { streamDate: siteStreamDate }
          : {}),
        summary: trimmedSummary,
      };
      return {
        ok: true,
        request: {
          type: "site_feedback",
          payload,
        },
        contextLabel:
          siteTopic === "missing_stream" && siteStreamDate
            ? `${siteStreamDate} · ${topicMeta?.label ?? "全站反馈"}`
            : (topicMeta?.label ?? "全站反馈"),
        summaryPreview: compactPreview(trimmedSummary),
        submitterToSave,
      };
    }

    const baseWorkId =
      context.kind === "work" ? context.detail.work.id : undefined;
    const baseStreamId =
      context.kind === "stream" ? context.detail.id : undefined;
    const defaultContextLabel =
      context.kind === "work"
        ? context.detail.work.title
        : `${context.detail.streamDate} · ${context.detail.title}`;

    if (contextType === "report_broken") {
      const selected = reportableSources.find(
        (item) => item.key === selectedSourceKey,
      );
      if (!selected) {
        return {
          ok: false,
          error: CLIPS_ENABLED
            ? "请选择要上报失效的录播或切片"
            : "请选择要上报失效的录播",
        };
      }
      return {
        ok: true,
        request: {
          type: "report_broken",
          targetWorkId: baseWorkId ?? null,
          targetStreamId: baseStreamId ?? selected.streamId ?? null,
          payload: {
            ...baseCommon,
            targetKind: selected.targetKind,
            bvid: selected.bvid,
          },
        },
        contextLabel: defaultContextLabel,
        summaryPreview: compactPreview(`失效上报：${selected.bvid}`),
        submitterToSave,
      };
    }

    if (contextType === "add_source") {
      const normalized = normalizeBvid(addSourceBvid);
      if (!normalized) {
        return {
          ok: false,
          error: "请输入有效的 B 站 BV 号或视频链接（如 BV1xx411c7mD）",
        };
      }
      let targetStreamId: string | null = baseStreamId ?? null;
      if (context.kind === "work") {
        if (effectiveAddSourceKind === "stream_video") {
          if (!addSourceStreamId) {
            return {
              ok: false,
              error: "补充完整录播时需选择所属的直播场次",
            };
          }
          targetStreamId = addSourceStreamId;
        } else {
          targetStreamId =
            addSourceStreamId && addSourceStreamId !== SENTINEL_NONE
              ? addSourceStreamId
              : null;
        }
      }
      return {
        ok: true,
        request: {
          type: "add_source",
          targetWorkId: baseWorkId ?? null,
          targetStreamId,
          payload: {
            ...baseCommon,
            bvid: normalized,
            targetKind: effectiveAddSourceKind,
          },
        },
        contextLabel: defaultContextLabel,
        summaryPreview: compactPreview(`补充来源：${normalized}`),
        submitterToSave,
      };
    }

    if (contextType === "progress_update") {
      if (progressMode === "chapter_notes") {
        const targetStreamId =
          context.kind === "stream" ? context.detail.id : chapterStreamId;
        if (!targetStreamId) {
          return { ok: false, error: "请选择需要补充时间轴的直播场次" };
        }
        if (!chapterBvid) {
          return { ok: false, error: "请选择对应的录播稿件" };
        }
        const trimmedTimeline = timelineText.trim();
        if (!trimmedTimeline) {
          return { ok: false, error: "请填写时间轴文本" };
        }
        const parsedTimeline = parseTimelineText(trimmedTimeline);
        if (parsedTimeline.items.length === 0) {
          return {
            ok: false,
            error: "未能识别到有效的时间戳行，请检查格式（如 14:20 标题）",
          };
        }
        return {
          ok: true,
          request: {
            type: "progress_update",
            targetWorkId: baseWorkId ?? null,
            targetStreamId,
            payload: {
              ...baseCommon,
              mode: "chapter_notes",
              bvid: chapterBvid,
              timelineText: trimmedTimeline,
            },
          },
          contextLabel: defaultContextLabel,
          summaryPreview: compactPreview(
            `课代表目录：${chapterBvid}（${parsedTimeline.items.length} 条）`,
          ),
          submitterToSave,
        };
      }

      // mode === "progress"
      if (!activeProgressWork) {
        return { ok: false, error: "请选择要更新进度的作品" };
      }

      const isGame = isGameCategory(activeProgressWork.category);
      const streamId = effectiveProgressStreamId;

      let episodeEnd: number | undefined;
      let currentEpisode: number | undefined;
      let progressSummary: string | undefined;
      let progressNote: string | undefined;

      if (isGame) {
        if (progressSummaryInput.trim()) {
          progressSummary = progressSummaryInput.trim();
        }
        if (streamId && progressNoteInput.trim()) {
          progressNote = progressNoteInput.trim();
        }
      } else {
        if (streamId && episodeEndInput.trim()) {
          const num = Number(episodeEndInput.trim());
          if (!Number.isSafeInteger(num) || num <= 0) {
            return { ok: false, error: "本场看到第几集需为正整数" };
          }
          episodeEnd = num;
        }
        if (currentEpisodeInput.trim()) {
          const num = Number(currentEpisodeInput.trim());
          if (!Number.isSafeInteger(num) || num < 0) {
            return { ok: false, error: "当前已看总集数需为非负整数" };
          }
          currentEpisode = num;
        }
        if (streamId && progressNoteInput.trim()) {
          progressNote = progressNoteInput.trim();
        }
      }

      if (
        episodeEnd === undefined &&
        currentEpisode === undefined &&
        !progressSummary &&
        !progressNote
      ) {
        return { ok: false, error: "请至少填写一项进度信息" };
      }

      const previewText =
        progressSummary ??
        progressNote ??
        `更新至第 ${currentEpisode ?? episodeEnd} 集`;

      return {
        ok: true,
        request: {
          type: "progress_update",
          targetWorkId: activeProgressWork.id,
          targetStreamId: streamId,
          payload: {
            ...baseCommon,
            mode: "progress",
            ...(episodeEnd !== undefined ? { episodeEnd } : {}),
            ...(currentEpisode !== undefined ? { currentEpisode } : {}),
            ...(progressSummary ? { progressSummary } : {}),
            ...(progressNote ? { progressNote } : {}),
          },
        },
        contextLabel:
          context.kind === "stream"
            ? `${activeProgressWork.title} · ${context.detail.title}`
            : defaultContextLabel,
        summaryPreview: compactPreview(previewText),
        submitterToSave,
      };
    }

    // contextType === "correction"
    const trimmedSuggested = correctionValue.trim();
    if (!trimmedSuggested) {
      return { ok: false, error: "请填写建议修改的正确内容" };
    }
    const trimmedReason = correctionReason.trim() || undefined;
    return {
      ok: true,
      request: {
        type: "correction",
        targetWorkId: baseWorkId ?? null,
        targetStreamId: baseStreamId ?? null,
        payload: {
          ...baseCommon,
          ...(correctionField.trim() ? { field: correctionField.trim() } : {}),
          suggestedValue: trimmedSuggested,
          ...(trimmedReason ? { reason: trimmedReason } : {}),
        },
      },
      contextLabel: defaultContextLabel,
      summaryPreview: compactPreview(
        correctionField.trim()
          ? `${correctionField.trim()}：${trimmedSuggested}`
          : trimmedSuggested,
      ),
      submitterToSave,
    };
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitError(null);

    const built = buildRequestAndMeta();
    if (!built.ok) {
      setSubmitError(built.error);
      return;
    }

    // Validate active challenge before hitting network if already triggered
    let challengePayload: Partial<SubmitSuggestionRequest> = {};
    if (activeChallenge) {
      const shouldUseTurnstile =
        Boolean(activeChallenge.turnstileSiteKey) &&
        (!activeChallenge.mathChallenge || !useMathFallback);

      if (shouldUseTurnstile) {
        if (!turnstileToken) {
          setSubmitError("请先完成上方人机验证后再提交");
          return;
        }
        challengePayload = { turnstileToken };
      } else if (activeChallenge.mathChallenge) {
        const trimmedAnswer = challengeAnswer.trim();
        if (!/^\d{1,2}$/.test(trimmedAnswer)) {
          setSubmitError("请输入算术验证结果（数字）");
          return;
        }
        challengePayload = {
          challengeToken: activeChallenge.mathChallenge.token,
          challengeAnswer: trimmedAnswer,
        };
      } else {
        setSubmitError(TURNSTILE_LOAD_ERROR_MESSAGE);
        return;
      }
    }

    setSubmitting(true);
    try {
      const elapsedSoFar = Date.now() - openedAtRef.current;
      if (elapsedSoFar < 1250) {
        await new Promise((resolve) =>
          window.setTimeout(resolve, 1250 - elapsedSoFar),
        );
      }

      const finalElapsedMs = Math.max(1200, Date.now() - openedAtRef.current);
      const response = await submitPublicSuggestion({
        ...built.request,
        ...challengePayload,
        _hp: honeypot as "",
        elapsedMs: finalElapsedMs,
      });

      const nextReceipts = saveFeedbackReceipt({
        id: response.id,
        receiptToken: response.receiptToken,
        type: built.request.type,
        contextLabel: built.contextLabel,
        summaryPreview: built.summaryPreview,
        createdAt: new Date().toISOString(),
      });
      setReceipts(nextReceipts);
      saveSubmitter(built.submitterToSave);

      setActiveChallenge(null);
      setTurnstileToken("");
      setChallengeAnswer("");
      setSubmittedResult({ response, type: built.request.type });
      toast.success(
        response.merged
          ? `已有 ${response.reportCount} 位同好一起反馈，已合并计数`
          : "反馈已提交，可在「我的反馈」查看审核进度",
      );
    } catch (err: unknown) {
      if (
        err instanceof SuggestionApiError &&
        err.status === 403 &&
        err.code === "CHALLENGE_REQUIRED" &&
        err.challenge
      ) {
        setActiveChallenge(err.challenge);
        setUseMathFallback(
          !err.challenge.turnstileSiteKey &&
            err.challenge.mathChallenge !== null,
        );
        setTurnstileToken("");
        setChallengeAnswer("");
        setSubmitError(err.message || "请完成人机验证后再提交");
        return;
      }
      setSubmitError(
        err instanceof Error ? err.message : "提交失败，请稍后重试",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveReceipt = (id: string) => {
    const next = removeFeedbackReceipt(id);
    setReceipts(next);
    setReceiptStatusMap((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const handleClearReceipts = () => {
    clearFeedbackReceipts();
    setReceipts([]);
    setReceiptStatusMap({});
    setConfirmClear(false);
  };

  const contextHeaderBadge =
    context.kind === "work"
      ? "作品反馈"
      : context.kind === "stream"
        ? "场次反馈"
        : "全站反馈";

  const contextTitleText =
    context.kind === "work"
      ? context.detail.work.title
      : context.kind === "stream"
        ? `${context.detail.streamDate} · ${context.detail.title}`
        : "补档协助与建议";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" align="top">
        <DialogHeader className="pr-12 sm:pr-14 space-y-2.5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">{contextHeaderBadge}</Badge>
              <span className="text-xs text-ink-muted truncate max-w-full">
                {contextTitleText}
              </span>
            </div>
            <DialogTitle className="text-base sm:text-[17px] leading-snug">
              粉丝反馈与回执
            </DialogTitle>
            <DialogDescription className="sr-only">
              免登录提交纠错、补充录播、更新进度与查看本地保存的审核回执
            </DialogDescription>
          </div>

          <div
            role="tablist"
            aria-label="反馈提交与回执切换"
            className="inline-flex w-fit items-center gap-0.5 rounded-lg border border-line bg-surface-muted/70 p-0.5"
          >
            <button
              id={submitTabId}
              type="button"
              role="tab"
              aria-selected={activeTab === "submit"}
              aria-controls={submitPanelId}
              onClick={() => setActiveTab("submit")}
              className={cn(
                "inline-flex items-center gap-1.5 h-7 px-3 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors duration-150 ui-focus-ring",
                activeTab === "submit"
                  ? "bg-surface text-ink shadow-card"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              <MessageSquarePlus
                className="size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>提交反馈</span>
            </button>

            <button
              id={receiptsTabId}
              type="button"
              role="tab"
              aria-selected={activeTab === "receipts"}
              aria-controls={receiptsPanelId}
              onClick={() => setActiveTab("receipts")}
              className={cn(
                "inline-flex items-center gap-1.5 h-7 px-3 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors duration-150 ui-focus-ring tabular-nums",
                activeTab === "receipts"
                  ? "bg-surface text-ink shadow-card"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              <History
                className="size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>我的反馈</span>
              {receipts.length > 0 && (
                <span
                  className={cn(
                    "inline-flex items-center justify-center rounded-pill px-1.5 text-[10px] leading-4 font-semibold",
                    activeTab === "receipts"
                      ? "bg-surface-muted text-ink"
                      : "bg-surface text-ink-muted",
                  )}
                >
                  {receipts.length}
                </span>
              )}
            </button>
          </div>
        </DialogHeader>

        {activeTab === "submit" ? (
          submittedResult ? (
            <DialogBody
              id={submitPanelId}
              role="tabpanel"
              aria-labelledby={submitTabId}
              className="py-8"
            >
              <div className="max-w-md mx-auto text-center space-y-4">
                <div className="mx-auto inline-flex size-11 items-center justify-center rounded-pill border border-status-ok-border bg-status-ok-soft text-status-ok">
                  <CheckCircle2
                    className="size-5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold text-ink">
                    {submittedResult.response.merged
                      ? `已有 ${submittedResult.response.reportCount} 位同好一起反馈，已合并计数`
                      : "感谢你的协助，反馈已收到！"}
                  </h3>
                  <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
                    回执已保存在当前浏览器。站长审核后，你可以在「我的反馈」中查看处理结果与回复。
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setActiveTab("receipts")}
                  >
                    <History className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>查看「我的反馈」</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={resetForAnotherSubmission}
                  >
                    <span>继续提交其他反馈</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onOpenChange(false)}
                  >
                    <span>关闭</span>
                  </Button>
                </div>
              </div>
            </DialogBody>
          ) : (
            <form
              id={submitPanelId}
              role="tabpanel"
              aria-labelledby={submitTabId}
              onSubmit={handleSubmit}
              className="flex min-h-0 flex-1 flex-col"
            >
              {/* 蜜罐防刷字段 */}
              <input
                type="text"
                name="_hp"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
                aria-hidden="true"
                tabIndex={-1}
                autoComplete="off"
                className="sr-only pointer-events-none fixed -left-[9999px] top-0 h-px w-px opacity-0"
              />

              <DialogBody className="space-y-5 [scrollbar-gutter:stable]">
                {/* 1. 场景或主题选择 */}
                {context.kind === "site" ? (
                  <div className="space-y-2">
                    <span className="block text-xs font-medium text-ink-secondary">
                      反馈类型
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="选择全站反馈主题"
                      className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                    >
                      {SITE_TOPICS.map((topic) => {
                        const selected = siteTopic === topic.value;
                        return (
                          <button
                            key={topic.value}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => {
                              setSiteTopic(topic.value);
                              setSubmitError(null);
                            }}
                            className={cn(
                              "flex flex-col items-start gap-0.5 rounded-control border px-3 py-2 text-left cursor-pointer transition-colors duration-150 ui-focus-ring",
                              selected
                                ? "border-line-strong bg-surface-muted/80 text-ink shadow-card"
                                : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink",
                            )}
                          >
                            <span className="text-xs font-medium text-ink">
                              {topic.label}
                            </span>
                            <span className="text-xs text-ink-secondary leading-snug">
                              {topic.hint}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <span className="block text-xs font-medium text-ink-secondary">
                      选择反馈类型
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="选择反馈类型"
                      className="grid grid-cols-2 gap-2"
                    >
                      {CONTEXT_SCENARIOS.map((item) => {
                        const Icon = item.icon;
                        const selected = contextType === item.type;
                        return (
                          <button
                            key={item.type}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => {
                              setContextType(item.type);
                              setSubmitError(null);
                            }}
                            className={cn(
                              "flex flex-col items-start gap-1 rounded-control border px-3 py-2 text-left cursor-pointer transition-colors duration-150 ui-focus-ring",
                              selected
                                ? "border-line-strong bg-surface-muted/80 text-ink shadow-card"
                                : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink",
                            )}
                          >
                            <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
                              <Icon
                                className="size-3.5 shrink-0 text-ink-secondary"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                              <span>{item.label}</span>
                            </div>
                            <span className="text-xs text-ink-secondary leading-snug">
                              {item.hint}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 2. 按场景渲染结构化表单控件 */}
                {context.kind === "site" ? (
                  <div className="space-y-4">
                    {siteTopic === "missing_stream" && (
                      <div className="space-y-1.5">
                        <label
                          htmlFor={`${idPrefix}-site-date`}
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          漏掉的开播日期（选填，北京时间）
                        </label>
                        <div className="flex items-center gap-2">
                          <DatePicker
                            id={`${idPrefix}-site-date`}
                            modal={false}
                            size="sm"
                            value={siteStreamDate}
                            onChange={setSiteStreamDate}
                            placeholder="选择开播日期"
                            className="max-w-xs"
                          />
                          {siteStreamDate && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setSiteStreamDate("")}
                              aria-label="清除日期"
                            >
                              <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>清除</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`${idPrefix}-site-summary`}
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          反馈简述 <span className="text-status-danger">*</span>
                        </label>
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          {siteSummary.length}/200
                        </span>
                      </div>
                      <Textarea
                        id={`${idPrefix}-site-summary`}
                        rows={2}
                        maxLength={200}
                        value={siteSummary}
                        onChange={(e) => setSiteSummary(e.target.value)}
                        placeholder={
                          siteTopic === "missing_stream"
                            ? "例如：2026-11-20 晚间一起看《某某》未收录（5–200 字）"
                            : "请简明描述问题或建议（5–200 字）"
                        }
                        className="min-h-16"
                      />
                    </div>
                  </div>
                ) : contextType === "report_broken" ? (
                  <div className="space-y-3">
                    <span className="block text-xs font-medium text-ink-secondary">
                      {CLIPS_ENABLED
                        ? "选择已失效的录播或切片"
                        : "选择已失效的录播"}
                    </span>
                    {reportableSources.length === 0 ? (
                      <div className="rounded-control border border-dashed border-line bg-surface-muted/40 p-4 text-center space-y-2">
                        <p className="text-xs text-ink-secondary">
                          {CLIPS_ENABLED
                            ? "当前没有可上报的可用录播或切片。"
                            : "当前没有可上报的可用录播。"}
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setContextType("add_source")}
                        >
                          <PlusCircle
                            className="size-3.5"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>
                            {CLIPS_ENABLED
                              ? "去补充新录播 / 切片"
                              : "去补充新录播"}
                          </span>
                        </Button>
                      </div>
                    ) : (
                      <div
                        role="radiogroup"
                        aria-label="选择要报失效的视频"
                        className="max-h-52 overflow-y-auto space-y-1.5 pr-0.5"
                      >
                        {reportableSources.map((source) => {
                          const selected = selectedSourceKey === source.key;
                          return (
                            <button
                              key={source.key}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => {
                                setSelectedSourceKey(source.key);
                                setSubmitError(null);
                              }}
                              className={cn(
                                "w-full flex items-start justify-between gap-2.5 rounded-control border p-2.5 text-left cursor-pointer transition-colors duration-150 ui-focus-ring",
                                selected
                                  ? "border-line-strong bg-surface-muted/80"
                                  : "border-line bg-surface hover:border-line-strong hover:bg-surface-muted/35",
                              )}
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {CLIPS_ENABLED && (
                                    <Badge
                                      variant={
                                        source.targetKind === "clip"
                                          ? "outline"
                                          : "default"
                                      }
                                      className="shrink-0"
                                    >
                                      {source.targetKind === "clip"
                                        ? "切片"
                                        : "录播"}
                                    </Badge>
                                  )}
                                  <span className="text-xs font-medium text-ink truncate">
                                    {source.title}
                                  </span>
                                </div>
                                <p className="text-[11px] text-ink-muted truncate tabular-nums">
                                  {source.bvid} · {source.uploaderName} ·{" "}
                                  {source.meta}
                                </p>
                              </div>
                              <span
                                className={cn(
                                  "mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-pill border",
                                  selected
                                    ? "border-accent bg-accent text-accent-ink"
                                    : "border-line-strong bg-surface",
                                )}
                                aria-hidden="true"
                              >
                                {selected && (
                                  <Check className="size-2.5" strokeWidth={2.5} />
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : contextType === "add_source" ? (
                  <div className="space-y-4">
                    {CLIPS_ENABLED && (
                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-ink-secondary">
                          补充来源类型
                        </span>
                        <div className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-surface-muted/70 p-0.5">
                          <button
                            type="button"
                            onClick={() => setAddSourceKind("stream_video")}
                            className={cn(
                              "h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring",
                              effectiveAddSourceKind === "stream_video"
                                ? "bg-surface text-ink shadow-card"
                                : "text-ink-secondary hover:text-ink",
                            )}
                          >
                            完整录播
                          </button>
                          <button
                            type="button"
                            onClick={() => setAddSourceKind("clip")}
                            className={cn(
                              "h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring",
                              effectiveAddSourceKind === "clip"
                                ? "bg-surface text-ink shadow-card"
                                : "text-ink-secondary hover:text-ink",
                            )}
                          >
                            相关切片
                          </button>
                        </div>
                      </div>
                    )}

                    {context.kind === "work" && (
                      <div className="space-y-1.5">
                        <label
                          htmlFor={`${idPrefix}-add-stream`}
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          {effectiveAddSourceKind === "stream_video" ? (
                            <>
                              关联直播场次{" "}
                              <span className="text-status-danger">*</span>
                            </>
                          ) : (
                            "关联直播场次（选填）"
                          )}
                        </label>
                        {context.detail.streams.length === 0 ? (
                          <p className="text-xs text-ink-muted rounded-control border border-line bg-surface-muted/40 px-3 py-2">
                            {effectiveAddSourceKind === "stream_video"
                              ? CLIPS_ENABLED
                                ? "该作品暂未关联直播场次，无法直接提交场次录播；可切换为「相关切片」或使用页脚「反馈与协助」提交漏场提醒。"
                                : "该作品暂未关联直播场次，暂无法直接提交场次录播；可使用页脚「反馈与协助」提交漏场提醒。"
                              : "该作品暂未关联直播场次，切片将直接关联到当前作品。"}
                          </p>
                        ) : (
                          <Select
                            value={
                              addSourceStreamId ||
                              (effectiveAddSourceKind === "clip"
                                ? SENTINEL_NONE
                                : "")
                            }
                            onValueChange={(val) =>
                              setAddSourceStreamId(
                                val === SENTINEL_NONE ? "" : val,
                              )
                            }
                          >
                            <SelectTrigger id={`${idPrefix}-add-stream`}>
                              <SelectValue placeholder="请选择对应的直播场次" />
                            </SelectTrigger>
                            <SelectContent className="z-[70]">
                              {effectiveAddSourceKind === "clip" && (
                                <SelectItem value={SENTINEL_NONE}>
                                  不指定具体场次（直接关联本作品）
                                </SelectItem>
                              )}
                              {context.detail.streams.map((stream) => (
                                <SelectItem
                                  key={stream.streamId}
                                  value={stream.streamId}
                                >
                                  {stream.streamDate} · {stream.title}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`${idPrefix}-add-bvid`}
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          B 站视频 BV 号或链接{" "}
                          <span className="text-status-danger">*</span>
                        </label>
                        {normalizedAddSourceBvid && (
                          <Badge variant="success" className="font-mono">
                            {normalizedAddSourceBvid}
                          </Badge>
                        )}
                      </div>
                      <Input
                        id={`${idPrefix}-add-bvid`}
                        value={addSourceBvid}
                        onChange={(e) => setAddSourceBvid(e.target.value)}
                        placeholder="BV1xxxxxxxxx 或 https://www.bilibili.com/video/BV..."
                      />
                    </div>
                  </div>
                ) : contextType === "progress_update" ? (
                  <div className="space-y-4">
                    <div className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-surface-muted/70 p-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setProgressMode("progress");
                          setSubmitError(null);
                        }}
                        className={cn(
                          "h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring",
                          progressMode === "progress"
                            ? "bg-surface text-ink shadow-card"
                            : "text-ink-secondary hover:text-ink",
                        )}
                      >
                        更新观看 / 游玩进度
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProgressMode("chapter_notes");
                          setSubmitError(null);
                        }}
                        className={cn(
                          "h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring",
                          progressMode === "chapter_notes"
                            ? "bg-surface text-ink shadow-card"
                            : "text-ink-secondary hover:text-ink",
                        )}
                      >
                        补充课代表时间轴
                      </button>
                    </div>

                    {progressMode === "progress" ? (
                      <div className="space-y-3.5">
                        {context.kind === "stream" && (
                          <div className="space-y-1.5">
                            <label
                              htmlFor={`${idPrefix}-prog-work`}
                              className="block text-xs font-medium text-ink-secondary"
                            >
                              选择关联作品{" "}
                              <span className="text-status-danger">*</span>
                            </label>
                            {context.detail.works.length === 0 ? (
                              <p className="text-xs text-ink-muted rounded-control border border-line bg-surface-muted/40 px-3 py-2">
                                本场暂未关联作品；如需补充当晚游玩/观看的作品，请切换到「信息纠错」。
                              </p>
                            ) : (
                              <Select
                                value={progressWorkId}
                                onValueChange={setProgressWorkId}
                              >
                                <SelectTrigger id={`${idPrefix}-prog-work`}>
                                  <SelectValue placeholder="选择当晚作品" />
                                </SelectTrigger>
                                <SelectContent className="z-[70]">
                                  {context.detail.works.map((sw) => (
                                    <SelectItem
                                      key={sw.workId}
                                      value={sw.workId}
                                    >
                                      {sw.work.title}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          </div>
                        )}

                        {context.kind === "work" &&
                          context.detail.streams.length > 0 && (
                            <div className="space-y-1.5">
                              <label
                                htmlFor={`${idPrefix}-prog-stream`}
                                className="block text-xs font-medium text-ink-secondary"
                              >
                                对应直播场次（选填）
                              </label>
                              <Select
                                value={progressStreamId}
                                onValueChange={setProgressStreamId}
                              >
                                <SelectTrigger id={`${idPrefix}-prog-stream`}>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="z-[70]">
                                  <SelectItem value={SENTINEL_NONE}>
                                    不指定场次，仅更新作品总进度
                                  </SelectItem>
                                  {context.detail.streams.map((stream) => (
                                    <SelectItem
                                      key={stream.streamId}
                                      value={stream.streamId}
                                    >
                                      {stream.streamDate} · {stream.title}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          )}

                        {activeProgressWork &&
                          (isGameCategory(activeProgressWork.category) ? (
                            <div className="space-y-3">
                              {effectiveProgressStreamId && (
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <label
                                      htmlFor={`${idPrefix}-game-note`}
                                      className="block text-xs font-medium text-ink-secondary"
                                    >
                                      本场游玩进度备注
                                    </label>
                                    <span className="text-[11px] text-ink-muted tabular-nums">
                                      {progressNoteInput.length}/500
                                    </span>
                                  </div>
                                  <Input
                                    id={`${idPrefix}-game-note`}
                                    maxLength={500}
                                    value={progressNoteInput}
                                    onChange={(e) =>
                                      setProgressNoteInput(e.target.value)
                                    }
                                    placeholder="例如：通关第三章 / 击败 Boss"
                                  />
                                </div>
                              )}
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <label
                                    htmlFor={`${idPrefix}-game-summary`}
                                    className="block text-xs font-medium text-ink-secondary"
                                  >
                                    {effectiveProgressStreamId
                                      ? "作品总进度摘要（选填）"
                                      : "作品当前游玩进度"}
                                  </label>
                                  <span className="text-[11px] text-ink-muted tabular-nums">
                                    {progressSummaryInput.length}/120
                                  </span>
                                </div>
                                <Input
                                  id={`${idPrefix}-game-summary`}
                                  maxLength={120}
                                  value={progressSummaryInput}
                                  onChange={(e) =>
                                    setProgressSummaryInput(e.target.value)
                                  }
                                  placeholder="例如：主线已通关 / 多周目探索中"
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {effectiveProgressStreamId ? (
                                <>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="space-y-1.5">
                                      <label
                                        htmlFor={`${idPrefix}-ep-end`}
                                        className="block text-xs font-medium text-ink-secondary"
                                      >
                                        本场看到第几集
                                      </label>
                                      <Input
                                        id={`${idPrefix}-ep-end`}
                                        type="number"
                                        min={1}
                                        step={1}
                                        value={episodeEndInput}
                                        onChange={(e) =>
                                          setEpisodeEndInput(e.target.value)
                                        }
                                        placeholder="例如：18"
                                      />
                                    </div>
                                    <div className="space-y-1.5">
                                      <label
                                        htmlFor={`${idPrefix}-cur-ep`}
                                        className="block text-xs font-medium text-ink-secondary"
                                      >
                                        作品总进度第几集（选填）
                                      </label>
                                      <Input
                                        id={`${idPrefix}-cur-ep`}
                                        type="number"
                                        min={0}
                                        step={1}
                                        value={currentEpisodeInput}
                                        onChange={(e) =>
                                          setCurrentEpisodeInput(e.target.value)
                                        }
                                        placeholder="例如：18"
                                      />
                                    </div>
                                  </div>
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <label
                                        htmlFor={`${idPrefix}-prog-note`}
                                        className="block text-xs font-medium text-ink-secondary"
                                      >
                                        本场进度备注（选填）
                                      </label>
                                      <span className="text-[11px] text-ink-muted tabular-nums">
                                        {progressNoteInput.length}/500
                                      </span>
                                    </div>
                                    <Input
                                      id={`${idPrefix}-prog-note`}
                                      maxLength={500}
                                      value={progressNoteInput}
                                      onChange={(e) =>
                                        setProgressNoteInput(e.target.value)
                                      }
                                      placeholder="例如：EP17-18 滴血验亲"
                                    />
                                  </div>
                                </>
                              ) : (
                                <div className="space-y-1.5">
                                  <label
                                    htmlFor={`${idPrefix}-cur-ep-only`}
                                    className="block text-xs font-medium text-ink-secondary"
                                  >
                                    当前已看到第几集
                                  </label>
                                  <Input
                                    id={`${idPrefix}-cur-ep-only`}
                                    type="number"
                                    min={0}
                                    step={1}
                                    value={currentEpisodeInput}
                                    onChange={(e) =>
                                      setCurrentEpisodeInput(e.target.value)
                                    }
                                    placeholder="例如：12"
                                    className="max-w-xs"
                                  />
                                </div>
                              )}
                            </div>
                          ))}
                      </div>
                    ) : (
                      <div className="space-y-3.5">
                        {context.kind === "work" && (
                          <div className="space-y-1.5">
                            <label
                              htmlFor={`${idPrefix}-chapter-stream`}
                              className="block text-xs font-medium text-ink-secondary"
                            >
                              选择直播场次{" "}
                              <span className="text-status-danger">*</span>
                            </label>
                            {streamsWithVideos.length === 0 ? (
                              <p className="text-xs text-ink-muted rounded-control border border-line bg-surface-muted/40 px-3 py-2">
                                关联场次暂无录播稿件，请先补充录播后再提交课代表时间轴。
                              </p>
                            ) : (
                              <Select
                                value={chapterStreamId}
                                onValueChange={setChapterStreamId}
                              >
                                <SelectTrigger id={`${idPrefix}-chapter-stream`}>
                                  <SelectValue placeholder="请选择直播场次" />
                                </SelectTrigger>
                                <SelectContent className="z-[70]">
                                  {streamsWithVideos.map((stream) => (
                                    <SelectItem
                                      key={stream.streamId}
                                      value={stream.streamId}
                                    >
                                      {stream.streamDate} · {stream.title}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          </div>
                        )}

                        {chapterVideos.length === 0 ? (
                          context.kind === "stream" ? (
                            <p className="text-xs text-ink-muted rounded-control border border-line bg-surface-muted/40 px-3 py-2">
                              {CLIPS_ENABLED
                                ? "本场暂无录播稿件，可先切换到「补录播 / 切片」补充录播。"
                                : "本场暂无录播稿件，可先切换到「补充录播」补充录播。"}
                            </p>
                          ) : null
                        ) : (
                          <>
                            <div className="space-y-1.5">
                              <label
                                htmlFor={`${idPrefix}-chapter-video`}
                                className="block text-xs font-medium text-ink-secondary"
                              >
                                对应录播稿件{" "}
                                <span className="text-status-danger">*</span>
                              </label>
                              <Select
                                value={chapterBvid}
                                onValueChange={setChapterBvid}
                              >
                                <SelectTrigger id={`${idPrefix}-chapter-video`}>
                                  <SelectValue placeholder="请选择录播稿件" />
                                </SelectTrigger>
                                <SelectContent className="z-[70]">
                                  {chapterVideos.map((video) => (
                                    <SelectItem
                                      key={`${video.id}:${video.bvid}`}
                                      value={video.bvid}
                                    >
                                      {video.bvid} · {video.uploaderName}（
                                      {video.title}）
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label
                                  htmlFor={`${idPrefix}-timeline-text`}
                                  className="block text-xs font-medium text-ink-secondary"
                                >
                                  时间轴目录文本{" "}
                                  <span className="text-status-danger">*</span>
                                </label>
                                <div className="flex items-center gap-2 text-[11px] tabular-nums">
                                  {timelinePreview && (
                                    <Badge
                                      variant={
                                        timelinePreview.items.length > 0
                                          ? "success"
                                          : "warn"
                                      }
                                    >
                                      已识别 {timelinePreview.items.length} 条
                                    </Badge>
                                  )}
                                  <span className="text-ink-muted">
                                    {timelineText.length}/8000
                                  </span>
                                </div>
                              </div>
                              <Textarea
                                id={`${idPrefix}-timeline-text`}
                                rows={5}
                                maxLength={8000}
                                value={timelineText}
                                onChange={(e) =>
                                  setTimelineText(e.target.value)
                                }
                                placeholder={
                                  "每行一条时间戳与内容，支持分 P 标识，例如：\n00:15 开场闲聊\n14:20 正片开始\nP2 03:40 第二部分"
                                }
                                className="font-mono text-xs sm:text-[13px]"
                              />
                              {timelinePreview &&
                                timelinePreview.warnings.length > 0 && (
                                  <p className="text-[11px] text-status-warn leading-relaxed">
                                    第{" "}
                                    {timelinePreview.warnings
                                      .slice(0, 2)
                                      .map((w) => `${w.line} 行(${w.reason})`)
                                      .join("、")}
                                    {timelinePreview.warnings.length > 2
                                      ? ` 等 ${timelinePreview.warnings.length} 行未识别`
                                      : ""}
                                  </p>
                                )}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  /* correction */
                  <div className="space-y-3.5">
                    <div className="space-y-1.5">
                      <label
                        htmlFor={`${idPrefix}-corr-field`}
                        className="block text-xs font-medium text-ink-secondary"
                      >
                        需修正的项目
                      </label>
                      <Select
                        value={correctionField}
                        onValueChange={setCorrectionField}
                      >
                        <SelectTrigger id={`${idPrefix}-corr-field`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="z-[70]">
                          {correctionFields.map((fieldName) => (
                            <SelectItem key={fieldName} value={fieldName}>
                              {fieldName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`${idPrefix}-corr-value`}
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          建议修改为{" "}
                          <span className="text-status-danger">*</span>
                        </label>
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          {correctionValue.length}/200
                        </span>
                      </div>
                      <Textarea
                        id={`${idPrefix}-corr-value`}
                        rows={2}
                        maxLength={200}
                        value={correctionValue}
                        onChange={(e) => setCorrectionValue(e.target.value)}
                        placeholder="请填写正确的名称、分类、关联关系或其他内容"
                        className="min-h-16"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`${idPrefix}-corr-reason`}
                          className="block text-xs font-medium text-ink-secondary"
                        >
                          纠错说明 / 依据（选填）
                        </label>
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          {correctionReason.length}/500
                        </span>
                      </div>
                      <Textarea
                        id={`${idPrefix}-corr-reason`}
                        rows={2}
                        maxLength={500}
                        value={correctionReason}
                        onChange={(e) => setCorrectionReason(e.target.value)}
                        placeholder="可补充 B 站链接、时间戳或说明原因"
                        className="min-h-16"
                      />
                    </div>
                  </div>
                )}

                {/* 3. 通用补充说明（除 correction 已有 reason 之外展示，或统一保留为补充说明） */}
                {contextType !== "correction" || context.kind === "site" ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`${idPrefix}-note`}
                        className="block text-xs font-medium text-ink-secondary"
                      >
                        补充说明（选填）
                      </label>
                      <span className="text-[11px] text-ink-muted tabular-nums">
                        {note.length}/500
                      </span>
                    </div>
                    <Textarea
                      id={`${idPrefix}-note`}
                      rows={2}
                      maxLength={500}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="如有其他细节、B 站相关链接或备注可写在这里（仅允许 B 站链接）"
                      className="min-h-16"
                    />
                  </div>
                ) : null}

                {/* 4. 轻量自愿署名（选填，可记住） */}
                <div className="rounded-control border border-line bg-surface-muted/35 px-3 py-2.5 space-y-2.5">
                  <button
                    type="button"
                    aria-expanded={submitterOpen}
                    onClick={() => setSubmitterOpen((prev) => !prev)}
                    className="w-full flex items-center justify-between gap-2 text-left cursor-pointer ui-focus-ring rounded-sm"
                  >
                    <span className="text-xs font-medium text-ink-secondary">
                      自愿署名（选填）
                      <span className="ml-1.5 font-normal text-ink-muted">
                        采纳后可记入关于页致谢名单
                      </span>
                    </span>
                    {submitterOpen ? (
                      <ChevronUp
                        className="size-3.5 shrink-0 text-ink-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronDown
                        className="size-3.5 shrink-0 text-ink-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                  </button>

                  {submitterOpen && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                      <div className="space-y-1">
                        <label
                          htmlFor={`${idPrefix}-sub-name`}
                          className="block text-[11px] text-ink-muted"
                        >
                          昵称 / 称呼
                        </label>
                        <Input
                          id={`${idPrefix}-sub-name`}
                          maxLength={80}
                          value={submitterName}
                          onChange={(e) => setSubmitterName(e.target.value)}
                          placeholder="例如：热心同好"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor={`${idPrefix}-sub-uid`}
                          className="block text-[11px] text-ink-muted"
                        >
                          B 站 UID（选填）
                        </label>
                        <Input
                          id={`${idPrefix}-sub-uid`}
                          maxLength={80}
                          value={submitterUid}
                          onChange={(e) => setSubmitterUid(e.target.value)}
                          placeholder="数字 UID 或空间链接"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* 5. 原地人机验证区（触发 403 CHALLENGE_REQUIRED 时展开，保留全部已填表单内容） */}
                {activeChallenge && (
                  <div className="rounded-control border border-status-warn-border bg-status-warn-soft/50 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-status-warn">
                        <ShieldCheck
                          className="size-4 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>请完成验证后重新提交</span>
                      </div>
                      {activeChallenge.turnstileSiteKey &&
                        activeChallenge.mathChallenge !== null &&
                        !useMathFallback && (
                          <button
                            type="button"
                            onClick={() => {
                              setUseMathFallback(true);
                              setTurnstileToken("");
                            }}
                            className="text-[11px] text-ink-secondary hover:text-ink underline underline-offset-2 cursor-pointer ui-focus-ring rounded-sm"
                          >
                            改用本地算术验证
                          </button>
                        )}
                    </div>

                    {activeChallenge.turnstileSiteKey &&
                    (!activeChallenge.mathChallenge || !useMathFallback) ? (
                      <TurnstileWidget
                        siteKey={activeChallenge.turnstileSiteKey}
                        theme={theme}
                        onToken={setTurnstileToken}
                        onError={handleTurnstileError}
                      />
                    ) : activeChallenge.mathChallenge !== null ? (
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="inline-flex h-8 items-center rounded-md border border-line bg-surface px-3 font-mono text-sm font-semibold text-ink tabular-nums">
                          {activeChallenge.mathChallenge.prompt}
                        </span>
                        <Input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          aria-label="算术验证答案"
                          value={challengeAnswer}
                          onChange={(e) => setChallengeAnswer(e.target.value)}
                          placeholder="输入结果"
                          className="w-28 font-mono tabular-nums"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={refreshingChallenge}
                          onClick={() => void handleRefreshMathChallenge()}
                        >
                          <RefreshCw
                            className={cn(
                              "size-3.5",
                              refreshingChallenge && "animate-spin",
                            )}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>换一题</span>
                        </Button>
                      </div>
                    ) : (
                      <p className="text-xs text-status-danger leading-relaxed">
                        {TURNSTILE_LOAD_ERROR_MESSAGE}
                      </p>
                    )}
                  </div>
                )}

                {/* 6. 错误提示 */}
                {submitError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-control border border-status-danger-border bg-status-danger-soft px-3 py-2 text-xs text-status-danger"
                  >
                    <AlertCircle
                      className="size-4 shrink-0 mt-0.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="leading-relaxed">{submitError}</span>
                  </div>
                )}
              </DialogBody>

              <DialogFooter className="justify-between">
                <span className="text-[11px] text-ink-muted hidden sm:inline">
                  提交后可在「我的反馈」追踪站长审核状态
                </span>
                <div className="flex items-center gap-2 ml-auto">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={submitting}
                    onClick={() => onOpenChange(false)}
                  >
                    取消
                  </Button>
                  <Button type="submit" size="sm" disabled={submitting}>
                    {submitting ? (
                      <Loader2
                        className="size-3.5 animate-spin"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <Send
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    <span>{submitting ? "提交中…" : "提交反馈"}</span>
                  </Button>
                </div>
              </DialogFooter>
            </form>
          )
        ) : (
          /* 「我的反馈」Tab */
          <DialogBody
            id={receiptsPanelId}
            role="tabpanel"
            aria-labelledby={receiptsTabId}
            className="space-y-4 [scrollbar-gutter:stable]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-ink-muted">
                本地保留最近 30 条反馈回执，与服务器同步最新审核结果。
              </p>
              {receipts.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={receiptsLoading}
                    onClick={() => void refreshReceiptsFromServer(receipts)}
                  >
                    <RefreshCw
                      className={cn(
                        "size-3.5",
                        receiptsLoading && "animate-spin",
                      )}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>刷新状态</span>
                  </Button>
                  {confirmClear ? (
                    <div className="inline-flex items-center gap-1">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={handleClearReceipts}
                      >
                        确认清空
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmClear(false)}
                      >
                        取消
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmClear(true)}
                      className="text-ink-muted hover:text-status-danger"
                    >
                      <Trash2
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>清空记录</span>
                    </Button>
                  )}
                </div>
              )}
            </div>

            {receiptsError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-control border border-status-danger-border bg-status-danger-soft px-3 py-2 text-xs text-status-danger"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle
                    className="size-4 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="truncate">{receiptsError}</span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void refreshReceiptsFromServer(receipts)}
                >
                  重试
                </Button>
              </div>
            )}

            {receipts.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <div className="mx-auto inline-flex size-10 items-center justify-center rounded-pill border border-line bg-surface-muted/60 text-ink-muted">
                  <History
                    className="size-4"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-ink">
                    暂无本地反馈记录
                  </p>
                  <p className="text-xs text-ink-muted max-w-sm mx-auto leading-relaxed">
                    提交过的纠错、补录播或站点建议会保存回执在当前浏览器，方便随时回来查看处理进展。
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setActiveTab("submit")}
                >
                  去提交反馈
                </Button>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {receipts.map((localItem) => {
                  const serverItem = receiptStatusMap[localItem.id];
                  const typeLabel =
                    SUGGESTION_TYPE_LABEL[
                      serverItem?.type ?? localItem.type
                    ] ?? "反馈";
                  const contextText =
                    serverItem?.contextLabel ?? localItem.contextLabel;
                  const summaryText =
                    serverItem?.summaryPreview ?? localItem.summaryPreview;
                  const createdAtText = formatReceiptTime(
                    serverItem?.createdAt ?? localItem.createdAt,
                  );
                  const statusMeta = serverItem
                    ? SUGGESTION_STATUS_META[serverItem.status]
                    : null;

                  return (
                    <li
                      key={localItem.id}
                      className="rounded-control border border-line bg-surface p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <Badge variant="outline">{typeLabel}</Badge>
                          {receiptsLoading && !serverItem ? (
                            <Skeleton className="h-5 w-14 rounded-md" />
                          ) : statusMeta ? (
                            <Badge variant={statusMeta.variant}>
                              {statusMeta.label}
                            </Badge>
                          ) : (
                            <Badge variant="default">本地已存</Badge>
                          )}
                          {serverItem && serverItem.reportCount > 1 && (
                            <span className="text-[11px] text-ink-muted tabular-nums">
                              {serverItem.reportCount} 人同报
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] text-ink-muted tabular-nums">
                            {createdAtText}
                          </span>
                          <button
                            type="button"
                            aria-label="移除该条本地记录"
                            title="移除该条本地记录"
                            onClick={() => handleRemoveReceipt(localItem.id)}
                            className="inline-flex size-6 items-center justify-center rounded-sm text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer transition-colors ui-focus-ring"
                          >
                            <X
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs text-ink-muted truncate">
                          {contextText}
                        </p>
                        <p className="text-sm text-ink leading-snug break-words">
                          {summaryText}
                        </p>
                      </div>

                      {serverItem?.reviewNote && (
                        <div className="rounded-sm border border-line bg-surface-muted/50 px-2.5 py-1.5 text-xs text-ink-secondary leading-relaxed">
                          <span className="font-medium text-ink">
                            站长回复：
                          </span>
                          <span>{serverItem.reviewNote}</span>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </DialogBody>
        )}
      </DialogContent>
    </Dialog>
  );
}
