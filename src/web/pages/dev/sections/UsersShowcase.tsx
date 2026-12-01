import { useState } from "react";
import { Check, ExternalLink, SlidersHorizontal, Users } from "lucide-react";
import {
  BiliUserCard,
  BiliUserChip,
  BiliUserRow,
  type BiliUserIdentity,
} from "@/web/components/domain";
import { Badge, Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  ShowcaseItemBlock,
  ShowcaseSectionHeader,
  type ShowcaseDensity,
} from "../components/ShowcaseChrome";
import { encodeSvgDataUri } from "../sampleData";

export interface UsersShowcaseProps {
  density: ShowcaseDensity;
}

// 本地静态 SVG 头像，仅使用标准 SVG 灰阶命名色，零外部网络请求、零 404
const AVATAR_RECORDER = encodeSvgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
    `<rect width="96" height="96" fill="gainsboro"/>` +
    `<circle cx="48" cy="36" r="17" fill="whitesmoke" stroke="silver" stroke-width="2"/>` +
    `<path d="M20 84c4-16 15-24 28-24s24 8 28 24" fill="whitesmoke" stroke="silver" stroke-width="2"/>` +
    `<rect x="64" y="62" width="18" height="12" rx="3" fill="dimgray"/>` +
    `<polygon points="71,65 77,68 71,71" fill="whitesmoke"/>` +
    `</svg>`,
);

const AVATAR_ARCHIVE = encodeSvgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
    `<rect width="96" height="96" fill="silver"/>` +
    `<rect x="14" y="14" width="68" height="68" rx="34" fill="whitesmoke"/>` +
    `<rect x="28" y="34" width="40" height="8" rx="4" fill="dimgray"/>` +
    `<rect x="28" y="48" width="28" height="6" rx="3" fill="gray"/>` +
    `<rect x="28" y="60" width="20" height="6" rx="3" fill="silver"/>` +
    `</svg>`,
);

const AVATAR_STRESS = encodeSvgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
    `<rect width="96" height="96" fill="dimgray"/>` +
    `<circle cx="48" cy="48" r="30" fill="gainsboro"/>` +
    `<circle cx="48" cy="40" r="10" fill="gray"/>` +
    `<path d="M30 68c4-9 11-13 18-13s14 4 18 13" fill="gray"/>` +
    `</svg>`,
);

const ROW_RECORDER_USER: BiliUserIdentity = {
  name: "奶绿录播组",
  uid: "3546669201656045",
  avatarUrl: AVATAR_RECORDER,
  roleLabel: "录播员",
};

const ROW_CUSTOM_LINK_USER: BiliUserIdentity = {
  name: "青叶时间轴",
  uid: "208259",
  avatarUrl: null,
  linkUrl: "https://space.bilibili.com/208259/dynamic",
  roleLabel: "课代表",
  note: "优先跳转自定义动态页链接，负责一起看分集时间轴与章节校对",
};

const ROW_OVERFLOW_USER: BiliUserIdentity = {
  name: "一个名字非常非常长用于验证紧凑身份行超长昵称省略与弹性布局防撑爆的资深录播归档员",
  uid: "194580231094",
  avatarUrl: AVATAR_STRESS,
  roleLabel: "多机位高码录播员",
  note: "这是一段刻意拉长的贡献备注文案，用于验证在窄视口及右侧操作区并存时依然严格保持单行 truncate 不挤压头像或撑爆容器边界",
};

const CARD_USERS: readonly BiliUserIdentity[] = [
  {
    name: "奶绿录播组",
    uid: "3546669201656045",
    avatarUrl: AVATAR_RECORDER,
    roleLabel: "录播员",
  },
  {
    name: "小绿茶档案馆",
    uid: "208259",
    avatarUrl: AVATAR_ARCHIVE,
    linkUrl: "https://space.bilibili.com/208259/lists",
    roleLabel: "切片与校对",
    note: "长期维护剧集分集落点、补档多源核验与高码率封面归档，并持续补充历史场次目录与失效原稿索引。",
  },
  {
    name: "明前茶客",
    uid: null,
    linkUrl: null,
    avatarUrl: null,
    roleLabel: "匿名贡献者",
    note: "协助整理早期场次文字记录与冷门片单补充；无 UID 且无外链时自动隐藏右上角跳转箭头并退化为静态卡片。",
  },
];

const ROW_SIZES = ["sm", "md", "lg"] as const;

