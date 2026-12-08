import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FilterX,
  LayoutDashboard,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { getWorkStatusLabel } from "@/config/site.config";
import { formatSeconds } from "@/shared/bilibili";
import type {
  ClipDto,
  StreamDetailDto,
  StreamStatus,
  StreamVideoDto,
  StreamWorkDto,
  VideoAvailability,
  WorkAnchor,
  WorkDto,
  WorkStatus,
} from "@/shared/types";
import {
  AdminConfirmDialog,
  AdminPageHeader,
  AdminStateView,
  AdminWorkCard,
  InboxClipRow,
  InboxStreamRow,
  InboxVideoRow,
} from "@/web/components/admin";
import { Badge, Button, Checkbox } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  ShowcaseItemBlock,
  ShowcaseSectionHeader,
  type ShowcaseDensity,
} from "../components/ShowcaseChrome";
import {
  LANDSCAPE_COVER_PRIMARY,
  LANDSCAPE_COVER_SECONDARY,
  PORTRAIT_POSTER_SAMPLE,
} from "../sampleData";

export interface AdminShowcaseProps {
  density: ShowcaseDensity;
}

type AdminFilterKey = "all" | "pending" | "active" | "broken";

interface AdminFilterTab {
  key: AdminFilterKey;
  label: string;
  count: number;
  summary: string;
}

const ADMIN_FILTER_TABS: readonly AdminFilterTab[] = [
  {
    key: "all",
    label: "全部",
    count: 142,
    summary: "包含全部已审核、待处理及失效留档录播稿件",
  },
  {
    key: "pending",
    label: "待审核",
    count: 12,
    summary: "新入列投稿，等待补齐分集落点与关联作品",
  },
  {
    key: "active",
    label: "正常可用",
    count: 124,
    summary: "前台可见且最近一次可用性巡检通过的录播源",
  },
  {
    key: "broken",
    label: "已失效",
    count: 6,
    summary: "原稿下架或不可播放，自动折叠归档至历史源区域",
  },
];

const STREAM_STATUS_LABELS: Record<StreamStatus, string> = {
  draft: "待审草稿",
  published: "已发布",
  archived: "已归档",
};

const INITIAL_ADMIN_WORKS: readonly WorkDto[] = [
  {
    id: "dev-admin-work-1",
    slug: "dev-admin-series",
    category: "series",
    isCommentary: false,
    title: "甄嬛传 · 16:9 横图追更中管理态",
    aliases: ["后宫·甄嬛传"],
    status: "in_progress",
    currentEpisode: 18,
    totalEpisodes: 76,
    progressSummary: null,
    externalRef: "tmdb:tv:46298",
    coverUrl: LANDSCAPE_COVER_PRIMARY,
    posterUrl: PORTRAIT_POSTER_SAMPLE,
    streamCount: 6,
    activeVideoStreamCount: 6,
    createdAt: "2026-03-01T00:00:00Z",
    updatedAt: "2026-04-12T12:00:00Z",
  },
  {
    id: "dev-admin-work-2",
    slug: "dev-admin-movie",
    category: "movie",
    isCommentary: false,
    title: "午夜剧场版 · 2:3 竖图兜底已看完",
    aliases: [],
    status: "completed",
    currentEpisode: 2,
    totalEpisodes: 2,
    progressSummary: null,
    externalRef: "bangumi:311",
    coverUrl: null,
    posterUrl: PORTRAIT_POSTER_SAMPLE,
    streamCount: 2,
    activeVideoStreamCount: 2,
    createdAt: "2026-03-10T00:00:00Z",
    updatedAt: "2026-04-10T18:00:00Z",
  },
  {
    id: "dev-admin-work-3",
    slug: "dev-admin-anime",
    category: "anime",
    isCommentary: false,
    title: "无封面占位 · 手动录入已搁置",
    aliases: [],
    status: "paused",
    currentEpisode: 4,
    totalEpisodes: 12,
    progressSummary: null,
    externalRef: null,
    coverUrl: null,
    posterUrl: null,
    streamCount: 3,
    activeVideoStreamCount: 0,
    createdAt: "2026-02-14T00:00:00Z",
    updatedAt: "2026-04-02T09:00:00Z",
  },
  {
    id: "dev-admin-work-4",
    slug: "dev-admin-game",
    category: "game",
    isCommentary: false,
    title: "黑神话：悟空 · 游戏域内联进度摘要与 4 档状态",
    aliases: ["Black Myth: Wukong"],
    status: "in_progress",
    currentEpisode: null,
    totalEpisodes: null,
    progressSummary: "一周目通关 · 隐藏结局探索中",
    externalRef: "steam:2358720",
    coverUrl: LANDSCAPE_COVER_SECONDARY,
    posterUrl: null,
    streamCount: 5,
    activeVideoStreamCount: 4,
    createdAt: "2026-03-20T00:00:00Z",
    updatedAt: "2026-04-14T15:00:00Z",
  },
];

