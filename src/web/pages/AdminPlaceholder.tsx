import { Link } from "react-router";
import { siteConfig } from "@/config/site.config";

const ADMIN_MILESTONES = [
  {
    phase: "M2",
    title: "Cloudflare Access 与 Worker JWT 鉴权保护",
    detail:
      "所有 /admin/* 页面与 /api/admin/* 接口均受零信任访问控制保护，由边缘 Worker 服务端校验 Access JWT 签名。",
  },
  {
    phase: "M2",
    title: "场次、多录播源、时间轴与作品全量 CRUD",
    detail:
      "支持草稿/发布/归档状态流转、多源优先级与可用性管理，并内置“课代表”时间轴文本规则解析导入器与 search_text 维护。",
  },
  {
    phase: "M4",
    title: "粉丝提交审核队列（Community Intake）",
    detail:
      "审核失效源上报、野生补档、时间轴纠错与高光线索；支持一键采纳落库或驳回留痕，确保未审提交绝不污染主表。",
  },
] as const;

export function AdminPlaceholder() {
  return (
    <div className="space-y-6">
      <section className="ui-card p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="ui-badge ui-badge-warn">受保护路由占位 · /admin</span>
          <span className="ui-badge">{siteConfig.phase}</span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight ui-display-heading">
          Admin Studio 管理后台
        </h1>

        <p className="text-sm sm:text-base leading-relaxed text-ink-secondary max-w-2xl">
          面向站点维护者的档案录入与审核工作台。所有内容发布与社区投稿采纳均需经人工审校把关，
          当前页面用于验收管理端路由入口与静态资源回退机制。
        </p>

        <div className="ui-panel p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-secondary">
          <span>
            数据读写隔离边界：粉丝免登录提交仅进入{" "}
            <code className="font-mono text-ink">submissions</code>{" "}
            待审队列，必须经后台审核后方可写入线上主表。
          </span>
          <span className="ui-badge ui-badge-ok">人工把关发布</span>
        </div>
      </section>

      <section className="ui-card p-6 space-y-4">
        <h2 className="text-base font-semibold ui-display-heading">
          Phase 1 后续里程碑职责清单
        </h2>

        <div className="space-y-3">
          {ADMIN_MILESTONES.map((item) => (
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
          <Link to="/works" className="ui-btn-secondary">
            查看作品档案占位
          </Link>
        </div>
      </section>
    </div>
  );
}
