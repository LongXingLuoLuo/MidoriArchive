import { createElement, type ReactNode } from "react";
import {
  Film,
  LayoutDashboard,
  Scissors,
  Users,
  Video,
  type LucideIcon,
} from "lucide-react";
import type { ShowcaseDensity } from "./components/ShowcaseChrome";
import { AdminShowcase } from "./sections/AdminShowcase";
import { ClipsShowcase } from "./sections/ClipsShowcase";
import { RecordingsShowcase } from "./sections/RecordingsShowcase";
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
      "作品封面卡四态徽标、2:3 竖图兜底、紧凑列表行与骨架占位校验。",
    icon: Film,
    items: [
      { id: "work-card", name: "WorkCard", label: "作品封面卡" },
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
      "追更清单多源切换、L1–L4 落点跳转按钮、录播源条目与失效源留档校验。",
    icon: Video,
    items: [
      { id: "watchlist-row", name: "WatchlistRow", label: "追更清单行" },
      {
        id: "recording-jump-button",
        name: "RecordingJumpButton",
        label: "4 级落点按钮",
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
      "切片卡片密度响应、时长角标边界、弹窗紧凑态对照与骨架占位校验。",
    icon: Scissors,
    items: [
      { id: "clip-card", name: "ClipCard", label: "切片卡片" },
      {
        id: "clip-card-density",
        name: "ClipCard · 密度对照",
        label: "宽松态 vs 紧凑态",
      },
      {
        id: "clip-card-skeleton",
        name: "ClipCardSkeleton",
        label: "切片骨架占位",
      },
    ],
    render: (props) => createElement(ClipsShowcase, props),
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
    title: "后台骨架",
    description:
      "后台页头与状态筛选栏、加载失败重试与条件空态、不可逆危险确认弹窗交互校验。",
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
    ],
    render: (props) => createElement(AdminShowcase, props),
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