function createDemoVideo(
  id: string,
  streamId: string,
  bvid: string,
  uploaderName: string,
  title: string,
  options?: {
    availability?: VideoAvailability;
    pages?: StreamVideoDto["pages"];
    workAnchors?: Record<string, WorkAnchor>;
    coverUrl?: string | null;
    sortOrder?: number | null;
    isIncomplete?: boolean;
    incompleteNote?: string | null;
  },
): StreamVideoDto {
  return {
    id,
    streamId,
    bvid,
    partIndex: null,
    partLabel: null,
    sortOrder: options?.sortOrder ?? null,
    isIncomplete: options?.isIncomplete ?? false,
    incompleteNote: options?.incompleteNote ?? null,
    title,
    uploaderUid: null,
    uploaderName,
    coverUrl: options?.coverUrl ?? null,
    availability: options?.availability ?? "active",
    pages: options?.pages ?? [{ page: 1, part: "P1 全程", durationSec: 5400 }],
    workAnchors: options?.workAnchors ?? {},
    chapterNotes: null,
    lastCheckedAt: "2026-04-13T04:00:00Z",
    createdAt: "2026-04-12T12:00:00Z",
    updatedAt: "2026-04-13T04:00:00Z",
  };
}

const INITIAL_INBOX_STREAMS: readonly StreamDetailDto[] = [
  {
    id: "dev-inbox-stream-draft",
    streamDate: "2026-04-12",
    startTime: "20:00",
    durationSec: 11520,
    title: "待审草稿：周末一起看《甄嬛传》高能夜（含 4 条录播触发 +1 折叠）",
    quickTags: ["一起看", "高能回"],
    externalLiveId: null,
    status: "draft",
    aiDraftJson: null,
    createdAt: "2026-04-12T12:00:00Z",
    updatedAt: "2026-04-13T02:00:00Z",
    works: [
      {
        streamId: "dev-inbox-stream-draft",
        workId: INITIAL_ADMIN_WORKS[0].id,
        episodeEnd: 18,
        progressNote: "EP17-18 滴血验亲",
        sortOrder: 0,
        createdAt: "2026-04-12T12:00:00Z",
        updatedAt: "2026-04-12T12:00:00Z",
        work: INITIAL_ADMIN_WORKS[0],
      },
      {
        streamId: "dev-inbox-stream-draft",
        workId: INITIAL_ADMIN_WORKS[1].id,
        episodeEnd: 2,
        progressNote: null,
        sortOrder: 1,
        createdAt: "2026-04-12T12:00:00Z",
        updatedAt: "2026-04-12T12:00:00Z",
        work: INITIAL_ADMIN_WORKS[1],
      },
    ],
    videos: [
      createDemoVideo(
        "dev-inbox-v1",
        "dev-inbox-stream-draft",
        "BV1xx411c7mD",
        "奶绿录播组",
        "【明前奶绿录播】2026-04-12 主源高码 3P",
        {
          pages: [
            { page: 1, part: "P1 开场杂谈", durationSec: 2100 },
            { page: 2, part: "P2 一起看正片", durationSec: 5820 },
            { page: 3, part: "P3 午夜彩蛋", durationSec: 3600 },
          ],
          coverUrl: LANDSCAPE_COVER_PRIMARY,
        },
      ),
      createDemoVideo(
        "dev-inbox-v2",
        "dev-inbox-stream-draft",
        "BV1yy411c7mE",
        "小绿茶档案馆",
        "【明前奶绿补档】2026-04-12 弹幕精校双 P",
        {
          pages: [
            { page: 1, part: "P1 上半场", durationSec: 5400 },
            { page: 2, part: "P2 下半场", durationSec: 6120 },
          ],
          coverUrl: LANDSCAPE_COVER_SECONDARY,
        },
      ),
      createDemoVideo(
        "dev-inbox-v3",
        "dev-inbox-stream-draft",
        "BV1cc411c7mC",
        "夜班录屏机",
        "【明前奶绿备源】2026-04-12 单 P 无损音频版",
      ),
      createDemoVideo(
        "dev-inbox-v4",
        "dev-inbox-stream-draft",
        "BV1zz411c7mF",
        "历史录播员",
        "【已失效原稿】2026-04-12 首版直录",
        { availability: "broken" },
      ),
    ],
    clips: [
      {
        id: "dev-inbox-clip-1",
        bvid: "BV1kp411c7mK",
        workId: INITIAL_ADMIN_WORKS[0].id,
        streamId: "dev-inbox-stream-draft",
        title: "【高能切片】滴血验亲名场面实时反应全场爆笑",
        uploaderUid: "12345",
        uploaderName: "奶绿切片机",
        coverUrl: LANDSCAPE_COVER_PRIMARY,
        durationSec: 185,
        pubDate: "2026-04-13T08:00:00Z",
        availability: "active",
        createdAt: "2026-04-13T08:00:00Z",
        updatedAt: "2026-04-13T08:00:00Z",
      },
      {
        id: "dev-inbox-clip-2",
        bvid: "BV1kp411c7mL",
        workId: null,
        streamId: "dev-inbox-stream-draft",
        title: "【杂谈切片】开场吐槽午夜点外卖结果送错楼",
        uploaderUid: null,
        uploaderName: "小绿茶速剪",
        coverUrl: LANDSCAPE_COVER_SECONDARY,
        durationSec: 92,
        pubDate: "2026-04-13T09:00:00Z",
        availability: "active",
        createdAt: "2026-04-13T09:00:00Z",
        updatedAt: "2026-04-13T09:00:00Z",
      },
    ],
  },
  {
    id: "dev-inbox-stream-shell",
    streamDate: "2026-04-11",
    startTime: "20:30",
    durationSec: 5400,
    title: "空壳草稿：刚从直播记录导入的场次（无封面自动展示日历牌与快捷补全槽）",
    quickTags: [],
    externalLiveId: "live-20260411",
    status: "draft",
    aiDraftJson: null,
    createdAt: "2026-04-11T12:30:00Z",
    updatedAt: "2026-04-11T14:00:00Z",
    works: [],
    videos: [],
    clips: [],
  },
  {
    id: "dev-inbox-stream-published",
    streamDate: "2026-04-10",
    startTime: "19:30",
    durationSec: 7500,
    title: "已发布场次：午夜电影夜重映（当前暂缺可用录播源占位）",
    quickTags: ["电影夜"],
    externalLiveId: null,
    status: "published",
    aiDraftJson: null,
    createdAt: "2026-04-10T11:30:00Z",
    updatedAt: "2026-04-10T22:00:00Z",
    works: [
      {
        streamId: "dev-inbox-stream-published",
        workId: INITIAL_ADMIN_WORKS[1].id,
        episodeEnd: 2,
        progressNote: "补看片尾彩蛋",
        sortOrder: 0,
        createdAt: "2026-04-10T11:30:00Z",
        updatedAt: "2026-04-10T11:30:00Z",
        work: INITIAL_ADMIN_WORKS[1],
      },
    ],
    videos: [],
    clips: [],
  },
  {
    id: "dev-inbox-stream-archived",
    streamDate: "2025-11-08",
    startTime: "21:00",
    durationSec: 6000,
    title: "已归档场次：早期一起看留档（录播源均已失效划线）",
    quickTags: ["历史留档"],
    externalLiveId: null,
    status: "archived",
    aiDraftJson: null,
    createdAt: "2025-11-08T13:00:00Z",
    updatedAt: "2025-11-09T06:00:00Z",
    works: [
      {
        streamId: "dev-inbox-stream-archived",
        workId: INITIAL_ADMIN_WORKS[2].id,
        episodeEnd: 4,
        progressNote: "EP3-4 已搁置留档",
        sortOrder: 0,
        createdAt: "2025-11-08T13:00:00Z",
        updatedAt: "2025-11-08T13:00:00Z",
        work: INITIAL_ADMIN_WORKS[2],
      },
    ],
    videos: [
      createDemoVideo(
        "dev-inbox-v5",
        "dev-inbox-stream-archived",
        "BV1aa411c7mA",
        "录播员甲",
        "【已失效原稿】2025-11-08 版权下架留档",
        {
          availability: "broken",
          pages: [
            { page: 1, part: "P1", durationSec: 3000 },
            { page: 2, part: "P2", durationSec: 3000 },
          ],
        },
      ),
      createDemoVideo(
        "dev-inbox-v6",
        "dev-inbox-stream-archived",
        "BV1bb411c7mB",
        "备用归档机",
        "【已失效备档】2025-11-08 副机位音频回溯",
        { availability: "broken" },
      ),
    ],
    clips: [],
  },
];

