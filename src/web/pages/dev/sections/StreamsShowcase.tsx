import { useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import type {
  PublicStreamActivityDayDto,
  PublicStreamSummaryDto,
} from "@/shared/types";
import {
  StreamActivityHeatmap,
  StreamMiniCalendar,
  StreamTimelineCard,
  StreamTimelineCardSkeleton,
} from "@/web/components/domain";
import { Button } from "@/web/components/ui";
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

export interface StreamsShowcaseProps {
  density: ShowcaseDensity;
}

const DEMO_END_DATE = "2026-12-02";

const DEMO_TITLES = [
  "深夜一起看剧连播，今天争取推到关键转折",
  "健身环坏了还是看会吧（顺便补两集番",
  "独立游戏初见实况 · 晚上能打通结局吗",
  "周日歌回放松与弹幕杂谈电台",
  "新番首播同步吐槽 + 经典老片重温",
  "肉鸽爬塔冲高难，今天绝不红温",
  "下饭电影双连场，附带晚间闲聊",
  "跨天通宵解谜推理专场 · 一口气推完真结局（次日凌晨下播）",
  "周末马拉松追番夜 · 跨天连播至清晨",
] as const;

/** 生成确定性 2024–2026 三年模拟出勤数据（1.5h–8.5h 均匀覆盖全部 4 档时长，含跨天通宵场次） */
function buildMockMultiYearActivityDays(): PublicStreamActivityDayDto[] {
  const result: PublicStreamActivityDayDto[] = [];
  const startUtc = new Date(Date.UTC(2024, 0, 1));
  const [endY, endM, endD] = DEMO_END_DATE.split("-").map(Number);
  const endUtc = new Date(Date.UTC(endY, endM - 1, endD));
  const totalDays = Math.round(
    (endUtc.getTime() - startUtc.getTime()) / 86_400_000,
  );

  let seed = 20261202;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  for (let offset = 0; offset <= totalDays; offset++) {
    const d = new Date(startUtc.getTime() + offset * 86_400_000);
    const year = d.getUTCFullYear();
    const dow = (d.getUTCDay() + 6) % 7; // 0=周一 .. 6=周日
    const r = nextRand();

    // 每年略有出勤节奏差异，整体每周约 4–5 天开播
    const yearBias = year === 2024 ? -0.06 : year === 2025 ? 0.02 : 0.04;
    const threshold = (dow >= 4 ? 0.76 : dow === 0 ? 0.42 : 0.62) + yearBias;
    if (r > threshold) continue;

    const rDur = nextRand();
    // 均匀覆盖 1 档(<3h)、2 档(3–5h)、3 档(5–7h)、4 档(≥7h，含跨天长播)
    let hours: number;
    let isMarathon = false;
    if (rDur < 0.22) {
      hours = 1.5 + nextRand() * 1.4;
    } else if (rDur < 0.54) {
      hours = 3.1 + nextRand() * 1.8;
    } else if (rDur < 0.82) {
      hours = 5.1 + nextRand() * 1.8;
    } else {
      hours = 7.1 + nextRand() * 1.5;
      isMarathon = true;
    }

    const totalDurationSec = Math.round(hours * 3600);
    const streamCount = rDur > 0.94 ? 2 : 1;
    const hasActiveVideo = nextRand() > 0.14;
    const titleIdx = isMarathon
      ? nextRand() > 0.5
        ? 7
        : 8
      : Math.floor(nextRand() * 7);

    const dateStr = `${year}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    result.push({
      date: dateStr,
      streamCount,
      totalDurationSec,
      hasActiveVideo,
      topTitle: DEMO_TITLES[titleIdx],
      streamIds:
        streamCount === 2
          ? [`demo-stream-${dateStr}-a`, `demo-stream-${dateStr}-b`]
          : [`demo-stream-${dateStr}`],
    });
  }

  return result;
}

const DEMO_TIMELINE_STREAMS: readonly PublicStreamSummaryDto[] = [
  {
    id: "dev-stream-1",
    streamDate: "2026-11-29",
    startTime: "20:05",
    durationSec: 18120,
    title: "健身环坏了还是看会吧（两部番剧连播 + 晚间闲聊）",
    quickTags: ["看番", "杂谈"],
    externalLiveId: null,
    status: "published",
    createdAt: "2026-11-29T12:05:00Z",
    updatedAt: "2026-11-29T17:10:00Z",
    works: [
      {
        id: "w-1",
        slug: "dev-sample-landscape",
        title: "葬送的芙莉莲",
        category: "anime",
        isCommentary: false,
        coverUrl: LANDSCAPE_COVER_PRIMARY,
        posterUrl: PORTRAIT_POSTER_SAMPLE,
        episodeEnd: 10,
        progressNote: "EP10-10",
      },
      {
        id: "w-2",
        slug: "dev-sample-series",
        title: "甄嬛传",
        category: "series",
        isCommentary: false,
        coverUrl: LANDSCAPE_COVER_SECONDARY,
        posterUrl: null,
        episodeEnd: 9,
        progressNote: "1-9",
      },
    ],
    activeVideoCount: 2,
    totalVideoCount: 2,
    clipCount: 3,
    firstVideoCoverUrl: LANDSCAPE_COVER_SECONDARY,
    allActiveVideosIncomplete: false,
  },
  {
    id: "dev-stream-2",
    streamDate: "2026-11-26",
    startTime: "21:30",
    durationSec: 14760,
    title: "深夜独立游戏初见通关挑战：竖图海报虚化铺底 + 暂缺录播角标校验",
    quickTags: ["游戏"],
    externalLiveId: null,
    status: "published",
    createdAt: "2026-11-26T13:30:00Z",
    updatedAt: "2026-11-26T17:40:00Z",
    works: [
      {
        id: "w-3",
        slug: "dev-sample-game",
        title: "空洞骑士：丝之歌（Hollow Knight: Silksong）",
        category: "game",
        isCommentary: false,
        coverUrl: null,
        posterUrl: PORTRAIT_POSTER_SAMPLE,
        episodeEnd: null,
        progressNote: "初见二周目",
      },
    ],
    activeVideoCount: 0,
    totalVideoCount: 1,
    clipCount: 1,
    firstVideoCoverUrl: null,
    allActiveVideosIncomplete: false,
  },
  {
    id: "dev-stream-3",
    streamDate: "2026-11-21",
    startTime: "22:00",
    durationSec: 6900,
    title: "周五深夜歌回与纯杂谈电台（无作品关联、无封面图时的极简排版占位块）",
    quickTags: ["歌回", "杂谈"],
    externalLiveId: null,
    status: "published",
    createdAt: "2026-11-21T14:00:00Z",
    updatedAt: "2026-11-21T16:00:00Z",
    works: [],
    activeVideoCount: 0,
    totalVideoCount: 0,
    clipCount: 0,
    firstVideoCoverUrl: null,
    allActiveVideosIncomplete: false,
  },
  {
    id: "dev-stream-4",
    streamDate: "2026-11-18",
    startTime: "19:45",
    durationSec: 10800,
    title: "常规单源录播场次（无作品封面时自动回退录播封面，右上角默认单源静默不复读）",
    quickTags: ["杂谈"],
    externalLiveId: null,
    status: "published",
    createdAt: "2026-11-18T11:45:00Z",
    updatedAt: "2026-11-18T14:50:00Z",
    works: [],
    activeVideoCount: 1,
    totalVideoCount: 1,
    clipCount: 0,
    firstVideoCoverUrl: LANDSCAPE_COVER_SECONDARY,
    allActiveVideosIncomplete: false,
  },
];

export function StreamsShowcase({ density }: StreamsShowcaseProps) {
  const mockYearDays = useMemo(() => buildMockMultiYearActivityDays(), []);

  const [heatmapSelectedDate, setHeatmapSelectedDate] = useState<string | null>(
    "2026-11-29",
  );
  const [calendarViewMonth, setCalendarViewMonth] = useState<string>("2026-11");
  const [calendarSelectedDate, setCalendarSelectedDate] = useState<
    string | null
  >(null);
  const [calendarActiveMonth, setCalendarActiveMonth] = useState<string | null>(
    null,
  );
  const [lastOpenedStreamId, setLastOpenedStreamId] = useState<string | null>(
    null,
  );

  return (
    <section aria-label="直播记录组件展示" className="min-w-0 space-y-8">
      <ShowcaseSectionHeader
        icon={
          <CalendarDays
            className="size-4"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        }
        title="直播记录组件"
        components="StreamActivityHeatmap / StreamMiniCalendar / StreamTimelineCard / StreamTimelineCardSkeleton"
        description="覆盖按开播日直播时长着色的多年度热力打卡条（支持近一年 / 自然年切换）、桌面 272px 侧栏 / 移动端 Popover 复用迷你月历（2A 翻月与仅看本月联动），以及作品封面优先的左图右文时间轴卡片全状态。"
      />

      <ShowcaseItemBlock
        id="stream-activity-heatmap"
        title="StreamActivityHeatmap · 2024–2026 多年度时长热力互动演示"
        note={`按开播日直播时长 5 阶着色（未开播 / <3h / 3–5h / 5–7h / ≥7h，跨天计入开播日），内置「近一年 / 2026 / 2025 / 2024」年份切换、悬停固定状态槽与折叠展开（当前密度：${density}）`}
        action={
          <span className="text-xs text-ink-muted tabular-nums">
            {heatmapSelectedDate
              ? `已选：${heatmapSelectedDate}`
              : "未选中日期"}
          </span>
        }
      >
        <StreamActivityHeatmap
          days={mockYearDays}
          endDate={DEMO_END_DATE}
          selectedDate={heatmapSelectedDate}
          onSelectDate={setHeatmapSelectedDate}
          collapsible
          defaultCollapsed={false}
        />
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="stream-mini-calendar"
        title="StreamMiniCalendar · 272px 侧栏迷你月历与 2A 范围交互"
        note="左右翻月仅浏览不强改列表；点「仅看本月」切换整月筛选；点有圆点日期按单日筛选（绿色有可用录播、灰色暂缺录播）"
      >
        <div className="flex flex-col md:flex-row items-start gap-4 min-w-0">
          <div className="w-full max-w-[272px] shrink-0">
            <StreamMiniCalendar
              viewMonth={calendarViewMonth}
              onViewMonthChange={setCalendarViewMonth}
              activityDays={mockYearDays}
              selectedDate={calendarSelectedDate}
              onSelectDate={(date) => {
                setCalendarSelectedDate(date);
                if (date) {
                  setCalendarActiveMonth(null);
                  setCalendarViewMonth(date.slice(0, 7));
                }
              }}
              activeMonth={calendarActiveMonth}
              onToggleFilterMonth={(month) => {
                setCalendarActiveMonth(month);
                if (month) setCalendarSelectedDate(null);
              }}
              onResetRange={() => {
                setCalendarSelectedDate(null);
                setCalendarActiveMonth(null);
              }}
              latestActiveMonth="2026-12"
            />
          </div>

          <div className="flex-1 min-w-0 w-full rounded-card border border-line bg-surface p-4 space-y-2.5 text-xs">
            <p className="font-semibold text-ink">当前联动状态预览</p>
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 tabular-nums">
              <div className="rounded-control bg-surface-muted px-3 py-2">
                <dt className="text-ink-muted">浏览月份 viewMonth</dt>
                <dd className="mt-0.5 font-mono text-ink">
                  {calendarViewMonth}
                </dd>
              </div>
              <div className="rounded-control bg-surface-muted px-3 py-2">
                <dt className="text-ink-muted">按月筛选 activeMonth</dt>
                <dd className="mt-0.5 font-mono text-ink">
                  {calendarActiveMonth ?? "全部时间线"}
                </dd>
              </div>
              <div className="rounded-control bg-surface-muted px-3 py-2">
                <dt className="text-ink-muted">按日筛选 selectedDate</dt>
                <dd className="mt-0.5 font-mono text-ink">
                  {calendarSelectedDate ?? "未指定"}
                </dd>
              </div>
            </dl>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setCalendarViewMonth("2026-10");
                  setCalendarActiveMonth("2026-10");
                  setCalendarSelectedDate(null);
                }}
              >
                模拟筛选 2026-10
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCalendarSelectedDate(null);
                  setCalendarActiveMonth(null);
                }}
              >
                复位全部范围
              </Button>
            </div>
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="stream-timeline-card"
        title="StreamTimelineCard · 左图右文紧凑时间轴卡片全形态"
        note="依次校验：多作品横图+进度+多录播与切片、游戏竖图虚化铺底+暂缺录播暖琥珀角标、纯杂谈无图排版占位、常规单源回退录播封面；整卡可点，作品芯片独立跳转"
        action={
          lastOpenedStreamId ? (
            <span className="font-mono text-xs text-ink-muted">
              最近点击：{lastOpenedStreamId}
            </span>
          ) : undefined
        }
      >
        <div className="max-w-3xl space-y-2.5 min-w-0">
          {DEMO_TIMELINE_STREAMS.map((stream) => (
            <StreamTimelineCard
              key={stream.id}
              stream={stream}
              onOpenDetail={setLastOpenedStreamId}
            />
          ))}
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="stream-timeline-card-skeleton"
        title="StreamTimelineCardSkeleton · 时间轴加载骨架"
        note="与真实左图右文卡片等比例等高对齐，加载态切换零布局跳动"
      >
        <div className="max-w-3xl space-y-2.5 min-w-0">
          <StreamTimelineCardSkeleton count={3} />
        </div>
      </ShowcaseItemBlock>
    </section>
  );
}
