import { CLIPS_ENABLED } from "@/shared/features";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  ExternalLink,
  Film,
  Flame,
  Gamepad2,
  ListOrdered,
  Loader2,
  MessageSquare,
  MessageSquareText,
  PenLine,
  PlaySquare,
  PlusCircle,
  RotateCcw,
  Search,
  Trash2,
  TrendingUp,
  User,
  X,
  XCircle,
} from "lucide-react";
import { siteConfig } from "@/config/site.config";
import {
  buildBilibiliSpaceUrl,
  buildBilibiliUrl,
  normalizeBvid,
} from "@/shared/bilibili";
import { parseTimelineText } from "@/shared/timelineParser";
import {
  SUGGESTION_TYPE_VALUES,
  type AdminSuggestionDto,
  type AdminSuggestionReviewResponse,
  type AdminSuggestionStatusCounts,
  type SuggestionStatus,
  type SuggestionTopic,
  type SuggestionType,
} from "@/shared/types";
import {
  AdminApiError,
  deleteAdminSuggestion,
  listAdminSuggestions,
  reviewAdminSuggestion,
} from "@/web/api/admin";
import { AdminConfirmDialog, AdminStateView } from "@/web/components/admin";
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Switch,
  Textarea,
  toast,
  type BadgeProps,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  extractErrorMessage,
  formatBeijingDateTime,
  getWorkCategoryLabel,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

const PAGE_SIZE = 25;
const MAX_SEARCH_LENGTH = 200;

type PaginationItem = number | "ellipsis-left" | "ellipsis-right";

function buildPaginationItems(
  currentPage: number,
  totalPages: number,
): PaginationItem[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }
  if (currentPage <= 4) {
    return [1, 2, 3, 4, 5, "ellipsis-right", totalPages];
  }
  if (currentPage >= totalPages - 3) {
    return [
      1,
      "ellipsis-left",
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  }
  return [
    1,
    "ellipsis-left",
    currentPage - 1,
    currentPage,
    currentPage + 1,
    "ellipsis-right",
    totalPages,
  ];
}

interface OverwriteDetailRow {
  label: string;
  value: string;
}

function formatOverwriteDetails(raw: unknown): OverwriteDetailRow[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const details = raw as Record<string, unknown>;
  const rows: OverwriteDetailRow[] = [];

  if ("existingAuthor" in details || "existingCount" in details) {
    const author =
      typeof details.existingAuthor === "string" && details.existingAuthor.trim()
        ? details.existingAuthor.trim()
        : "未署名作者";
    rows.push({ label: "现有目录作者", value: author });
    if (typeof details.existingCount === "number") {
      rows.push({
        label: "现有落点条数",
        value: `${details.existingCount} 条时间戳`,
      });
    }
  }

  if (typeof details.currentEpisode === "number") {
    rows.push({
      label: "作品当前进度",
      value: `第 ${details.currentEpisode} 集`,
    });
  }
  if (typeof details.progressSummary === "string" && details.progressSummary.trim()) {
    rows.push({
      label: "作品进度摘要",
      value: details.progressSummary.trim(),
    });
  }
  if (typeof details.episodeEnd === "number") {
    rows.push({
      label: "本场推进集数",
      value: `第 ${details.episodeEnd} 集`,
    });
  }
  if (typeof details.progressNote === "string" && details.progressNote.trim()) {
    rows.push({
      label: "本场进度备注",
      value: details.progressNote.trim(),
    });
  }

  return rows;
}

const STATUS_TABS: readonly { value: SuggestionStatus; label: string }[] = [
  { value: "pending", label: "待处理" },
  { value: "approved", label: "已采纳" },
  { value: "rejected", label: "已驳回" },
];

const EMPTY_STATUS_COUNTS: AdminSuggestionStatusCounts = {
  pending: 0,
  approved: 0,
  rejected: 0,
};

const SUGGESTION_TYPE_META: Record<
  SuggestionType,
  { label: string; variant: BadgeVariant }
> = {
  report_broken: { label: "失效上报", variant: "destructive" },
  add_source: { label: "补充片源", variant: "accent" },
  progress_update: { label: "进度与目录", variant: "success" },
  correction: { label: "信息纠错", variant: "warn" },
  site_feedback: { label: "站点建议", variant: "default" },
};

const SITE_FEEDBACK_TOPIC_LABEL: Record<SuggestionTopic, string> = {
  missing_stream: "漏场提醒",
  bug: "页面问题",
  feature_request: "功能建议",
  other: "其他",
};

const QUICK_REPLY_PRESETS: Record<"approve" | "reject", readonly string[]> = {
  approve: [
    "已采纳并更新，感谢反馈！",
    "已标记失效，感谢提醒！",
    "感谢补充，已收录处理！",
  ],
  reject: [
    "暂不符合收录条件",
    "已有更完整替代源",
    "信息有误或暂无对应场次",
  ],
};

function renderTypeIcon(type: SuggestionType) {
  switch (type) {
    case "report_broken":
      return <AlertTriangle className="size-3" strokeWidth={1.75} aria-hidden="true" />;
    case "add_source":
      return <PlusCircle className="size-3" strokeWidth={1.75} aria-hidden="true" />;
    case "progress_update":
      return <TrendingUp className="size-3" strokeWidth={1.75} aria-hidden="true" />;
    case "correction":
      return <PenLine className="size-3" strokeWidth={1.75} aria-hidden="true" />;
    case "site_feedback":
      return <MessageSquare className="size-3" strokeWidth={1.75} aria-hidden="true" />;
  }
}