const DEMO_LINKED_WORKS: StreamWorkDto[] = [
  {
    streamId: "dev-inbox-video-demo",
    workId: INITIAL_ADMIN_WORKS[0].id,
    episodeEnd: 18,
    progressNote: "EP17-18 滴血验亲",
    sortOrder: 0,
    createdAt: "2026-04-12T12:00:00Z",
    updatedAt: "2026-04-12T12:00:00Z",
    work: INITIAL_ADMIN_WORKS[0],
  },
  {
    streamId: "dev-inbox-video-demo",
    workId: INITIAL_ADMIN_WORKS[1].id,
    episodeEnd: 2,
    progressNote: "片尾彩蛋赏析",
    sortOrder: 1,
    createdAt: "2026-04-12T12:00:00Z",
    updatedAt: "2026-04-12T12:00:00Z",
    work: INITIAL_ADMIN_WORKS[1],
  },
];

const INITIAL_INBOX_VIDEOS: readonly StreamVideoDto[] = [
  createDemoVideo(
    "dev-video-row-active",
    "dev-inbox-video-demo",
    "BV1xx411c7mD",
    "奶绿录播组",
    "【明前奶绿高码录播】2026-04-12 一起看甄嬛传 + 午夜加映全程 3P（支持点击右侧调落点）",
    {
      availability: "active",
      coverUrl: LANDSCAPE_COVER_PRIMARY,
      pages: [
        { page: 1, part: "P1 开场杂谈", durationSec: 2100 },
        { page: 2, part: "P2 一起看甄嬛传", durationSec: 5820 },
        { page: 3, part: "P3 午夜彩蛋", durationSec: 3600 },
      ],
      workAnchors: {
        [INITIAL_ADMIN_WORKS[0].id]: { level: 3, page: 2, startSec: 860 },
        [INITIAL_ADMIN_WORKS[1].id]: { level: 2, page: 3 },
      },
    },
  ),
  createDemoVideo(
    "dev-video-row-broken",
    "dev-inbox-video-demo",
    "BV1zz411c7mF",
    "历史录播员",
    "【已失效原稿】2026-04-12 首版直录（可通过右侧 ··· 菜单模拟恢复可用或同步刷新）",
    {
      availability: "broken",
      pages: [
        { page: 1, part: "P1 上半场", durationSec: 4200 },
        { page: 2, part: "P2 下半场", durationSec: 4800 },
      ],
      workAnchors: {},
    },
  ),
];

