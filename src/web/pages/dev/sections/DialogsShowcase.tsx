import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Loader2,
  Maximize2,
  PanelTop,
} from "lucide-react";
import type { PublicStreamDetailDto } from "@/shared/types";
import { StreamDetailDialog } from "@/web/components/domain";
import { Badge, Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { AdminModal, type AdminModalProps } from "@/web/pages/admin/AdminModal";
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

export interface DialogsShowcaseProps {
  density: ShowcaseDensity;
}

type StreamDialogPreviewMode = "full" | "loading" | "error" | null;
type AdminModalSizeKey = NonNullable<AdminModalProps["size"]>;

const ADMIN_MODAL_SIZES: readonly {
  key: AdminModalSizeKey;
  label: string;
  widthNote: string;
  scene: string;
}[] = [
  {
    key: "sm",
    label: "sm",
    widthNote: "max-w-md",
    scene: "轻量表单 / 快捷确认",
  },
  {
    key: "md",
    label: "md",
    widthNote: "max-w-2xl",
    scene: "默认宽幅 / 常规编辑壳",
  },
  {
    key: "lg",
    label: "lg",
    widthNote: "max-w-4xl",
    scene: "超宽编辑 / 场次多列审校",
  },
];

const SAMPLE_STREAM_DETAIL: PublicStreamDetailDto = {
  id: "dev-stream-detail-1",
  streamDate: "2026-04-12",
  startTime: "20:00",
  durationSec: 11520,
  title: "周末一起看《甄嬛传》高能夜 + 午夜彩蛋赏析与点歌杂谈回",
  quickTags: ["一起看", "高能回", "深夜杂谈"],
  externalLiveId: null,
  status: "published",
  createdAt: "2026-04-12T12:00:00Z",
  updatedAt: "2026-04-13T02:15:00Z",
  works: [
    {
      streamId: "dev-stream-detail-1",
      workId: "dev-work-1",
      episodeEnd: 18,
      progressNote: "EP17-18 滴血验亲高能段",
      sortOrder: 0,
      createdAt: "2026-04-12T12:00:00Z",
      updatedAt: "2026-04-12T12:00:00Z",
      work: {
        id: "dev-work-1",
        slug: "dev-sample-landscape",
        category: "series",
        isCommentary: false,
        title: "甄嬛传 · 16:9 标准横图与追更进度",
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
    },
    {
      streamId: "dev-stream-detail-1",
      workId: "dev-work-2",
      episodeEnd: 2,
      progressNote: "补看片尾加映彩蛋与原声带赏析",
      sortOrder: 1,
      createdAt: "2026-04-12T12:00:00Z",
      updatedAt: "2026-04-12T12:00:00Z",
      work: {
        id: "dev-work-2",
        slug: "dev-sample-poster-long-title",
        category: "movie",
        isCommentary: false,
        title: "午夜加映剧场版（2:3 竖版海报居中兜底校验）",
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
        updatedAt: "2026-04-12T12:00:00Z",
      },
    },
  ],
  videos: [
    {
      id: "dev-dialog-vid-1",
      partIndex: null, partLabel: null,
      sortOrder: null, isIncomplete: false, incompleteNote: null,
      streamId: "dev-stream-detail-1",
      bvid: "BV1xx411c7mD",
      title: "【明前奶绿高码录播】2026-04-12 一起看甄嬛传 + 深夜杂谈全程 3P",
      uploaderUid: "3546669201656045",
      uploaderName: "奶绿录播组",
      coverUrl: LANDSCAPE_COVER_PRIMARY,
      availability: "active",
      pages: [
        { page: 1, part: "P1 开场杂谈与热身", durationSec: 2100 },
        { page: 2, part: "P2 一起看甄嬛传 EP17-18", durationSec: 5820 },
        { page: 3, part: "P3 午夜彩蛋赏析与晚安点歌", durationSec: 3600 },
      ],
      workAnchors: {
        "dev-work-1": { level: 3, page: 2, startSec: 860 },
        "dev-work-2": { level: 2, page: 3 },
      },
      chapterNotes: {
        authorName: "热心课代表小茶",
        authorUid: "208259",
        items: [
          { page: 1, startSec: 120, title: "开场打招呼与本周追剧预告" },
          { page: 1, startSec: 1385, title: "弹幕投票选定深夜加映彩蛋" },
          { page: 2, startSec: 860, title: "一起看正片开始：EP17 关键伏笔" },
          { page: 2, startSec: 3420, title: "滴血验亲名场面全场弹幕沸腾" },
          { page: 3, startSec: 410, title: "午夜剧场版配乐与镜头拉片赏析" },
          { page: 3, startSec: 2790, title: "深夜晚安点歌回与下播道别" },
        ],
      },
      lastCheckedAt: "2026-04-13T04:00:00Z",
      createdAt: "2026-04-13T01:00:00Z",
      updatedAt: "2026-04-13T04:00:00Z",
    },
    {
      id: "dev-dialog-vid-2",
      partIndex: null, partLabel: null,
      sortOrder: null, isIncomplete: true, incompleteNote: "录播 68分 / 直播 248分",
      streamId: "dev-stream-detail-1",
      bvid: "BV1yy411c7mE",
      title: "【明前奶绿补档备源】2026-04-12 晚间场双 P 弹幕精校版",
      uploaderUid: "208259",
      uploaderName: "小绿茶档案馆",
      coverUrl: LANDSCAPE_COVER_SECONDARY,
      availability: "active",
      pages: [
        { page: 1, part: "P1 上半场", durationSec: 5400 },
        { page: 2, part: "P2 下半场", durationSec: 6120 },
      ],
      workAnchors: {
        "dev-work-1": { level: 2, page: 1 },
      },
      chapterNotes: null,
      lastCheckedAt: "2026-04-13T04:00:00Z",
      createdAt: "2026-04-13T01:20:00Z",
      updatedAt: "2026-04-13T04:00:00Z",
    },
    {
      id: "dev-dialog-vid-3",
      partIndex: null, partLabel: null,
      sortOrder: null, isIncomplete: false, incompleteNote: null,
      streamId: "dev-stream-detail-1",
      bvid: "BV1zz411c7mF",
      title: "【已失效原稿】2026-04-12 首版直录（因版权片段下架）",
      uploaderUid: null,
      uploaderName: "历史录播员",
      coverUrl: null,
      availability: "broken",
      pages: [{ page: 1, part: "P1 全程", durationSec: 11200 }],
      workAnchors: {},
      chapterNotes: null,
      lastCheckedAt: "2026-04-14T08:00:00Z",
      createdAt: "2026-04-13T00:40:00Z",
      updatedAt: "2026-04-14T08:00:00Z",
    },
    {
      id: "dev-dialog-vid-4",
      partIndex: null, partLabel: null,
      sortOrder: null, isIncomplete: false, incompleteNote: null,
      streamId: "dev-stream-detail-1",
      bvid: "BV1aa411c7mA",
      title: "【已失效备档】2026-04-12 副机位音频回溯（稿件已自删）",
      uploaderUid: null,
      uploaderName: "备用归档机",
      coverUrl: null,
      availability: "broken",
      pages: [{ page: 1, part: "P1 音频档", durationSec: 11100 }],
      workAnchors: {},
      chapterNotes: null,
      lastCheckedAt: "2026-04-14T08:00:00Z",
      createdAt: "2026-04-13T00:50:00Z",
      updatedAt: "2026-04-14T08:00:00Z",
    },
  ],
  clips: [
    {
      id: "dev-dialog-clip-1",
      bvid: "BV1xx411c7mD",
      workId: "dev-work-1",
      streamId: "dev-stream-detail-1",
      title: "【切片】三分钟精剪滴血验亲名场面：弹幕瞬间刷屏",
      uploaderUid: "110011",
      uploaderName: "奶绿切片机",
      coverUrl: LANDSCAPE_COVER_SECONDARY,
      durationSec: 222,
      pubDate: "2026-04-13T12:00:00Z",
      availability: "active",
      createdAt: "2026-04-13T12:00:00Z",
      updatedAt: "2026-04-13T12:00:00Z",
    },
    {
      id: "dev-dialog-clip-2",
      bvid: "BV1yy411c7mE",
      workId: "dev-work-1",
      streamId: "dev-stream-detail-1",
      title: "【切片】深夜配乐拉片与爆笑吐槽合集（长标题两行截断验证）",
      uploaderUid: "220022",
      uploaderName: "茶水间手工剪辑",
      coverUrl: LANDSCAPE_COVER_PRIMARY,
      durationSec: 648,
      pubDate: "2026-04-13T15:30:00Z",
      availability: "active",
      createdAt: "2026-04-13T15:30:00Z",
      updatedAt: "2026-04-13T15:30:00Z",
    },
    {
      id: "dev-dialog-clip-3",
      bvid: "BV1zz411c7mF",
      workId: "dev-work-2",
      streamId: "dev-stream-detail-1",
      title: "【切片】晚安点歌回清唱片段（无封面图兜底态验证）",
      uploaderUid: null,
      uploaderName: "极简切片站",
      coverUrl: null,
      durationSec: 185,
      pubDate: "2026-04-13T18:00:00Z",
      availability: "active",
      createdAt: "2026-04-13T18:00:00Z",
      updatedAt: "2026-04-13T18:00:00Z",
    },
    {
      id: "dev-dialog-clip-4",
      bvid: "BV1aa411c7mA",
      workId: null,
      streamId: "dev-stream-detail-1",
      title: "【切片】开场十分钟闲聊与本周歌单剧透",
      uploaderUid: "330033",
      uploaderName: "晚间茶话会",
      coverUrl: LANDSCAPE_COVER_SECONDARY,
      durationSec: 594,
      pubDate: "2026-04-13T20:10:00Z",
      availability: "active",
      createdAt: "2026-04-13T20:10:00Z",
      updatedAt: "2026-04-13T20:10:00Z",
    },
  ],
};

const MODAL_SCROLL_ROWS = Array.from({ length: 16 }, (_, index) => {
  const num = index + 1;
  return {
    id: `row-${num}`,
    code: `REC-${String(num).padStart(2, "0")}`,
    title:
      num % 3 === 0
        ? `待校验录播源 #${num} · 多 P 分段与课代表时间戳核对条目`
        : `归档场次审校记录 #${num} · 关联作品进度与可用性巡检结果`,
    meta:
      num % 4 === 0
        ? "需复核落点 · P2 14:20"
        : num % 2 === 0
          ? "已匹配主源 · 正常可用"
          : "自动入列草稿 · 待人工确认",
  };
});

export function DialogsShowcase({ density }: DialogsShowcaseProps) {
  const isCompact = density === "compact";

  const [streamMode, setStreamMode] = useState<StreamDialogPreviewMode>(null);
  const [streamFeedback, setStreamFeedback] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [modalSize, setModalSize] = useState<AdminModalSizeKey>("md");
  const [modalOpen, setModalOpen] = useState(false);
  const [modalFeedback, setModalFeedback] = useState<string | null>(null);

  const currentModalSizeMeta =
    ADMIN_MODAL_SIZES.find((item) => item.key === modalSize) ??
    ADMIN_MODAL_SIZES[1];

  const handleStreamRetry = () => {
    const nextAttempt = retryCount + 1;
    setRetryCount(nextAttempt);
    setStreamMode("full");
    setStreamFeedback(
      `已响应第 ${nextAttempt} 次重试请求，零网络请求切换为完整场次详情预览。`,
    );
  };

  return (
    <section aria-label="大弹窗与浮层展示" className="min-w-0 space-y-8">
      <ShowcaseSectionHeader
        icon={
          <PanelTop className="size-4" strokeWidth={1.75} aria-hidden="true" />
        }
        title="大弹窗与浮层"
        components="StreamDetailDialog / AdminModal"
        description="零网络请求真实拉起全站场次宽幅详情弹窗与后台通用宽幅弹窗壳，校验固定页头/页脚、细滚动条正文滚动、失效源折叠与键盘 Esc 关闭行为。"
      />

      <ShowcaseItemBlock
        id="stream-detail-dialog"
        title="StreamDetailDialog · 直播场次宽幅详情弹窗"
        note="点击下方 3 个按钮即可离线零请求预览完整详情（含关联作品、可用/折叠失效录播、课代表目录、双列切片）、骨架加载态与失败重试态。"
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
              size={isCompact ? "sm" : "default"}
              onClick={() => {
                setStreamMode("full");
                setStreamFeedback(null);
              }}
            >
              <Eye className="size-4" strokeWidth={1.75} aria-hidden="true" />
              <span>预览完整详情（含作品 / 录播 / 目录 / 切片）</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size={isCompact ? "sm" : "default"}
              onClick={() => {
                setStreamMode("loading");
                setStreamFeedback(null);
              }}
            >
              <Loader2
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>预览加载骨架态</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size={isCompact ? "sm" : "default"}
              onClick={() => {
                setStreamMode("error");
                setStreamFeedback(null);
              }}
            >
              <AlertTriangle
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>预览加载失败重试态</span>
            </Button>
          </div>

          {streamFeedback ? (
            <div
              role="status"
              className="rounded-control border border-line-accent bg-accent-soft px-3.5 py-2.5 flex items-center gap-2 text-xs text-ink min-w-0"
            >
              <CheckCircle2
                className="size-4 shrink-0 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="min-w-0 break-words">{streamFeedback}</span>
            </div>
          ) : (
            <p className="text-xs text-ink-muted leading-relaxed">
              完整态包含 2 部关联作品、2 条可用多 P 录播 + 2 条折叠失效源、6 条课代表时间轴目录与 4 张双列紧凑切片卡；在失败态中点击「重试」会直接切回完整详情。
            </p>
          )}
        </div>

        <StreamDetailDialog
          open={streamMode !== null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              setStreamMode(null);
            }
          }}
          detail={streamMode === "full" ? SAMPLE_STREAM_DETAIL : null}
          loading={streamMode === "loading"}
          error={
            streamMode === "error"
              ? "无法读取该场次详情（模拟 504 网关超时），点击重试将切换至本地完整示例数据。"
              : null
          }
          onRetry={handleStreamRetry}
          onNavigateWork={() => {
            setStreamMode(null);
            setStreamFeedback("已触发关联作品跳转并关闭场次详情弹窗。");
          }}
        />
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="admin-modal"
        title="AdminModal · 通用宽幅弹窗壳"
        note="切换 AdminModal 支持的 3 档宽度（sm / md / lg，分别映射到 max-w-md / max-w-2xl / max-w-4xl）并打开长内容滚屏演示，校验固定头尾与 Esc 关闭。"
      >
        <div
          className={cn(
            "rounded-card border border-line bg-surface space-y-4 min-w-0",
            isCompact ? "p-4" : "p-5",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
            <div
              role="radiogroup"
              aria-label="选择 AdminModal 宽度档位"
              className="flex flex-wrap items-center gap-1.5 min-w-0"
            >
              {ADMIN_MODAL_SIZES.map((option) => {
                const isSelected = option.key === modalSize;
                return (
                  <button
                    key={option.key}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setModalSize(option.key)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-pill border px-3 py-1 text-xs transition-colors duration-150 cursor-pointer ui-focus-ring",
                      isSelected
                        ? "border-line-accent bg-accent-soft text-accent font-medium"
                        : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink",
                    )}
                  >
                    <span className="font-mono font-semibold">
                      {option.label}
                    </span>
                    <span
                      className={cn(
                        "font-mono text-[11px]",
                        isSelected ? "text-accent" : "text-ink-muted",
                      )}
                    >
                      {option.widthNote}
                    </span>
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              size={isCompact ? "sm" : "default"}
              onClick={() => {
                setModalOpen(true);
                setModalFeedback(null);
              }}
            >
              <Maximize2
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>打开滚屏演示弹窗</span>
            </Button>
          </div>

          <div className="rounded-control border border-line bg-surface-muted/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
            <span className="text-ink-secondary min-w-0 break-words">
              当前档位：
              <strong className="font-mono font-medium text-ink mx-1">
                size=&quot;{currentModalSizeMeta.label}&quot;
              </strong>
              （{currentModalSizeMeta.widthNote} · {currentModalSizeMeta.scene}）
            </span>
            {modalFeedback ? (
              <Badge variant="accent" className="shrink-0">
                {modalFeedback}
              </Badge>
            ) : (
              <span className="font-mono text-[11px] text-ink-muted shrink-0">
                支持 Esc 关闭与焦点回返
              </span>
            )}
          </div>
        </div>

        <AdminModal
          open={modalOpen}
          onClose={() => {
            setModalOpen(false);
            setModalFeedback(
              `已关闭 AdminModal（size="${currentModalSizeMeta.label}"），焦点已返回触发按钮。`,
            );
          }}
          title={`滚屏演示弹窗 · size="${currentModalSizeMeta.label}"`}
          subtitle={`当前映射容器宽度 ${currentModalSizeMeta.widthNote}；请尝试滚动下方长列表，确认顶部标题栏与底部操作栏始终固定，并按 Esc 键验证关闭。`}
          size={modalSize}
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setModalOpen(false);
                  setModalFeedback("已点击底部「取消」关闭演示弹窗。");
                }}
              >
                取消
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setModalOpen(false);
                  setModalFeedback(
                    `已确认提交演示更改（档位 ${currentModalSizeMeta.label}）并关闭弹窗。`,
                  );
                }}
              >
                确认并保存
              </Button>
            </>
          }
        >
          <div className="space-y-4 min-w-0">
            <div className="rounded-control border border-line bg-surface-muted/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-ink-secondary">
                共生成 {MODAL_SCROLL_ROWS.length} 条模拟审校记录以触发正文内部细滚动条
              </span>
              <Badge variant="default">max-h-[86vh] 内部滚动</Badge>
            </div>

            <div className="rounded-control border border-line bg-surface divide-y divide-line overflow-hidden">
              {MODAL_SCROLL_ROWS.map((row) => (
                <div
                  key={row.id}
                  className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 min-w-0"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[11px] text-ink-muted shrink-0 tabular-nums">
                      {row.code}
                    </span>
                    <span className="text-xs font-medium text-ink truncate">
                      {row.title}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-ink-muted shrink-0 tabular-nums">
                    {row.meta}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </AdminModal>
      </ShowcaseItemBlock>
    </section>
  );
}
