import { createElement, type ReactNode } from "react";
import {
  Blocks,
  CalendarDays,
  Film,
  LayoutDashboard,
  PanelTop,
  Scissors,
  Users,
  Video,
  type LucideIcon,
} from "lucide-react";
import type { ShowcaseDensity } from "./components/ShowcaseChrome";
import { AdminShowcase } from "./sections/AdminShowcase";
import { ClipsShowcase } from "./sections/ClipsShowcase";
import { DialogsShowcase } from "./sections/DialogsShowcase";
import { FoundationShowcase } from "./sections/FoundationShowcase";
import { RecordingsShowcase } from "./sections/RecordingsShowcase";
import { StreamsShowcase } from "./sections/StreamsShowcase";
import { UsersShowcase } from "./sections/UsersShowcase";
import { WorksShowcase } from "./sections/WorksShowcase";

export interface ShowcaseComponentAnchor {
  id: string;
  name: string;
  label: string;
}

export interface ShowcaseSectionEntry {
  id: string;
  group: string;
  title: string;
  description: string;
  icon: LucideIcon;
  items: ShowcaseComponentAnchor[];
  render: (props: { density: ShowcaseDensity }) => ReactNode;
}

export interface ShowcaseGroup {
  group: string;
  sections: ShowcaseSectionEntry[];
}