export function UsersShowcase({ density }: UsersShowcaseProps) {
  const isCompact = density === "compact";
  const [selectedRowAction, setSelectedRowAction] = useState(false);

  return (
    <section aria-label="B 站用户与贡献者组件展示" className="min-w-0 space-y-8">
      <ShowcaseSectionHeader
        icon={<Users className="size-4" strokeWidth={1.75} aria-hidden="true" />}
        title="B 站用户与贡献者"
        components="BiliUserChip / BiliUserRow / BiliUserCard"
        description="校验无头像轻量胶囊与行内署名、带头像紧凑身份块、前台致谢卡片的外链降级、首字回退与超长文本防撑爆。"
      />

      <ShowcaseItemBlock
        id="bili-user-chip"
        title="BiliUserChip · 无头像轻量胶囊与行内署名"
        note="pill 态支持有 UID 跳转、无 UID 降级静态文本、超长昵称截断与 interactive={false} 防嵌套；inline 态用于课代表目录署名。"
      >
        <div className="rounded-card border border-line bg-surface divide-y divide-line min-w-0">
          <div className="p-4 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <span className="font-mono text-[11px] text-ink-muted">
                variant=&quot;pill&quot;
              </span>
              <span className="text-xs text-ink-muted">
                有 UID 可点 / 无 UID 静态 / 超长截断 / interactive=false
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <BiliUserChip name="奶绿录播组" uid="3546669201656045" />
              <BiliUserChip name="野生录播员" />
              <BiliUserChip
                name="一个名字非常非常长用于验证胶囊最大宽度省略边界的录播员"
                uid="208259"
              />
              <BiliUserChip
                name="防嵌套静态态（interactive=false）"
                uid="3546669201656045"
                interactive={false}
              />
            </div>
          </div>

          <div className="p-4 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <span className="font-mono text-[11px] text-ink-muted">
                variant=&quot;inline&quot;
              </span>
              <span className="text-xs text-ink-muted">
                模拟课代表目录行内署名（有 UID 悬停下划线 vs 无 UID 静态）
              </span>
            </div>

            <div className="rounded-control border border-line bg-surface-muted/50 px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs min-w-0">
              <span className="font-medium text-ink shrink-0">
                2026-04-12 一起看目录
              </span>
              <BiliUserChip
                variant="inline"
                prefix="整理："
                name="课代表一号"
                uid="3546669201656045"
              />
              <span
                aria-hidden="true"
                className="text-line-strong select-none"
              >
                ·
              </span>
              <BiliUserChip
                variant="inline"
                prefix="整理："
                name="匿名同好"
              />
            </div>
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="bili-user-row"
        title="BiliUserRow · 带头像紧凑身份块"
        note={`覆盖后台列表与弹窗场景：头像 SVG / 首字回退、自定义 linkUrl 优先于 UID、自定义 trailing 以及 sm / md / lg 防撑爆对照（当前密度：${density}）。`}
      >
        <div className="space-y-4 min-w-0">
          <div className="rounded-card border border-line bg-surface px-4 divide-y divide-line min-w-0">
            <div className={cn("min-w-0", isCompact ? "py-2.5" : "py-3.5")}>
              <BiliUserRow
                user={ROW_RECORDER_USER}
                avatarSize={isCompact ? "sm" : "md"}
                meta="关联录播 128 条"
                trailing={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedRowAction((prev) => !prev)}
                  >
                    {selectedRowAction ? (
                      <Check
                        className="size-3.5 text-accent"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <SlidersHorizontal
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    <span>{selectedRowAction ? "已标记主源" : "管理源"}</span>
                  </Button>
                }
              />
            </div>

            <div className={cn("min-w-0", isCompact ? "py-2.5" : "py-3.5")}>
              <BiliUserRow
                user={ROW_CUSTOM_LINK_USER}
                avatarSize={isCompact ? "sm" : "md"}
                trailing={
                  <Badge
                    variant="accent"
                    className="inline-flex items-center gap-1 shrink-0"
                  >
                    <ExternalLink
                      className="size-3"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>linkUrl 优先</span>
                  </Badge>
                }
              />
            </div>
          </div>

          <div className="rounded-card border border-line bg-surface px-4 divide-y divide-line min-w-0">
            {ROW_SIZES.map((size) => (
              <div
                key={size}
                className={cn(
                  "min-w-0 space-y-2",
                  isCompact ? "py-2.5" : "py-3.5",
                )}
              >
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="font-mono text-[11px] text-ink-muted">
                    avatarSize=&quot;{size}&quot; · 超长昵称与超长备注防撑爆
                  </span>
                </div>
                <BiliUserRow
                  user={ROW_OVERFLOW_USER}
                  avatarSize={size}
                  trailing={
                    <Button type="button" variant="ghost" size="sm">
                      详情
                    </Button>
                  }
                />
              </div>
            ))}
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="bili-user-card"
        title="BiliUserCard · 前台致谢卡"
        note="左：有 UID 录播员（整卡可点 + 右上角微位移箭头） / 中：自定义 linkUrl + 2 行贡献说明 / 右：无 UID 与外链（隐藏箭头 + 首字回退）。"
      >
        <div
          className={cn(
            "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 min-w-0",
            isCompact ? "gap-3" : "gap-4",
          )}
        >
          {CARD_USERS.map((user) => (
            <BiliUserCard
              key={user.name}
              user={user}
              avatarSize={isCompact ? "md" : "lg"}
            />
          ))}
        </div>
      </ShowcaseItemBlock>
    </section>
  );
}
