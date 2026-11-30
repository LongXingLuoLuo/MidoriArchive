import { Link } from "react-router";
import { siteConfig } from "@/config/site.config";

const WORKS_MILESTONES = [
  {
    phase: "M2",
    title: "作品档案库 Schema 与后台录入",
    detail:
      "在 D1 建立 works 表（含 slug、分类、别称 aliases_json、进度状态与备注），支持管理员维护作品词条并与直播时间轴关联。",
  },
  {
    phase: "M3",
    title: "分类检索与跨场次进度追踪",
    detail:
      "前台按看剧、打游戏、读书等分类展示作品卡片与当前进度，点击详情可反向查看所有关联直播场次与精确空降节点。",
  },
  {
    phase: "M3",
    title: "外链封面防裂与 URL 筛选同步",
    detail:
      "对可选封面图统一应用 no-referrer 与无图兜底占位卡片，并将分类、进度与搜索关键字双向同步至浏览器 URL。",
  },
] as const;

export function WorksPlaceholder() {
  const workCategories = Object.entries(siteConfig.workCategories);
  const workStatuses = Object.entries(siteConfig.workStatuses);

  return (
    <div className="space-y-6">
      <section className="ui-card p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="ui-badge ui-badge-accent">路由占位 · /works</span>
          <span className="ui-badge">{siteConfig.phase}</span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight ui-display-heading">
          作品档案库
        </h1>

        <p className="text-sm sm:text-base leading-relaxed text-ink-secondary max-w-2xl">
          用于集中追踪 {siteConfig.streamerName}{" "}
          在历次直播中的游戏、番剧、电影、特摄、剧集与书籍进度，串联跨场次的完整观看与游玩轨迹。
          当前页面用于验收 SPA 前端路由切换与直刷回退。
        </p>

        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {workCategories.map(([key, item]) => (
              <span key={key} className="ui-badge ui-badge-accent">
                <span>{item.label}</span>
                <span className="font-mono opacity-75">{key}</span>
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {workStatuses.map(([key, item]) => (
              <span key={key} className="ui-badge">
                <span>{item.label}</span>
                <span className="font-mono text-ink-muted">{key}</span>
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="ui-card p-6 space-y-4">
        <h2 className="text-base font-semibold ui-display-heading">
          Phase 1 后续里程碑职责清单
        </h2>

        <div className="space-y-3">
          {WORKS_MILESTONES.map((item) => (
            <div key={item.title} className="ui-panel p-4 flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <span className="ui-badge ui-badge-accent font-mono">
                  {item.phase}
                </span>
                <h3 className="text-sm font-semibold text-ink">{item.title}</h3>
              </div>
              <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
                {item.detail}
              </p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Link to="/" className="ui-btn-primary">
            返回档案首页
          </Link>
          <Link to="/admin" className="ui-btn-secondary">
            查看管理后台占位
          </Link>
        </div>
      </section>
    </div>
  );
}