const INITIAL_INBOX_CLIPS: readonly ClipDto[] = [
  {
    id: "dev-clip-row-active",
    bvid: "BV1kp411c7mK",
    workId: INITIAL_ADMIN_WORKS[0].id,
    streamId: "dev-inbox-video-demo",
    title: "【明前奶绿切片】滴血验亲名场面实时反应全场爆笑（支持行内直切归属作品）",
    uploaderUid: "12345",
    uploaderName: "奶绿切片机",
    coverUrl: LANDSCAPE_COVER_PRIMARY,
    durationSec: 185,
    pubDate: "2026-04-13T08:00:00Z",
    availability: "active",
    createdAt: "2026-04-13T08:00:00Z",
    updatedAt: "2026-04-13T08:00:00Z",
  },
  {
    id: "dev-clip-row-broken",
    bvid: "BV1kp411c7mZ",
    workId: null,
    streamId: "dev-inbox-video-demo",
    title: "【已失效切片】午夜电台安可段（未绑作品 · 可通过 ··· 菜单恢复可用）",
    uploaderUid: null,
    uploaderName: "小绿茶速剪",
    coverUrl: null,
    durationSec: 74,
    pubDate: "2026-04-13T09:00:00Z",
    availability: "broken",
    createdAt: "2026-04-13T09:00:00Z",
    updatedAt: "2026-04-13T09:00:00Z",
  },
];

function formatAnchorFeedback(anchor: WorkAnchor): string {
  if (anchor.level === 1) return "L1 独立稿件";
  if (anchor.level === 2) return `L2 P${anchor.page ?? 1} 直达`;
  if (anchor.level === 3) {
    return `L3 P${anchor.page ?? 1} ${formatSeconds(anchor.startSec ?? 0)}`;
  }
  return "L4 原稿开头";
}

type PreviewDialogMode = "destructive" | "busy" | null;

