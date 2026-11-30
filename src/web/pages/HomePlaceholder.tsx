import { useEffect, useState } from "react";
import { Link } from "react-router";
import { siteConfig } from "@/config/site.config";
import { WORK_CATEGORY_VALUES } from "@/shared/types";
import type { HealthResponse, WorkCategory, WorkStatus } from "@/shared/types";

const CATEGORY_PREVIEW_META: Record<
  WorkCategory,
  { subtitle: string; sample: string }
> = {
  game: {
    subtitle: "主线实况、独立游戏与长期联动",
    sample: "支持 Steam 封面与场次顺序直达",
  },
  movie: {
    subtitle: "真人电影、动画电影 / 剧场版与影评夜",
    sample: "支持 TMDB 16:9 横图与 2:3 海报",
  },
  series: {
    subtitle: "电视剧、特摄剧与纪录片追更",
    sample: "按场次记录「看到第几集」进度",
  },
  anime: {
    subtitle: "TV / Web 连载动画补番",
    sample: "联动 Bangumi 中文译名与总集数",
  },
  other: {
    subtitle: "独立企划、书籍漫画及其他特色内容",
    sample: "灵活收录并保留完整追更脉络",
  },
};

const WORK_STATUS_ORDER: readonly WorkStatus[] = [
  "in_progress",
  "completed",
  "paused",
];

const S2_HIGHLIGHTS = [
  {
    code: "01",
    title: "多维即时筛选与搜索",
    detail:
      "按 5 类大分类、追更状态（正在看 / 已看完 / 暂停）与「仅看有可用录播」组合筛选，并与网址参数双向同步。",
  },
  {
    code: "02",
    title: "4 级渐进精准空降 B 站",
    detail:
      "作品详情页按日期排列追更清单，直跳 B 站原稿件并诚实标注落点精度（独立稿件 / 分 P 直达 / 精确时间空降 / 原稿开头）。",
  },
  {
    code: "03",
    title: "版权缺源诚实留档 + 相关切片",
    detail:
      "即使正片录播因版权下架或暂缺，依然保留作品与直播场次档案，并在底部呈现幸存的相关直播切片。",
  },
] as const;

export function HomePlaceholder() {
  const [health, setHealth] = useState<HealthResponse | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/health", {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as HealthResponse;
        if (data?.ok) setHealth(data);
      })
      .catch(() => {
        // 占位页健康探测静默降级
      });
    return () => controller.abort();
  }, []);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* 顶部主角标头 */}
      <section className="ui-card p-6 sm:p-8 space-y-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="ui-badge ui-badge-accent">
                作品库 · 首页主角
              </span>
              <span className="ui-badge">S2 前台展示建设中</span>
              {health?.d1.connected && (
                <span className="ui-badge ui-badge-ok font-mono">
                  D1 在线 · {health.d1.latencyMs ?? 0}ms
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight ui-display-heading">
              按作品追更 {siteConfig.streamerName} 的看剧与游戏补档
            </h1>

            <p className="text-sm sm:text-base leading-relaxed text-ink-secondary">
              {siteConfig.aboutPurpose}
              当前已完成底层数据重构与后台「审核收件箱」升级，公开作品库与追更详情页将在下一阶段（S2）上线。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link to="/streams" className="ui-btn-secondary">
              查看直播记录预告
            </Link>
            <Link to="/about" className="ui-btn-ghost">
              了解项目与致谢
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-4 border-t border-line">
          {siteConfig.aboutPrinciples.map((principle) => (
            <span key={principle} className="ui-badge">
              {principle}
            </span>
          ))}
        </div>
      </section>

      {/* 5 类作品分类预览 */}
      <section aria-labelledby="categories-preview-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2 px-1">
          <div className="space-y-1">
            <h2
              id="categories-preview-heading"
              className="text-lg font-semibold ui-display-heading"
            >
              5 大作品分类目录
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted">
              覆盖看剧、看番、电影与打游戏全场景，支持 16:9 横版封面与集数进度追踪。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {WORK_STATUS_ORDER.map((status) => (
              <span
                key={status}
                className={
                  status === "in_progress"
                    ? "ui-badge ui-badge-accent"
                    : status === "completed"
                      ? "ui-badge ui-badge-ok"
                      : "ui-badge ui-badge-warn"
                }
              >
                {siteConfig.workStatuses[status].label}
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {WORK_CATEGORY_VALUES.map((cat) => {
            const label = siteConfig.workCategories[cat].label;
            const meta = CATEGORY_PREVIEW_META[cat];
            return (
              <div
                key={cat}
                className="ui-card p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="ui-badge ui-badge-accent">{label}</span>
                    <span className="text-[11px] font-mono text-ink-muted">
                      {cat}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-ink leading-snug">
                    {meta.subtitle}
                  </p>
                </div>
                <p className="text-xs text-ink-muted leading-relaxed pt-2 border-t border-line">
                  {meta.sample}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* S2 上线功能预告 */}
      <section
        aria-labelledby="s2-roadmap-heading"
        className="ui-card p-6 sm:p-7 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4">
          <div className="space-y-1">
            <h2
              id="s2-roadmap-heading"
              className="text-base sm:text-lg font-semibold ui-display-heading"
            >
              S2 作品库体验预告
            </h2>
            <p className="text-xs text-ink-muted">
              全站点击视频一律新开标签页直跳 B 站原稿件，不做站内嵌入播放器。
            </p>
          </div>
          <Link to="/admin" className="ui-btn-secondary ui-btn-sm">
            站长入口：审核收件箱 →
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {S2_HIGHLIGHTS.map((item) => (
            <div key={item.code} className="ui-panel p-4 space-y-2">
              <div className="flex items-center gap-2">
                <span className="ui-timestamp">{item.code}</span>
                <h3 className="text-sm font-semibold text-ink">{item.title}</h3>
              </div>
              <p className="text-xs text-ink-secondary leading-relaxed">
                {item.detail}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
