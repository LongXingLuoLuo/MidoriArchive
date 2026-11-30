import { Link } from "react-router";
import { siteConfig } from "@/config/site.config";

const STREAM_FEATURES = [
  {
    code: "01",
    title: "时间线列表 & 月度打卡日历",
    detail:
      "默认按北京时间开播日期倒序回看最近直播，也可切换月度日历直观浏览每月开播记录。",
  },
  {
    code: "02",
    title: "动态快捷标签筛选",
    detail:
      "轻松找回歌回、杂谈、电台、梦境之花、一起看与特殊回等非作品常驻场次，标签词表由后台动态维护。",
  },
  {
    code: "03",
    title: "完整录播池 · 课代表目录 · 切片",
    detail:
      "客观呈现同场全部可用录播源与来源 UP 主、可选课代表时间戳直达目录以及本场相关切片，缺源场次保留档案。",
  },
] as const;

export function StreamsPlaceholder() {
  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="ui-card p-6 sm:p-8 space-y-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="ui-badge ui-badge-accent">
                直播记录 · 时间线入口
              </span>
              <span className="ui-badge">S2 建设预告</span>
              <span className="ui-badge font-mono">{siteConfig.timezone}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight ui-display-heading">
              {siteConfig.streamerName} · 直播时间线与常驻回溯
            </h1>

            <p className="text-sm sm:text-base text-ink-secondary leading-relaxed">
              用于按日期回看最近播了什么，或快速定位歌回、杂谈、梦境之花等非作品常驻场次。公开时间线与月度日历将在 S2 阶段接入已发布场次数据。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link to="/" className="ui-btn-primary">
              返回作品库
            </Link>
            <Link to="/about" className="ui-btn-secondary">
              关于与致谢
            </Link>
          </div>
        </div>

        {/* 动态快捷标签预览 */}
        <div className="ui-panel p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <span>预设快捷筛选标签（后台设置中可随时增删）</span>
            <span className="font-mono">
              {siteConfig.defaultStreamQuickTags.length} 项默认标签
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {siteConfig.defaultStreamQuickTags.map((tag) => (
              <span key={tag} className="ui-badge ui-badge-accent">
                {tag}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="ui-card p-6 sm:p-7 space-y-4">
        <div className="space-y-1 border-b border-line pb-4">
          <h2 className="text-base sm:text-lg font-semibold ui-display-heading">
            即将上线的直播记录能力
          </h2>
          <p className="text-xs text-ink-muted">
            所有视频链接均新开标签页直跳 B 站原稿件，绝不提供站内嵌入播放器。
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {STREAM_FEATURES.map((item) => (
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