function getTargetKindLabel(targetKind?: "stream_video" | "clip", fallback = "视频源"): string {
  if (targetKind === "clip") return "切片";
  if (targetKind === "stream_video") return "录播";
  return fallback;
}

function isAutoApplicableType(type: SuggestionType): boolean {
  return (
    type === "report_broken" ||
    type === "add_source" ||
    type === "progress_update"
  );
}

function getAutoApplyMeta(item: AdminSuggestionDto): {
  label: string;
  description: string;
} {
  switch (item.type) {
    case "report_broken":
      return {
        label: "自动标为失效",
        description: `开启后将直接把对应${CLIPS_ENABLED ? "录播或切片" : getTargetKindLabel(item.payload.targetKind)}在档案库中标为「已失效」；关闭则仅采纳留档由人工稍后处理。`,
      };
    case "add_source":
      return {
        label: "自动拉取 BV 挂载",
        description: "开启后将自动请求 B 站稿件元数据并挂载到目标场次或作品；关闭则仅采纳留档由人工稍后处理。",
      };
    case "progress_update":
      if (item.payload.mode === "chapter_notes") {
        return {
          label: "自动写入课代表目录",
          description: "开启后将自动解析时间轴并写入目标录播的课代表目录；关闭则仅采纳留档由人工稍后处理。",
        };
      }
      return {
        label: "自动写入进度更新",
        description: "开启后将自动更新目标作品或场次关联的观看 / 游玩进度；关闭则仅采纳留档由人工稍后处理。",
      };
    default:
      return {
        label: "自动应用修改",
        description: "采纳后自动同步修改到档案库。",
      };
  }
}

function hasValidSubmitter(item: AdminSuggestionDto): boolean {
  const submitter = item.payload.submitter;
  return Boolean(submitter?.name?.trim() || submitter?.uid?.trim());
}

function getDefaultContributorRole(item: AdminSuggestionDto): string {
  const presets = siteConfig.contributorRolePresets as readonly string[];
  if (
    item.type === "progress_update" &&
    item.payload.mode === "chapter_notes" &&
    presets.includes("课代表")
  ) {
    return "课代表";
  }
  return presets.includes("资料提供") ? "资料提供" : presets[0] ?? "资料提供";
}

function buildCompactSummary(item: AdminSuggestionDto): string {
  const { payload } = item;
  switch (item.type) {
    case "report_broken":
      return `上报${getTargetKindLabel(payload.targetKind)}失效：${payload.bvid ?? "未填 BV 号"}`;
    case "add_source":
      return `补充${getTargetKindLabel(payload.targetKind, "录播")}：${payload.bvid ?? "未填 BV 号"}`;
    case "progress_update":
      if (payload.mode === "chapter_notes") {
        const parsed = payload.timelineText
          ? parseTimelineText(payload.timelineText).items.length
          : 0;
        return `课代表目录：${payload.bvid ?? "录播"}${parsed > 0 ? `（${parsed} 条时间戳）` : ""}`;
      }
      return (
        payload.progressSummary ??
        payload.progressNote ??
        (payload.currentEpisode != null || payload.episodeEnd != null
          ? `进度更新至第 ${payload.currentEpisode ?? payload.episodeEnd} 集`
          : "进度更新")
      );
    case "correction":
      return `${payload.field ? `${payload.field}：` : ""}${payload.suggestedValue ?? "信息纠错"}`;
    case "site_feedback": {
      const topic = payload.topic
        ? SITE_FEEDBACK_TOPIC_LABEL[payload.topic]
        : "站点反馈";
      return `${topic}：${payload.summary ?? "无正文"}`;
    }
  }
}

function BvidPreviewLink({ bvid }: { bvid?: string }) {
  if (!bvid?.trim()) {
    return <span className="text-xs text-ink-muted">未提供 BV 号</span>;
  }
  const normalized = normalizeBvid(bvid);
  if (!normalized) {
    return (
      <span className="font-mono text-xs text-ink-secondary">{bvid}</span>
    );
  }
  return (
    <a
      href={buildBilibiliUrl(normalized)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-muted/70 px-2 py-0.5 font-mono text-xs text-ink hover:border-line-strong hover:bg-surface-muted transition-colors"
    >
      <PlaySquare className="size-3 text-ink-secondary shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span>{normalized}</span>
      <ExternalLink className="size-3 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
    </a>
  );
}

function TimelinePreviewBlock({ timelineText }: { timelineText: string }) {
  const [expanded, setExpanded] = useState(false);

  const lines = useMemo(() => timelineText.split(/\r?\n/), [timelineText]);
  const parsedCount = useMemo(
    () => parseTimelineText(timelineText).items.length,
    [timelineText],
  );
  const isCollapsible = lines.length > 4 || timelineText.length > 220;
  const displayContent =
    isCollapsible && !expanded ? `${lines.slice(0, 4).join("\n")}\n...` : timelineText;

  return (
    <div className="space-y-1.5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs text-ink-secondary">
          <ListOrdered className="size-3.5 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>
            时间轴文本（{lines.length} 行
            {parsedCount > 0 ? ` · 可识别 ${parsedCount} 条落点` : ""}）
          </span>
        </span>
        {isCollapsible ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExpanded((prev) => !prev)}
            className="h-6 px-2 text-xs text-ink-secondary hover:text-ink"
          >
            {expanded ? (
              <>
                <ChevronUp className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                收起预览
              </>
            ) : (
              <>
                <ChevronDown className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                展开全部
              </>
            )}
          </Button>
        ) : null}
      </div>
      <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-line bg-surface-muted/60 px-3 py-2 font-mono text-xs leading-relaxed text-ink">
        {displayContent}
      </pre>
    </div>
  );
}