export function AdminShowcase({ density }: AdminShowcaseProps) {
  const isCompact = density === "compact";

  const [activeFilter, setActiveFilter] = useState<AdminFilterKey>("all");
  const [headerActionLog, setHeaderActionLog] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [clearFilterCount, setClearFilterCount] = useState(0);
  const [dialogMode, setDialogMode] = useState<PreviewDialogMode>(null);
  const [dialogFeedback, setDialogFeedback] = useState<string | null>(null);

  // AdminWorkCard 交互状态
  const [adminWorks, setAdminWorks] = useState<WorkDto[]>(() => [
    ...INITIAL_ADMIN_WORKS,
  ]);
  const [episodeDrafts, setEpisodeDrafts] = useState<Record<string, string>>(
    () =>
      Object.fromEntries(
        INITIAL_ADMIN_WORKS.map((work) => [
          work.id,
          work.currentEpisode !== null ? String(work.currentEpisode) : "",
        ]),
      ),
  );
  const [progressSummaryDrafts, setProgressSummaryDrafts] = useState<
    Record<string, string>
  >(() =>
    Object.fromEntries(
      INITIAL_ADMIN_WORKS.map((work) => [work.id, work.progressSummary ?? ""]),
    ),
  );
  const [workFeedback, setWorkFeedback] = useState<string | null>(null);

  // InboxStreamRow 交互状态
  const [inboxStreams, setInboxStreams] = useState<StreamDetailDto[]>(() => [
    ...INITIAL_INBOX_STREAMS,
  ]);
  const [selectedStreamIds, setSelectedStreamIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [inboxFeedback, setInboxFeedback] = useState<string | null>(null);

  // InboxVideoRow 交互状态
  const [inboxVideos, setInboxVideos] = useState<StreamVideoDto[]>(() => [
    ...INITIAL_INBOX_VIDEOS,
  ]);
  const [videoFeedback, setVideoFeedback] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  // InboxClipRow 交互状态
  const [inboxClips, setInboxClips] = useState<ClipDto[]>(() => [
    ...INITIAL_INBOX_CLIPS,
  ]);
  const [clipFeedback, setClipFeedback] = useState<string | null>(null);

  const currentTab =
    ADMIN_FILTER_TABS.find((tab) => tab.key === activeFilter) ??
    ADMIN_FILTER_TABS[0];

  const handleConfirmDestructive = () => {
    setDialogMode(null);
    setDialogFeedback(
      "已确认删除示例录播记录《2026-04-12 一起看甄嬛传（主源）》，弹窗已关闭。",
    );
  };

  const handleCancelDestructive = (open: boolean) => {
    if (!open) {
      setDialogMode(null);
      setDialogFeedback("已取消危险删除确认，示例记录保持不变。");
    }
  };

  const handleFinishBusyPreview = () => {
    setDialogMode(null);
    setDialogFeedback("已模拟提交完成，弹窗解除锁定并自动关闭。");
  };

  const handleWorkStatusChange = (target: WorkDto, nextStatus: WorkStatus) => {
    setAdminWorks((prev) =>
      prev.map((item) =>
        item.id === target.id ? { ...item, status: nextStatus } : item,
      ),
    );
    setWorkFeedback(
      `已将《${target.title}》状态切换为「${getWorkStatusLabel(nextStatus, target.category)}」。`,
    );
  };

  const handleWorkEpisodeStep = (target: WorkDto, delta: -1 | 1) => {
    const current = target.currentEpisode ?? 0;
    const nextValue = Math.max(0, current + delta);
    setAdminWorks((prev) =>
      prev.map((item) =>
        item.id === target.id ? { ...item, currentEpisode: nextValue } : item,
      ),
    );
    setEpisodeDrafts((prev) => ({ ...prev, [target.id]: String(nextValue) }));
    setWorkFeedback(
      `已将《${target.title}》已看集数调整为第 ${nextValue} 集。`,
    );
  };

  const handleWorkEpisodeChange = (target: WorkDto, value: string) => {
    setEpisodeDrafts((prev) => ({ ...prev, [target.id]: value }));
  };

  const handleWorkEpisodeCommit = (target: WorkDto) => {
    const raw = (episodeDrafts[target.id] ?? "").trim();
    const parsed = raw === "" ? null : Number(raw);
    if (parsed !== null && (!Number.isSafeInteger(parsed) || parsed < 0)) {
      return;
    }
    if (parsed === target.currentEpisode) return;

    setAdminWorks((prev) =>
      prev.map((item) =>
        item.id === target.id ? { ...item, currentEpisode: parsed } : item,
      ),
    );
    setWorkFeedback(
      parsed === null
        ? `已清空《${target.title}》的已看集数。`
        : `已保存《${target.title}》已看集数为第 ${parsed} 集。`,
    );
  };

  const handleWorkProgressSummaryChange = (target: WorkDto, value: string) => {
    setProgressSummaryDrafts((prev) => ({ ...prev, [target.id]: value }));
  };

  const handleWorkProgressSummaryCommit = (target: WorkDto) => {
    const raw = (progressSummaryDrafts[target.id] ?? "").trim();
    const nextValue = raw || null;
    const prevValue = target.progressSummary?.trim() || null;
    if (nextValue === prevValue) return;

    setAdminWorks((prev) =>
      prev.map((item) =>
        item.id === target.id ? { ...item, progressSummary: nextValue } : item,
      ),
    );
    setProgressSummaryDrafts((prev) => ({
      ...prev,
      [target.id]: nextValue ?? "",
    }));
    setWorkFeedback(
      nextValue === null
        ? `已清空《${target.title}》的进度摘要。`
        : `已保存《${target.title}》进度摘要：「${nextValue}」。`,
    );
  };

  const handleResetWorks = () => {
    setAdminWorks([...INITIAL_ADMIN_WORKS]);
    setEpisodeDrafts(
      Object.fromEntries(
        INITIAL_ADMIN_WORKS.map((work) => [
          work.id,
          work.currentEpisode !== null ? String(work.currentEpisode) : "",
        ]),
      ),
    );
    setProgressSummaryDrafts(
      Object.fromEntries(
        INITIAL_ADMIN_WORKS.map((work) => [work.id, work.progressSummary ?? ""]),
      ),
    );
    setWorkFeedback("已恢复 4 张作品管理卡的初始示例数据。");
  };

  const allStreamsSelected =
    inboxStreams.length > 0 && selectedStreamIds.size === inboxStreams.length;

  const toggleSelectStream = (id: string) => {
    setSelectedStreamIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAllStreams = () => {
    setSelectedStreamIds((prev) =>
      prev.size === inboxStreams.length
        ? new Set()
        : new Set(inboxStreams.map((stream) => stream.id)),
    );
  };

  const handleStreamStatusChange = (
    target: StreamDetailDto,
    nextStatus: StreamStatus,
  ) => {
    setInboxStreams((prev) =>
      prev.map((stream) =>
        stream.id === target.id ? { ...stream, status: nextStatus } : stream,
      ),
    );
    setInboxFeedback(
      `已将场次「${target.title}」状态切换为「${STREAM_STATUS_LABELS[nextStatus]}」。`,
    );
  };

  const handleResetInboxStreams = () => {
    setInboxStreams([...INITIAL_INBOX_STREAMS]);
    setSelectedStreamIds(new Set());
    setInboxFeedback("已重置 4 条收件箱场次行的初始状态。");
  };

  const handleClipUpdateWork = (target: ClipDto, nextWorkId: string | null) => {
    setInboxClips((prev) =>
      prev.map((clip) =>
        clip.id === target.id ? { ...clip, workId: nextWorkId } : clip,
      ),
    );
    const workTitle = nextWorkId
      ? DEMO_LINKED_WORKS.find((w) => w.workId === nextWorkId)?.work.title
      : null;
    setClipFeedback(
      workTitle
        ? `已将切片 ${target.bvid} 归属至《${workTitle}》。`
        : `已将切片 ${target.bvid} 改为「仅关联本场（不绑作品）」。`,
    );
  };

  const handleClipToggleAvailability = (
    target: ClipDto,
    nextAvailability: VideoAvailability,
  ) => {
    setInboxClips((prev) =>
      prev.map((clip) =>
        clip.id === target.id
          ? { ...clip, availability: nextAvailability }
          : clip,
      ),
    );
    setClipFeedback(
      nextAvailability === "active"
        ? `已将切片 ${target.bvid} 恢复为可用状态。`
        : `已将切片 ${target.bvid} 标记为已失效划线状态。`,
    );
  };

  const handleVideoToggleAvailability = (
    target: StreamVideoDto,
    nextAvailability: VideoAvailability,
  ) => {
    setInboxVideos((prev) =>
      prev.map((video) =>
        video.id === target.id
          ? { ...video, availability: nextAvailability }
          : video,
      ),
    );
    setVideoFeedback({
      tone: "ok",
      text:
        nextAvailability === "active"
          ? `已将录播 ${target.bvid}（${target.uploaderName}）恢复为可用状态。`
          : `已将录播 ${target.bvid}（${target.uploaderName}）标记为失效划线状态。`,
    });
  };

  const handleVideoSaveAnchor = (
    target: StreamVideoDto,
    workId: string,
    workTitle: string,
    nextAnchor: WorkAnchor,
  ) => {
    setInboxVideos((prev) =>
      prev.map((video) =>
        video.id === target.id
          ? {
              ...video,
              workAnchors: {
                ...video.workAnchors,
                [workId]: nextAnchor,
              },
            }
          : video,
      ),
    );
    setVideoFeedback({
      tone: "ok",
      text: `已保存 ${target.bvid} 对应《${workTitle}》的落点：${formatAnchorFeedback(nextAnchor)}。`,
    });
  };

  return (
    <section aria-label="后台工作台组件展示" className="min-w-0 space-y-8">
      <ShowcaseSectionHeader
        icon={
          <LayoutDashboard
            className="size-4"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        }
        title="后台工作台组件"
        components="AdminPageHeader / AdminStateView / AdminConfirmDialog / AdminWorkCard / InboxStreamRow / InboxVideoRow / InboxClipRow"
        description="校验后台页头与筛选栏、错误重试与空态、危险确认弹窗，以及抽离后的作品管理卡、收件箱档案队列行、录播源行与相关切片行在亮暗主题下的交互表现。"
      />

      <ShowcaseItemBlock
        id="admin-page-header"
        title="AdminPageHeader · 后台页头与筛选栏"
        note="含标题、等宽计数、简短副标题、右侧主操作按钮，以及下方可点击切换的横向状态筛选胶囊。"
      >
        <div
          className={cn(
            "rounded-card border border-line bg-surface space-y-4 min-w-0",
            isCompact ? "p-4" : "p-5",
          )}
        >
          <AdminPageHeader
            title="录播与投稿队列"
            count={currentTab.count}
            description="核对录播稿件的分集落点、审核新投稿，并定期巡检失效视频源。"
            actions={
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setHeaderActionLog(
                      `已触发列表刷新（当前筛选：${currentTab.label}）`,
                    )
                  }
                >
                  <RefreshCw
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>刷新</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    setHeaderActionLog("已点击主操作按钮：打开录入稿件表单")
                  }
                >
                  <Plus
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>录入稿件</span>
                </Button>
              </>
            }
            filters={
              <div
                role="tablist"
                aria-label="录播状态筛选"
                className="flex items-center gap-1.5 overflow-x-auto pb-0.5 min-w-0"
              >
                {ADMIN_FILTER_TABS.map((tab) => {
                  const isSelected = tab.key === activeFilter;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => {
                        setActiveFilter(tab.key);
                        setHeaderActionLog(null);
                      }}
                      className={cn(
                        "inline-flex items-center gap-1.5 shrink-0 rounded-pill border px-3 py-1 text-xs transition-colors duration-150 cursor-pointer ui-focus-ring",
                        isSelected
                          ? "border-line-accent bg-accent-soft text-accent font-medium"
                          : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink",
                      )}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={cn(
                          "font-mono text-[11px] tabular-nums",
                          isSelected ? "text-accent" : "text-ink-muted",
                        )}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            }
          />

          <div className="rounded-control border border-line bg-surface-muted/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
            <span className="text-ink-secondary min-w-0 break-words">
              {currentTab.summary}
            </span>
            {headerActionLog ? (
              <Badge variant="accent" className="shrink-0">
                {headerActionLog}
              </Badge>
            ) : (
              <span className="font-mono text-[11px] tabular-nums text-ink-muted shrink-0">
                filter={currentTab.key} · count={currentTab.count}
              </span>
            )}
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="admin-state-view"
        title="AdminStateView · 加载错误重试与条件空态"
        note="左：variant='error' 客观原因与可点击重试按钮；右：variant='empty' 条件空态与单一清空筛选行动按钮。"
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          <div className="rounded-card border border-line bg-surface flex flex-col min-w-0 overflow-hidden">
            <div className="px-4 py-2 border-b border-line bg-surface-muted/40 flex items-center justify-between gap-2 min-w-0">
              <span className="font-mono text-[11px] text-ink-muted truncate">
                variant=&quot;error&quot;
              </span>
              <span className="font-mono text-[11px] tabular-nums text-ink-secondary shrink-0">
                {retryCount > 0
                  ? `已点击重试 ${retryCount} 次`
                  : "点击下方按钮计数"}
              </span>
            </div>
            <AdminStateView
              variant="error"
              title="无法加载录播列表"
              message="后端接口响应超时（HTTP 504），当前未修改本地数据，请稍后重试。"
              onRetry={() => setRetryCount((count) => count + 1)}
              className={isCompact ? "py-8" : undefined}
            />
          </div>

          <div className="rounded-card border border-line bg-surface flex flex-col min-w-0 overflow-hidden">
            <div className="px-4 py-2 border-b border-line bg-surface-muted/40 flex items-center justify-between gap-2 min-w-0">
              <span className="font-mono text-[11px] text-ink-muted truncate">
                variant=&quot;empty&quot;
              </span>
              <span className="font-mono text-[11px] tabular-nums text-ink-secondary shrink-0">
                {clearFilterCount > 0
                  ? `已清空筛选 ${clearFilterCount} 次`
                  : "已启用条件筛选"}
              </span>
            </div>
            <AdminStateView
              variant="empty"
              icon={
                <FilterX
                  className="size-5 shrink-0 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              title="没有符合条件的录播条目"
              message="当前筛选条件「已失效 · 2026-04」下暂无匹配记录，可清空筛选查看全部数据。"
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setClearFilterCount((count) => count + 1)}
                >
                  清空筛选
                </Button>
              }
              className={isCompact ? "py-8" : undefined}
            />
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="admin-confirm-dialog"
        title="AdminConfirmDialog · 不可逆危险确认弹窗"
        note="点击下方按钮真实弹出 AlertDialog，核对危险确认按钮对比度、Esc/遮罩交互，以及 busy 提交中锁定态。"
      >
        <div
          className={cn(
            "rounded-card border border-line bg-surface space-y-4 min-w-0",
            isCompact ? "p-4" : "p-5",
          )}
        >
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <Button
              type="button"
              variant="destructive"
              size={isCompact ? "sm" : "default"}
              onClick={() => setDialogMode("destructive")}
            >
              <Trash2
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>预览危险删除确认（destructive）</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size={isCompact ? "sm" : "default"}
              onClick={() => setDialogMode("busy")}
            >
              <Loader2
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>预览提交中锁定态（busy）</span>
            </Button>
          </div>

          {dialogFeedback ? (
            <div
              role="status"
              className="rounded-control border border-line-accent bg-accent-soft px-3.5 py-2.5 flex items-center gap-2 text-xs text-ink min-w-0"
            >
              <CheckCircle2
                className="size-4 shrink-0 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="min-w-0 break-words">{dialogFeedback}</span>
            </div>
          ) : (
            <p className="text-xs text-ink-muted leading-relaxed">
              点击上方任一按钮可真实拉起确认弹窗；支持在弹窗打开时核对暗色模式遮罩层与焦点样式。
            </p>
          )}
        </div>

        <AdminConfirmDialog
          open={dialogMode === "destructive"}
          onOpenChange={handleCancelDestructive}
          title="确认彻底删除该录播记录？"
          description="将移除《2026-04-12 一起看甄嬛传（主源）》及其关联的 3 条分集落点配置。此操作不可撤销，不会影响 B 站原稿。"
          confirmLabel="确认删除"
          cancelLabel="取消"
          variant="destructive"
          onConfirm={handleConfirmDestructive}
        />

        <AdminConfirmDialog
          open={dialogMode === "busy"}
          onOpenChange={(open) => {
            if (!open) setDialogMode(null);
          }}
          title="正在删除录播与关联锚点"
          description={
            <div className="space-y-3">
              <p>
                正在向服务端提交删除请求。提交期间底部「取消」按钮、Esc 键与遮罩点击均已锁定，防止重复提交。
              </p>
              <div className="pt-2.5 border-t border-line flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-ink-muted">
                  开发态锁定预览：核对完成后可手动结束模拟
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleFinishBusyPreview}
                >
                  模拟完成并关闭
                </Button>
              </div>
            </div>
          }
          confirmLabel="正在删除"
          cancelLabel="取消"
          variant="destructive"
          busy
          onConfirm={handleFinishBusyPreview}
        />
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="admin-work-card"
        title="AdminWorkCard · 后台作品高密度列表行"
        note="展示影音与游戏双域高密度紧凑行：16:9 精致缩略图、单行标题与数据源轻标、纯净场次统计与缺源/缺封面提示、列对齐状态下拉、紧凑集数步进器、游戏域 Ghost 点击即改备注，以及外置高频快捷图标与 ··· 菜单。"
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetWorks}
          >
            <RotateCcw
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>重置示例</span>
          </Button>
        }
      >
        <div className="space-y-3.5 min-w-0">
          <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line min-w-0">
            {adminWorks.map((work) => (
              <AdminWorkCard
                key={work.id}
                work={work}
                episodeDraft={episodeDrafts[work.id]}
                progressSummaryDraft={progressSummaryDrafts[work.id]}
                onStatusChange={handleWorkStatusChange}
                onEpisodeChange={handleWorkEpisodeChange}
                onEpisodeCommit={handleWorkEpisodeCommit}
                onEpisodeStep={handleWorkEpisodeStep}
                onProgressSummaryChange={handleWorkProgressSummaryChange}
                onProgressSummaryCommit={handleWorkProgressSummaryCommit}
                onOpenArtwork={(target) =>
                  setWorkFeedback(`已点击《${target.title}》的「更换封面 / 海报」快捷入口。`)
                }
                onOpenClips={(target) =>
                  setWorkFeedback(`已点击《${target.title}》的「管理切片」快捷入口。`)
                }
                onOpenRebind={(target) =>
                  setWorkFeedback(`已点击《${target.title}》的「更换外部数据源」菜单。`)
                }
                onOpenReclassify={(target) =>
                  setWorkFeedback(`已点击《${target.title}》的「调整分类与状态」菜单。`)
                }
                onOpenEdit={(target) =>
                  setWorkFeedback(`已点击《${target.title}》的「编辑元数据」菜单。`)
                }
                onRequestDelete={(target) =>
                  setWorkFeedback(`已触发《${target.title}》的「删除作品」确认入口。`)
                }
              />
            ))}
          </div>

          {workFeedback ? (
            <div
              role="status"
              className="rounded-control border border-line-accent bg-accent-soft px-3.5 py-2.5 flex items-center gap-2 text-xs text-ink min-w-0"
            >
              <CheckCircle2
                className="size-4 shrink-0 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="min-w-0 break-words">{workFeedback}</span>
            </div>
          ) : null}
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="inbox-stream-row"
        title="InboxStreamRow · 审核收件箱档案队列行"
        note="展示整行点击编辑、垂直居中柔和圆形选择框、日历牌与封面混搭的档案队列行，以及去除冗余「编辑 / 补全」按钮后的极简右侧操作区。"
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetInboxStreams}
          >
            <RotateCcw
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>重置状态</span>
          </Button>
        }
      >
        <div className="space-y-3 min-w-0">
          <div className="rounded-card border border-line bg-surface overflow-hidden min-w-0">
            <div className="px-3.5 py-2 border-b border-line flex items-center min-h-[38px]">
              <label className="inline-flex items-center gap-3 text-xs font-medium text-ink-muted cursor-pointer select-none tabular-nums min-w-0">
                <Checkbox
                  checked={allStreamsSelected}
                  onCheckedChange={toggleSelectAllStreams}
                  className="size-[18px] rounded-full"
                />
                <span className="truncate">
                  {selectedStreamIds.size > 0 ? (
                    <span className="text-ink">
                      已选 {selectedStreamIds.size} / {inboxStreams.length} 场
                    </span>
                  ) : (
                    <>全选（共 {inboxStreams.length} 场）</>
                  )}
                </span>
              </label>

            </div>

            <div className="divide-y divide-line">
              {inboxStreams.map((stream) => (
                <InboxStreamRow
                  key={stream.id}
                  stream={stream}
                  selected={selectedStreamIds.has(stream.id)}
                  selectionActive={selectedStreamIds.size > 0}
                  onToggleSelect={toggleSelectStream}
                  onEdit={(target) =>
                    setInboxFeedback(
                      `已点击编辑「${target.title}」（当前状态：${STREAM_STATUS_LABELS[target.status]}）。`,
                    )
                  }
                  onChangeStatus={handleStreamStatusChange}
                  onRequestDelete={(target) =>
                    setInboxFeedback(
                      `已触发场次「${target.title}」的删除确认操作（示例未实际移除）。`,
                    )
                  }
                />
              ))}
            </div>
          </div>

          {inboxFeedback ? (
            <div
              role="status"
              className="rounded-control border border-line-accent bg-accent-soft px-3.5 py-2.5 flex items-center gap-2 text-xs text-ink min-w-0"
            >
              <CheckCircle2
                className="size-4 shrink-0 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="min-w-0 break-words">{inboxFeedback}</span>
            </div>
          ) : (
            <p className="text-xs text-ink-muted leading-relaxed">
              点击行内任意空白、封面或标题即可编辑场次；勾选左侧圆形选择框、点击虚线快捷补全槽或使用右侧发布按钮与 ··· 菜单不会误触整行编辑。
            </p>
          )}
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="inbox-video-row"
        title="InboxVideoRow · 场次编辑录播源行"
        note="展示 2 条真实可交互录播源行：可用多 P 行支持展开「调落点」Popover 修改 L1–L4 落点并保存；失效划线行支持通过 ··· 菜单模拟恢复可用与同步刷新。"
      >
        <div className="space-y-3 min-w-0">
          <div
            className={cn(
              "rounded-card border border-line bg-surface divide-y divide-line min-w-0",
              isCompact ? "px-3.5 py-2.5" : "px-4 py-3",
            )}
          >
            {inboxVideos.map((video) => (
              <InboxVideoRow
                key={video.id}
                video={video}
                linkedWorks={DEMO_LINKED_WORKS}
                onSync={(target) =>
                  setVideoFeedback({
                    tone: "ok",
                    text: `已模拟向 B 站同步刷新 ${target.bvid}（${target.pages.length || 1}P），标题与分 P 信息已核对。`,
                  })
                }
                onToggleAvailability={handleVideoToggleAvailability}
                onSaveAnchor={handleVideoSaveAnchor}
                onRequestDelete={(target) =>
                  setVideoFeedback({
                    tone: "ok",
                    text: `已触发删除录播 ${target.bvid} 的确认入口（开发态示例保留该条目）。`,
                  })
                }
                onValidationError={(message) =>
                  setVideoFeedback({ tone: "error", text: message })
                }
              />
            ))}
          </div>

          {videoFeedback ? (
            <div
              role={videoFeedback.tone === "error" ? "alert" : "status"}
              className={cn(
                "rounded-control border px-3.5 py-2.5 flex items-center gap-2 text-xs text-ink min-w-0",
                videoFeedback.tone === "error"
                  ? "border-status-danger/40 bg-surface-muted"
                  : "border-line-accent bg-accent-soft",
              )}
            >
              {videoFeedback.tone === "error" ? (
                <AlertCircle
                  className="size-4 shrink-0 text-status-danger"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <CheckCircle2
                  className="size-4 shrink-0 text-accent"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              <span className="min-w-0 break-words">{videoFeedback.text}</span>
            </div>
          ) : (
            <p className="text-xs text-ink-muted leading-relaxed">
              点击第 1 条录播右侧「调落点」可真实编辑两部关联作品的 L1–L4 定位；点击第 2 条录播右上角 ··· 菜单可将已失效划线态恢复为可用。
            </p>
          )}
        </div>
      </ShowcaseItemBlock>
      <ShowcaseItemBlock
        id="inbox-clip-row"
        title="InboxClipRow · 场次编辑切片行"
        note="与录播源统一的后台媒体行：可切换归属作品，并展示可用与失效状态。"
      >
        <div className="space-y-3 min-w-0">
          <div className={cn(
            "rounded-card border border-line bg-surface divide-y divide-line min-w-0",
            isCompact ? "px-3.5 py-2.5" : "px-4 py-3",
          )}>
            {inboxClips.map((clip) => (
              <InboxClipRow
                key={clip.id}
                clip={clip}
                linkedWorks={DEMO_LINKED_WORKS}
                onUpdateWork={handleClipUpdateWork}
                onToggleAvailability={handleClipToggleAvailability}
                onRequestDelete={(target) =>
                  setClipFeedback(`已触发删除切片 ${target.bvid} 的确认入口（示例保留该条目）。`)
                }
              />
            ))}
          </div>
          {clipFeedback ? <p role="status" className="text-xs text-ink-muted">{clipFeedback}</p> : null}
        </div>
      </ShowcaseItemBlock>
    </section>
  );
}