export const SHOWCASE_SECTIONS: ShowcaseSectionEntry[] = [
  {
    id: "works",
    group: "媒体与作品",
    title: "作品",
    description:
      "观影 3 态与游戏 4 态作品封面卡、CoverBadge/Badge 全状态徽标矩阵、封面兜底、紧凑列表行与骨架占位校验。",
    icon: Film,
    items: [
      {
        id: "work-status-badges",
        name: "CoverBadge & Badge",
        label: "全状态徽标矩阵",
      },
      {
        id: "work-card",
        name: "WorkCard · 观影 3 态",
        label: "观影封面卡与兜底",
      },
      {
        id: "work-card-game",
        name: "WorkCard · 游戏 4 态",
        label: "游戏封面卡与摘要",
      },
      { id: "work-compact-row", name: "WorkCompactRow", label: "紧凑作品行" },
      {
        id: "work-card-skeleton",
        name: "WorkCardSkeleton",
        label: "作品骨架占位",
      },
    ],
    render: (props) => createElement(WorksShowcase, props),
  },
  {
    id: "recordings",
    group: "媒体与作品",
    title: "录播视频",
    description:
      "16:9 纵向与左图右文横向录播卡片、骨架占位、追更清单多源切换、精准时间点 / 观看跳转按钮、录播源条目与失效源留档校验。",
    icon: Video,
    items: [
      {
        id: "recording-card-vertical",
        name: "RecordingCard · 纵向卡片",
        label: "16:9 封面详情页卡片",
      },
      {
        id: "recording-card-horizontal",
        name: "RecordingCard · 横向卡片",
        label: "左图右文弹窗卡片",
      },
      {
        id: "recording-card-skeleton",
        name: "RecordingCardSkeleton",
        label: "卡片骨架占位",
      },
      { id: "watchlist-row", name: "WatchlistRow", label: "追更清单行" },
      {
        id: "recording-jump-button",
        name: "RecordingJumpButton",
        label: "精准时间点 / 观看按钮",
      },
      {
        id: "recording-source-row",
        name: "RecordingSourceRow",
        label: "录播源条目",
      },
      {
        id: "recording-missing-notice",
        name: "RecordingMissingNotice",
        label: "缺源与失效提示",
      },
      {
        id: "broken-recordings-disclosure",
        name: "BrokenRecordingsDisclosure",
        label: "失效源折叠留档",
      },
    ],
    render: (props) => createElement(RecordingsShowcase, props),
  },
  {
    id: "clips",
    group: "媒体与作品",
    title: "切片",
    description:
      "切片卡片与行状条目密度响应、缩略图显隐、时长角标边界与骨架占位校验。",
    icon: Scissors,
    items: [
      { id: "clip-card", name: "ClipCard", label: "切片卡片" },
      {
        id: "clip-card-density",
        name: "ClipCard · 密度对照",
        label: "宽松态 vs 紧凑态",
      },
      { id: "clip-row", name: "ClipRow", label: "行状切片条目" },
      {
        id: "clip-card-skeleton",
        name: "ClipCardSkeleton",
        label: "切片骨架占位",
      },
    ],
    render: (props) => createElement(ClipsShowcase, props),
  },
  {
    id: "streams",
    group: "媒体与作品",
    title: "直播记录",
    description:
      "全年 52 周五阶语义热力打卡条、272px 侧栏迷你月历与左图右文紧凑时间轴卡片全形态校验。",
    icon: CalendarDays,
    items: [
      {
        id: "stream-activity-heatmap",
        name: "StreamActivityHeatmap",
        label: "全年 52 周热力图",
      },
      {
        id: "stream-mini-calendar",
        name: "StreamMiniCalendar",
        label: "侧栏迷你月历",
      },
      {
        id: "stream-timeline-card",
        name: "StreamTimelineCard",
        label: "时间轴卡片全形态",
      },
      {
        id: "stream-timeline-card-skeleton",
        name: "StreamTimelineCardSkeleton",
        label: "时间轴骨架占位",
      },
    ],
    render: (props) => createElement(StreamsShowcase, props),
  },
  {
    id: "users",
    group: "人物与用户",
    title: "B 站用户",
    description:
      "无头像轻量胶囊与行内署名、带头像紧凑身份块、前台致谢卡与首字回退校验。",
    icon: Users,
    items: [
      { id: "bili-user-chip", name: "BiliUserChip", label: "轻量胶囊与署名" },
      { id: "bili-user-row", name: "BiliUserRow", label: "紧凑身份行" },
      { id: "bili-user-card", name: "BiliUserCard", label: "前台致谢卡" },
    ],
    render: (props) => createElement(UsersShowcase, props),
  },
  {
    id: "admin",
    group: "后台工作台",
    title: "后台组件",
    description:
      "后台页头与筛选栏、错误重试与空态、危险确认弹窗，以及作品管理卡、收件箱摘要行与录播源行交互校验。",
    icon: LayoutDashboard,
    items: [
      {
        id: "admin-page-header",
        name: "AdminPageHeader",
        label: "页头与筛选栏",
      },
      {
        id: "admin-state-view",
        name: "AdminStateView",
        label: "错误重试与空态",
      },
      {
        id: "admin-confirm-dialog",
        name: "AdminConfirmDialog",
        label: "危险确认弹窗",
      },
      {
        id: "admin-work-card",
        name: "AdminWorkCard",
        label: "作品管理卡片",
      },
      {
        id: "inbox-stream-row",
        name: "InboxStreamRow",
        label: "收件箱摘要行",
      },
      {
        id: "inbox-video-row",
        name: "InboxVideoRow",
        label: "场次录播源行",
      },
    ],
    render: (props) => createElement(AdminShowcase, props),
  },
  {
    id: "foundation",
    group: "基础与浮层",
    title: "状态与骨架",
    description:
      "全站通用错误重试与空态提示，以及追更清单、场次列表与网格卡片骨架在亮/暗主题下的明度校验。",
    icon: Blocks,
    items: [
      { id: "state-view", name: "StateView", label: "错误重试与空态" },
      {
        id: "row-skeletons",
        name: "WatchlistRow & StreamRowSkeleton",
        label: "列表骨架占位",
      },
      {
        id: "grid-skeletons",
        name: "WorkCard & ClipCardSkeleton",
        label: "网格骨架占位",
      },
    ],
    render: (props) => createElement(FoundationShowcase, props),
  },
  {
    id: "dialogs",
    group: "基础与浮层",
    title: "弹窗与浮层",
    description:
      "直播场次宽幅详情弹窗四段结构与多态离线预览，以及后台通用宽幅弹窗壳尺寸与内部滚屏校验。",
    icon: PanelTop,
    items: [
      {
        id: "stream-detail-dialog",
        name: "StreamDetailDialog",
        label: "直播场次详情弹窗",
      },
      {
        id: "admin-modal",
        name: "AdminModal",
        label: "后台通用宽幅弹窗壳",
      },
    ],
    render: (props) => createElement(DialogsShowcase, props),
  },
];

export function getShowcaseGroups(
  sections: readonly ShowcaseSectionEntry[] = SHOWCASE_SECTIONS,
): ShowcaseGroup[] {
  const groupMap = new Map<string, ShowcaseSectionEntry[]>();

  for (const section of sections) {
    const existing = groupMap.get(section.group);
    if (existing) {
      existing.push(section);
    } else {
      groupMap.set(section.group, [section]);
    }
  }

  return Array.from(groupMap.entries()).map(([group, groupedSections]) => ({
    group,
    sections: groupedSections,
  }));
}

export function getShowcaseSectionById(
  sectionId: string | null | undefined,
): ShowcaseSectionEntry {
  if (sectionId) {
    const matched = SHOWCASE_SECTIONS.find(
      (section) => section.id === sectionId,
    );
    if (matched) {
      return matched;
    }
  }
  return SHOWCASE_SECTIONS[0];
}