function isSafePageUrl(url?: string): url is string {
  if (!url) return false;
  if (/^\/(?!\/)/.test(url)) return true;
  return /^https?:\/\//i.test(url);
}

export interface SuggestionsInboxPanelState {
  statusTab: SuggestionStatus;
  statusCounts: AdminSuggestionStatusCounts;
  total: number;
  loading: boolean;
  hasFilters: boolean;
}

export interface SuggestionsInboxPanelHandle {
  refresh: () => void;
  resetFilters: () => void;
}

export interface SuggestionsInboxPanelProps {
  onStatusCountsChange?: (counts: AdminSuggestionStatusCounts) => void;
  onSuggestionApplied?: (result: AdminSuggestionReviewResponse) => void | Promise<void>;
  onTotalChange?: (info: { total: number; loading: boolean }) => void;
  onStateChange?: (state: SuggestionsInboxPanelState) => void;
  showResetFilterButton?: boolean;
}

export const SuggestionsInboxPanel = forwardRef<
  SuggestionsInboxPanelHandle,
  SuggestionsInboxPanelProps
>(function SuggestionsInboxPanel(
  {
    onStatusCountsChange,
    onSuggestionApplied,
    onTotalChange,
    onStateChange,
    showResetFilterButton = true,
  },
  ref,
) {
  const [statusTab, setStatusTab] = useState<SuggestionStatus>("pending");
  const [typeFilter, setTypeFilter] = useState<SuggestionType | "">("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<AdminSuggestionDto[]>([]);
  const [total, setTotal] = useState(0);
  const [statusCounts, setStatusCounts] =
    useState<AdminSuggestionStatusCounts>(EMPTY_STATUS_COUNTS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 审核弹窗状态
  const [reviewModal, setReviewModal] = useState<{
    item: AdminSuggestionDto;
    decision: "approve" | "reject";
  } | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [applyAutomatically, setApplyAutomatically] = useState(true);
  const [addToContributors, setAddToContributors] = useState(false);
  const [contributorRole, setContributorRole] = useState<string>(
    siteConfig.contributorRolePresets[1] ?? siteConfig.contributorRolePresets[0],
  );
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [overwriteConfirm, setOverwriteConfirm] = useState<{
    message: string;
    details: OverwriteDetailRow[];
  } | null>(null);

  // 删除确认弹窗
  const [deleteTarget, setDeleteTarget] = useState<AdminSuggestionDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const hasFilters = Boolean(typeFilter || searchInput.trim());

  useEffect(() => {
    const trimmed = searchInput.trim().slice(0, MAX_SEARCH_LENGTH);
    if (trimmed === debouncedQuery) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedQuery]);

  const loadSuggestions = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setLoadError(null);
    onTotalChange?.({ total: 0, loading: true });

    try {
      const normalizedQuery = debouncedQuery.slice(0, MAX_SEARCH_LENGTH);
      const res = await listAdminSuggestions(
        {
          status: statusTab,
          type: typeFilter || undefined,
          q: normalizedQuery || undefined,
          page,
          pageSize: PAGE_SIZE,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;

      if (res.items.length === 0 && res.total > 0 && page > 1) {
        const lastPage = Math.max(1, Math.ceil(res.total / PAGE_SIZE));
        if (lastPage !== page) {
          setPage(lastPage);
          return;
        }
      }

      setItems(res.items);
      setTotal(res.total);
      setStatusCounts(res.statusCounts);
      if (res.page !== page) {
        setPage(res.page);
      }
      onStatusCountsChange?.(res.statusCounts);
      onTotalChange?.({ total: res.total, loading: false });
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
      onTotalChange?.({ total: 0, loading: false });
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [
    statusTab,
    typeFilter,
    debouncedQuery,
    page,
    onStatusCountsChange,
    onTotalChange,
  ]);

  useEffect(() => {
    void loadSuggestions();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadSuggestions]);

  useEffect(() => {
    onStateChange?.({
      statusTab,
      statusCounts,
      total,
      loading,
      hasFilters,
    });
  }, [statusTab, statusCounts, total, loading, hasFilters, onStateChange]);

  const handleResetFilters = useCallback(() => {
    setTypeFilter("");
    setSearchInput("");
    setDebouncedQuery("");
    setPage(1);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      refresh: () => {
        void loadSuggestions();
      },
      resetFilters: handleResetFilters,
    }),
    [loadSuggestions, handleResetFilters],
  );

  const openReviewModal = (
    item: AdminSuggestionDto,
    decision: "approve" | "reject",
  ) => {
    setReviewModal({ item, decision });
    setReviewNote("");
    setApplyAutomatically(true);
    setAddToContributors(false);
    setOverwriteConfirm(null);
    setContributorRole(getDefaultContributorRole(item));
  };

  const closeReviewModal = () => {
    if (reviewSubmitting) return;
    setReviewModal(null);
    setOverwriteConfirm(null);
  };

  const submitReview = async (overwriteExisting: boolean) => {
    if (!reviewModal || reviewSubmitting) return;

    const { item, decision } = reviewModal;
    const isApprove = decision === "approve";
    const canAutoApply = isApprove && isAutoApplicableType(item.type);
    const canCredit = isApprove && hasValidSubmitter(item);

    setReviewSubmitting(true);
    if (!overwriteExisting) {
      setOverwriteConfirm(null);
    }

    try {
      const res = await reviewAdminSuggestion(item.id, {
        decision,
        reviewNote: reviewNote.trim() || null,
        applyAutomatically: canAutoApply ? applyAutomatically : undefined,
        overwriteExisting:
          canAutoApply && applyAutomatically && overwriteExisting
            ? true
            : undefined,
        addToContributors: canCredit ? addToContributors : undefined,
        contributorRole:
          canCredit && addToContributors ? contributorRole : undefined,
      });

      setReviewModal(null);
      setOverwriteConfirm(null);

      if (isApprove) {
        if (res.appliedSummary && res.contributor) {
          toast.success(
            `已采纳：${res.appliedSummary}，并已列入致谢「${res.contributor.name}」`,
          );
        } else if (res.appliedSummary) {
          toast.success(`已采纳：${res.appliedSummary}`);
        } else if (res.contributor) {
          toast.success(`已采纳，并已列入致谢「${res.contributor.name}」`);
        } else {
          toast.success("已采纳该粉丝反馈");
        }
      } else {
        toast.success("已驳回该粉丝反馈");
      }

      await loadSuggestions();
      if (res.appliedSummary) {
        await onSuggestionApplied?.(res);
      }
    } catch (err) {
      if (
        err instanceof AdminApiError &&
        err.status === 409 &&
        err.code === "OVERWRITE_CONFIRM_REQUIRED"
      ) {
        setOverwriteConfirm({
          message: err.message,
          details: formatOverwriteDetails(err.details),
        });
        return;
      }
      toast.error(extractErrorMessage(err));
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleSubmitReview = (e: FormEvent) => {
    e.preventDefault();
    void submitReview(false);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteAdminSuggestion(deleteTarget.id);
      setDeleteTarget(null);
      toast.success("已删除该条粉丝反馈");
      await loadSuggestions();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const renderSuggestionDetails = (item: AdminSuggestionDto) => {
    const { payload } = item;

    switch (item.type) {
      case "report_broken":
        return (
          <div className="space-y-1.5 text-[13px] text-ink">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">
                目标类型：{getTargetKindLabel(payload.targetKind)}
              </Badge>
              <BvidPreviewLink bvid={payload.bvid} />
            </div>
            {payload.note ? (
              <p className="text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap break-words">
                补充说明：{payload.note}
              </p>
            ) : null}
          </div>
        );

      case "add_source":
        return (
          <div className="space-y-1.5 text-[13px] text-ink">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">
                目标类型：{getTargetKindLabel(payload.targetKind, "录播（默认）")}
              </Badge>
              <BvidPreviewLink bvid={payload.bvid} />
            </div>
            {payload.note ? (
              <p className="text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap break-words">
                说明：{payload.note}
              </p>
            ) : null}
          </div>
        );

      case "progress_update":
        if (payload.mode === "chapter_notes") {
          return (
            <div className="space-y-2 text-[13px] text-ink min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="accent">课代表目录</Badge>
                <BvidPreviewLink bvid={payload.bvid} />
              </div>
              {payload.timelineText ? (
                <TimelinePreviewBlock timelineText={payload.timelineText} />
              ) : null}
              {payload.note ? (
                <p className="text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap break-words">
                  备注：{payload.note}
                </p>
              ) : null}
            </div>
          );
        }
        return (
          <div className="space-y-1.5 text-[13px] text-ink">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">进度更新</Badge>
              {payload.currentEpisode !== undefined ? (
                <Badge variant="accent" className="font-mono tabular-nums">
                  作品总进度：第 {payload.currentEpisode} 集
                </Badge>
              ) : null}
              {payload.episodeEnd !== undefined ? (
                <Badge variant="success" className="font-mono tabular-nums">
                  本场推进至：第 {payload.episodeEnd} 集
                </Badge>
              ) : null}
              {payload.progressSummary ? (
                <Badge variant="accent">{payload.progressSummary}</Badge>
              ) : null}
            </div>
            {payload.progressNote ? (
              <p className="text-xs leading-relaxed text-ink whitespace-pre-wrap break-words">
                本场进度备注：{payload.progressNote}
              </p>
            ) : null}
            {payload.note ? (
              <p className="text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap break-words">
                补充说明：{payload.note}
              </p>
            ) : null}
          </div>
        );

      case "correction":
        return (
          <div className="space-y-1.5 text-[13px] text-ink">
            <div className="flex flex-wrap items-center gap-2">
              {payload.field ? (
                <Badge variant="outline">字段：{payload.field}</Badge>
              ) : null}
              <span className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-muted/70 px-2.5 py-1 text-xs font-medium text-ink">
                <span className="text-ink-muted">建议改为：</span>
                <span className="break-all">{payload.suggestedValue ?? "—"}</span>
              </span>
            </div>
            {payload.reason ? (
              <p className="text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap break-words">
                原因：{payload.reason}
              </p>
            ) : null}
            {payload.note ? (
              <p className="text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap break-words">
                补充说明：{payload.note}
              </p>
            ) : null}
          </div>
        );

      case "site_feedback": {
        const topicLabel = payload.topic
          ? SITE_FEEDBACK_TOPIC_LABEL[payload.topic]
          : "站点反馈";
        return (
          <div className="space-y-1.5 text-[13px] text-ink">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={payload.topic === "missing_stream" ? "warn" : "outline"}>
                主题：{topicLabel}
              </Badge>
              {payload.streamDate ? (
                <Badge variant="outline" className="font-mono tabular-nums">
                  <Calendar className="size-3" strokeWidth={1.75} aria-hidden="true" />
                  漏场日期：{payload.streamDate}
                </Badge>
              ) : null}
            </div>
            {payload.summary ? (
              <p className="text-[13px] leading-relaxed text-ink whitespace-pre-wrap break-words">
                {payload.summary}
              </p>
            ) : null}
            {payload.note ? (
              <p className="text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap break-words">
                补充说明：{payload.note}
              </p>
            ) : null}
          </div>
        );
      }
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const paginationItems = useMemo(
    () => buildPaginationItems(page, totalPages),
    [page, totalPages],
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, nextPage));
      if (clamped === page) return;
      setPage(clamped);
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    [page, totalPages],
  );

  return (
    <div className="space-y-4 min-w-0">
      {/* 筛选栏 */}
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        {/* 状态分段切换 */}
        <div
          role="tablist"
          aria-label="按审核状态筛选粉丝反馈"
          className="inline-flex h-8 items-center rounded-lg border border-line bg-surface-muted/70 p-0.5 max-w-full overflow-x-auto shrink-0"
        >
          {STATUS_TABS.map((tab) => {
            const active = statusTab === tab.value;
            const count = statusCounts[tab.value];
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  if (statusTab !== tab.value) {
                    setStatusTab(tab.value);
                    setPage(1);
                  }
                }}
                className={cn(
                  "inline-flex h-full items-center gap-1.5 rounded-md px-3 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-[background-color,color,box-shadow] duration-150",
                  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                  active
                    ? "bg-surface text-ink font-semibold shadow-card"
                    : "text-ink-secondary hover:text-ink font-medium",
                )}
              >
                <span>{tab.label}</span>
                {count > 0 ? (
                  <span
                    className={cn(
                      "inline-flex items-center justify-center rounded-full px-1.5 min-w-[18px] h-[17px] text-[11px] font-mono tabular-nums leading-none",
                      tab.value === "pending"
                        ? active
                          ? "bg-accent text-accent-ink font-semibold"
                          : "bg-status-warn-soft text-status-warn font-semibold"
                        : active
                          ? "bg-surface-muted text-ink-secondary"
                          : "text-ink-muted",
                    )}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* 关键词搜索 */}
        <div className="relative w-full sm:w-64 xl:w-72 shrink-0">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="搜索反馈内容、BV 号、作品或场次"
            value={searchInput}
            maxLength={MAX_SEARCH_LENGTH}
            onChange={(e) =>
              setSearchInput(e.target.value.slice(0, MAX_SEARCH_LENGTH))
            }
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const trimmed = searchInput.trim().slice(0, MAX_SEARCH_LENGTH);
                if (trimmed !== debouncedQuery) {
                  setDebouncedQuery(trimmed);
                  setPage(1);
                }
              }
            }}
            placeholder="搜索 BV 号、作品、场次或内容..."
            className="flex h-8 w-full rounded-md border border-transparent bg-surface-muted/75 pl-8 pr-7 text-base sm:text-[13px] text-ink placeholder:text-ink-muted transition-[background-color,border-color] duration-150 hover:bg-surface-muted focus:border-line-strong focus:bg-surface focus:outline-none"
          />
          {searchInput ? (
            <button
              type="button"
              aria-label="清空搜索词"
              onClick={() => {
                setSearchInput("");
                if (debouncedQuery !== "") {
                  setDebouncedQuery("");
                  setPage(1);
                }
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded-md text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* 类型下拉筛选 */}
        <div className="w-36 sm:w-40 shrink-0">
          <Select
            value={typeFilter || "all"}
            onValueChange={(val) => {
              const nextVal = val === "all" ? "" : (val as SuggestionType);
              if (nextVal !== typeFilter) {
                setTypeFilter(nextVal);
                setPage(1);
              }
            }}
          >
            <SelectTrigger
              aria-label="按反馈类型筛选"
              className="h-8 border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部类型</SelectItem>
              {SUGGESTION_TYPE_VALUES.map((typeValue) => (
                <SelectItem key={typeValue} value={typeValue}>
                  {SUGGESTION_TYPE_META[typeValue].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* 清空筛选按钮 */}
        {showResetFilterButton && hasFilters ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleResetFilters}
            className="text-ink-secondary hover:text-status-danger"
          >
            <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            清空筛选
          </Button>
        ) : null}
      </div>

      {/* 工单列表主体 */}
      <section className="min-w-0 space-y-3">
        {loading ? (
          <div className="space-y-2.5 min-w-0">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                aria-hidden="true"
                className="rounded-lg border border-line bg-surface p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-5 w-20 rounded-md" />
                    <Skeleton className="h-5 w-24 rounded-md" />
                  </div>
                  <Skeleton className="h-4 w-32" />
                </div>
                <Skeleton className="h-4 w-3/4 max-w-[420px]" />
                <div className="flex items-center justify-between gap-2 pt-1">
                  <Skeleton className="h-4 w-28" />
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-7 w-20 rounded-md" />
                    <Skeleton className="h-7 w-14 rounded-md" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <AdminStateView
            variant="error"
            message={loadError}
            onRetry={() => void loadSuggestions()}
          />
        ) : items.length === 0 ? (
          <AdminStateView
            variant="empty"
            message={
              hasFilters
                ? `「${STATUS_TABS.find((t) => t.value === statusTab)?.label}」下暂无匹配当前筛选条件的粉丝反馈。`
                : statusTab === "pending"
                  ? "暂无待处理的粉丝反馈。"
                  : statusTab === "approved"
                    ? "暂无已采纳的粉丝反馈记录。"
                    : "暂无已驳回的粉丝反馈记录。"
            }
            action={
              hasFilters ? (
                <Button variant="outline" size="sm" onClick={handleResetFilters}>
                  清空筛选
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-2.5 min-w-0">
            {items.map((item) => {
              const typeMeta = SUGGESTION_TYPE_META[item.type];
              const submitter = item.payload.submitter;
              const submitterDisplay =
                submitter?.name?.trim() ||
                (submitter?.uid ? `B 站用户 ${submitter.uid}` : null);
              const isHighPriority = item.reportCount > 1;

              return (
                <article
                  key={item.id}
                  className={cn(
                    "rounded-lg border bg-surface p-3.5 sm:p-4 space-y-3 min-w-0 transition-colors",
                    isHighPriority && item.status === "pending"
                      ? "border-status-warn-border"
                      : "border-line",
                  )}
                >
                  {/* 顶部：类型徽标 + 附议计数 + 提交时间 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <Badge variant={typeMeta.variant}>
                        {renderTypeIcon(item.type)}
                        <span>{typeMeta.label}</span>
                      </Badge>

                      {item.status === "approved" ? (
                        <Badge variant="success">
                          <Check className="size-3" strokeWidth={2} aria-hidden="true" />
                          已采纳
                        </Badge>
                      ) : item.status === "rejected" ? (
                        <Badge variant="outline">
                          <XCircle className="size-3" strokeWidth={1.75} aria-hidden="true" />
                          已驳回
                        </Badge>
                      ) : null}

                      {isHighPriority ? (
                        <Badge
                          variant={item.reportCount >= 3 ? "destructive" : "warn"}
                          className="font-mono tabular-nums font-semibold"
                        >
                          <Flame className="size-3" strokeWidth={1.75} aria-hidden="true" />
                          <span>×{item.reportCount} 人反馈</span>
                        </Badge>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1" title="提交时间（北京时间）">
                        <Clock className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>{formatBeijingDateTime(item.createdAt)}</span>
                      </span>
                      {item.status !== "pending" && item.updatedAt !== item.createdAt ? (
                        <span>审核于 {formatBeijingDateTime(item.updatedAt)}</span>
                      ) : null}
                    </div>
                  </div>

                  {/* 关联上下文标签：作品 / 场次 / 来源页 */}
                  {item.targetWorkTitle ||
                  item.targetStreamTitle ||
                  item.targetStreamDate ||
                  isSafePageUrl(item.payload.pageUrl) ? (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {item.targetWorkTitle ? (
                        item.targetWorkSlug ? (
                          <a
                            href={`/works/${encodeURIComponent(item.targetWorkSlug)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="在新标签页查看前台作品详情"
                            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-muted/60 px-2 py-0.5 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted transition-colors"
                          >
                            {item.targetWorkCategory === "game" ? (
                              <Gamepad2 className="size-3 text-ink-secondary shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            ) : (
                              <Film className="size-3 text-ink-secondary shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            )}
                            <span className="truncate max-w-[240px]">{item.targetWorkTitle}</span>
                            {item.targetWorkCategory ? (
                              <span className="text-ink-muted">
                                · {getWorkCategoryLabel(item.targetWorkCategory)}
                              </span>
                            ) : null}
                            <ExternalLink className="size-3 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          </a>
                        ) : (
                          <Badge variant="outline">
                            {item.targetWorkCategory === "game" ? (
                              <Gamepad2 className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            ) : (
                              <Film className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            )}
                            <span>{item.targetWorkTitle}</span>
                          </Badge>
                        )
                      ) : null}

                      {item.targetStreamTitle || item.targetStreamDate ? (
                        item.targetStreamId ? (
                          <a
                            href={`/streams?stream=${encodeURIComponent(item.targetStreamId)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="在新标签页查看前台直播场次"
                            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-muted/60 px-2 py-0.5 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted transition-colors"
                          >
                            <Calendar className="size-3 text-ink-secondary shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            {item.targetStreamDate ? (
                              <span className="font-mono tabular-nums text-ink-secondary">
                                {item.targetStreamDate}
                              </span>
                            ) : null}
                            {item.targetStreamTitle ? (
                              <span className="truncate max-w-[260px]">
                                {item.targetStreamTitle}
                              </span>
                            ) : null}
                            <ExternalLink className="size-3 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          </a>
                        ) : (
                          <Badge variant="outline">
                            <Calendar className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            <span>
                              {[item.targetStreamDate, item.targetStreamTitle]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </Badge>
                        )
                      ) : null}

                      {!item.targetWorkTitle &&
                      !item.targetStreamTitle &&
                      isSafePageUrl(item.payload.pageUrl) ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-muted/50 px-2 py-0.5 text-[11px] text-ink-muted">
                          来源页面：{item.payload.pageUrl}
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  {/* 结构化详情 */}
                  <div className="min-w-0">{renderSuggestionDetails(item)}</div>

                  {/* 已审核回复 */}
                  {item.status !== "pending" && item.reviewNote ? (
                    <div className="flex items-start gap-2 rounded-md border border-line bg-surface-muted/50 px-3 py-2 text-xs text-ink-secondary">
                      <MessageSquareText
                        className="size-3.5 text-ink-muted shrink-0 mt-0.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 leading-relaxed whitespace-pre-wrap break-words">
                        <span className="font-medium text-ink">处理回复：</span>
                        {item.reviewNote}
                      </div>
                    </div>
                  ) : null}

                  {/* 底部：提交者署名 + 操作按钮 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-line/70">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary min-w-0">
                      {submitterDisplay ? (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-surface-muted/70 px-2 py-0.5 text-xs text-ink">
                          <User className="size-3 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>{submitterDisplay}</span>
                        </span>
                      ) : (
                        <span className="text-xs text-ink-muted">匿名反馈</span>
                      )}

                      {submitter?.uid ? (
                        <a
                          href={buildBilibiliSpaceUrl(submitter.uid)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-xs text-ink-secondary hover:text-ink transition-colors"
                        >
                          <span>UID {submitter.uid}</span>
                          <ExternalLink className="size-3 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {item.status === "pending" ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => openReviewModal(item, "approve")}
                          >
                            <Check className="size-3.5" strokeWidth={2} aria-hidden="true" />
                            采纳处理
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openReviewModal(item, "reject")}
                          >
                            <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                            驳回
                          </Button>
                        </>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label="删除反馈"
                        onClick={() => setDeleteTarget(item)}
                        className="text-ink-secondary hover:text-status-danger"
                      >
                        <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                        删除
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* 紧凑分页栏（多页时渲染） */}
        {!loading && !loadError && items.length > 0 && totalPages > 1 ? (
          <nav
            aria-label="粉丝反馈分页"
            className="flex flex-wrap items-center justify-between gap-2 px-0.5 pt-1"
          >
            <span className="font-mono tabular-nums text-xs text-ink-muted">
              第 {page} / {totalPages} 页 · 共 {total} 条
            </span>

            <div className="inline-flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => handlePageChange(page - 1)}
              >
                <ChevronLeft
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                上一页
              </Button>

              <div className="hidden sm:inline-flex items-center gap-1">
                {paginationItems.map((pItem) =>
                  typeof pItem === "number" ? (
                    <Button
                      key={pItem}
                      type="button"
                      variant={pItem === page ? "default" : "outline"}
                      size="sm"
                      aria-current={pItem === page ? "page" : undefined}
                      aria-label={`第 ${pItem} 页`}
                      disabled={loading}
                      onClick={() => handlePageChange(pItem)}
                      className="min-w-7 px-2 font-mono tabular-nums"
                    >
                      {pItem}
                    </Button>
                  ) : (
                    <span
                      key={pItem}
                      aria-hidden="true"
                      className="inline-flex h-7 min-w-6 items-center justify-center px-1 font-mono text-xs text-ink-muted select-none"
                    >
                      ...
                    </span>
                  ),
                )}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages || loading}
                onClick={() => handlePageChange(page + 1)}
              >
                下一页
                <ChevronRight
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </Button>
            </div>
          </nav>
        ) : null}
      </section>

      {/* 审核弹窗 */}
      <Dialog
        open={Boolean(reviewModal)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeReviewModal();
        }}
      >
        <DialogContent size="lg" closeLabel="关闭审核弹窗">
          <DialogHeader>
            <DialogTitle>
              {reviewModal?.decision === "approve"
                ? "采纳并处理粉丝反馈"
                : "驳回粉丝反馈"}
            </DialogTitle>
            <DialogDescription>
              {reviewModal?.decision === "approve"
                ? "可填写给反馈者的公开回执说明，并确认是否自动写入档案库或加入贡献者致谢。"
                : "填写驳回原因后，粉丝可通过本地回执凭证查看处理结果。"}
            </DialogDescription>
          </DialogHeader>

          {reviewModal ? (
            <form onSubmit={handleSubmitReview} className="flex flex-col min-h-0">
              <DialogBody className="space-y-4">
                {/* 工单核心摘要 */}
                <div className="rounded-lg border border-line bg-surface-muted/50 p-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={SUGGESTION_TYPE_META[reviewModal.item.type].variant}>
                      {renderTypeIcon(reviewModal.item.type)}
                      <span>{SUGGESTION_TYPE_META[reviewModal.item.type].label}</span>
                    </Badge>
                    {reviewModal.item.reportCount > 1 ? (
                      <Badge
                        variant={reviewModal.item.reportCount >= 3 ? "destructive" : "warn"}
                        className="font-mono tabular-nums"
                      >
                        ×{reviewModal.item.reportCount} 人反馈
                      </Badge>
                    ) : null}
                    {reviewModal.item.targetWorkTitle ? (
                      <Badge variant="outline">
                        作品：{reviewModal.item.targetWorkTitle}
                      </Badge>
                    ) : null}
                    {reviewModal.item.targetStreamTitle || reviewModal.item.targetStreamDate ? (
                      <Badge variant="outline">
                        场次：
                        {[
                          reviewModal.item.targetStreamDate,
                          reviewModal.item.targetStreamTitle,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-[13px] font-medium text-ink leading-relaxed break-words">
                    {buildCompactSummary(reviewModal.item)}
                  </p>
                  {hasValidSubmitter(reviewModal.item) ? (
                    <p className="text-xs text-ink-secondary">
                      提交者：
                      {reviewModal.item.payload.submitter?.name ||
                        `B 站用户 ${reviewModal.item.payload.submitter?.uid}`}
                      {reviewModal.item.payload.submitter?.uid
                        ? `（UID ${reviewModal.item.payload.submitter.uid}）`
                        : ""}
                    </p>
                  ) : null}
                </div>

                {/* 回执短回复 */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="suggestion-review-note"
                      className="text-xs font-medium text-ink"
                    >
                      回执短回复（可选，最多 500 字）
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                      {reviewNote.length} / 500
                    </span>
                  </div>

                  {/* 快捷回复芯片 */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUICK_REPLY_PRESETS[reviewModal.decision].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setReviewNote(preset)}
                        className={cn(
                          "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs transition-colors cursor-pointer",
                          reviewNote === preset
                            ? "border-accent bg-accent-soft text-accent-soft-text font-medium"
                            : "border-line bg-surface-muted/60 text-ink-secondary hover:border-line-strong hover:text-ink",
                        )}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <Textarea
                    id="suggestion-review-note"
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    maxLength={500}
                    rows={3}
                    placeholder={
                      reviewModal.decision === "approve"
                        ? "例如：已采纳并更新，感谢反馈！（留空则仅变更状态）"
                        : "例如：暂不符合收录条件，感谢反馈。"
                    }
                    disabled={reviewSubmitting}
                  />
                </div>

                {/* 自动落库开关（仅采纳且支持自动应用的类型） */}
                {reviewModal.decision === "approve" &&
                isAutoApplicableType(reviewModal.item.type) ? (
                  <div className="flex items-start justify-between gap-3 rounded-lg border border-line bg-surface p-3">
                    <div className="space-y-0.5 min-w-0">
                      <label
                        htmlFor="suggestion-apply-auto"
                        className="text-[13px] font-medium text-ink cursor-pointer"
                      >
                        {getAutoApplyMeta(reviewModal.item).label}
                      </label>
                      <p className="text-xs leading-relaxed text-ink-secondary">
                        {getAutoApplyMeta(reviewModal.item).description}
                      </p>
                    </div>
                    <Switch
                      id="suggestion-apply-auto"
                      checked={applyAutomatically}
                      onCheckedChange={(checked) => {
                        setApplyAutomatically(checked);
                        setOverwriteConfirm(null);
                      }}
                      disabled={reviewSubmitting}
                      className="mt-0.5"
                    />
                  </div>
                ) : null}

                {/* 409 覆盖确认提示框 */}
                {reviewModal.decision === "approve" &&
                applyAutomatically &&
                overwriteConfirm ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-status-warn-border bg-status-warn-soft/55 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle
                        className="size-4 text-status-warn shrink-0 mt-0.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-ink">
                          目标已存在人工进度或课代表目录
                        </p>
                        <p className="text-xs leading-relaxed text-ink-secondary">
                          {overwriteConfirm.message}
                        </p>
                      </div>
                    </div>

                    {overwriteConfirm.details.length > 0 ? (
                      <dl className="rounded-md border border-status-warn-border/60 bg-surface/80 px-3 py-2 space-y-1 text-xs">
                        {overwriteConfirm.details.map((row) => (
                          <div
                            key={row.label}
                            className="flex flex-wrap items-baseline justify-between gap-2"
                          >
                            <dt className="text-ink-muted shrink-0">
                              {row.label}
                            </dt>
                            <dd className="font-mono text-ink break-all text-right">
                              {row.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <Button
                        type="button"
                        size="sm"
                        disabled={reviewSubmitting}
                        onClick={() => void submitReview(true)}
                      >
                        {reviewSubmitting ? (
                          <Loader2
                            className="size-3.5 animate-spin"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : (
                          <Check
                            className="size-3.5"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                        )}
                        确认覆盖并采纳
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={reviewSubmitting}
                        onClick={() => {
                          setApplyAutomatically(false);
                          setOverwriteConfirm(null);
                        }}
                      >
                        关闭自动写入（仅标记已采纳）
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* 同步加入贡献者致谢（仅采纳且提交者有署名或 UID） */}
                {reviewModal.decision === "approve" &&
                hasValidSubmitter(reviewModal.item) ? (
                  <div className="rounded-lg border border-line bg-surface p-3 space-y-3">
                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <Checkbox
                        checked={addToContributors}
                        onCheckedChange={(checked) =>
                          setAddToContributors(checked === true)
                        }
                        disabled={reviewSubmitting}
                        className="mt-0.5"
                      />
                      <span className="space-y-0.5 min-w-0">
                        <span className="block text-[13px] font-medium text-ink">
                          同时加入 / 更新到关于页「贡献者与特别鸣谢」
                        </span>
                        <span className="block text-xs text-ink-secondary">
                          提交者：{reviewModal.item.payload.submitter?.name || `B 站用户 ${reviewModal.item.payload.submitter?.uid}`}
                          {reviewModal.item.payload.submitter?.uid
                            ? ` · UID ${reviewModal.item.payload.submitter.uid}`
                            : ""}
                        </span>
                      </span>
                    </label>

                    {addToContributors ? (
                      <div className="flex flex-wrap items-center gap-2 pl-6">
                        <span className="text-xs font-medium text-ink-secondary">
                          致谢角色：
                        </span>
                        <div className="w-40">
                          <Select
                            value={contributorRole}
                            onValueChange={setContributorRole}
                            disabled={reviewSubmitting}
                          >
                            <SelectTrigger aria-label="选择贡献者角色" className="h-8">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {siteConfig.contributorRolePresets.map((role) => (
                                <SelectItem key={role} value={role}>
                                  {role}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </DialogBody>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeReviewModal}
                  disabled={reviewSubmitting}
                >
                  取消
                </Button>
                {!(
                  reviewModal.decision === "approve" &&
                  applyAutomatically &&
                  overwriteConfirm
                ) ? (
                  <Button
                    type="submit"
                    variant={reviewModal.decision === "reject" ? "destructive" : "default"}
                    disabled={reviewSubmitting}
                  >
                    {reviewSubmitting ? (
                      <Loader2
                        className="size-4 animate-spin"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : reviewModal.decision === "approve" ? (
                      <Check className="size-4" strokeWidth={2} aria-hidden="true" />
                    ) : (
                      <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>
                      {reviewSubmitting
                        ? "处理中..."
                        : reviewModal.decision === "approve"
                          ? "确认采纳"
                          : "确认驳回"}
                    </span>
                  </Button>
                ) : null}
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* 删除二次确认弹窗 */}
      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !deleting) {
            setDeleteTarget(null);
          }
        }}
        title="确认删除粉丝反馈？"
        description={
          deleteTarget
            ? `即将永久删除「${SUGGESTION_TYPE_META[deleteTarget.type].label}」工单（${buildCompactSummary(deleteTarget)}）。此操作不可撤销。`
            : ""
        }
        confirmLabel="确认删除"
        variant="destructive"
        busy={deleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
});
