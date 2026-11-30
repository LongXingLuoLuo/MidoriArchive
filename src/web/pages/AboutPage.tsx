import { useEffect, useState } from "react";
import { siteConfig } from "@/config/site.config";
import { buildBilibiliSpaceUrl } from "@/shared/bilibili";
import type { PublicAboutResponse } from "@/shared/types";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";

const FALLBACK_ABOUT: PublicAboutResponse = {
  site: {
    name: siteConfig.name,
    subtitle: siteConfig.subtitle,
    streamerName: siteConfig.streamerName,
    disclaimer: siteConfig.disclaimer,
    license: siteConfig.license,
    timezone: siteConfig.timezone,
    purpose: siteConfig.aboutPurpose,
    principles: siteConfig.aboutPrinciples,
  },
  uploaders: [],
  contributors: [],
};

const OPEN_TECH_CREDITS = [
  {
    name: "Bilibili",
    url: "https://www.bilibili.com/",
    desc: "全部直播录播原稿件承载平台与稿件元信息来源，本站仅提供精确空降外链。",
  },
  {
    name: "TMDB",
    url: "https://www.themoviedb.org/",
    desc: "影视、番剧与剧集高清横竖海报及基础信息检索来源。",
  },
  {
    name: "Bangumi",
    url: "https://bgm.tv/",
    desc: "番剧、书籍、特摄与 ACG 作品条目检索及中文译名参考来源。",
  },
  {
    name: "Steam",
    url: "https://store.steampowered.com/",
    desc: "PC 游戏条目信息、横版封面与发行日期元数据来源。",
  },
  {
    name: "AniList",
    url: "https://anilist.co/",
    desc: "动画作品宽幅横图与高清海报补充数据源。",
  },
  {
    name: "Cloudflare",
    url: "https://www.cloudflare.com/",
    desc: "提供 Workers、D1 数据库与 Access 边缘托管与访问保护基础设施。",
  },
] as const;

export function AboutPage() {
  const [data, setData] = useState<PublicAboutResponse>(FALLBACK_ABOUT);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);

    fetch("/api/public/about", {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = (await res.json()) as PublicAboutResponse;
        if (payload && payload.site) {
          setData(payload);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setLoadFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, []);

  const { site, uploaders, contributors } = data;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* 区块 1：网站说明与建站目的 */}
      <section className="ui-card p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="ui-badge ui-badge-accent">关于与致谢</span>
          <span className="ui-badge">{site.license} 开源项目</span>
          <span className="ui-badge font-mono">{site.timezone}</span>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight ui-display-heading">
            关于 {site.name}
          </h1>
          <p className="text-sm font-medium text-accent">{site.subtitle}</p>
        </div>

        <p className="text-sm sm:text-base text-ink-secondary leading-relaxed max-w-3xl">
          {site.purpose}
        </p>
      </section>

      {/* 区块 2：运行原则与合规声明 */}
      <section
        aria-labelledby="about-principles-heading"
        className="ui-card p-6 sm:p-7 space-y-5"
      >
        <div className="space-y-1">
          <h2
            id="about-principles-heading"
            className="text-lg font-semibold ui-display-heading"
          >
            运行原则与合规声明
          </h2>
          <p className="text-xs text-ink-muted">
            本站以轻量索引与社区透明共创为核心，尊重原内容创作者与每一位录播记录者。
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {site.principles.map((principle, idx) => (
            <div
              key={principle}
              className="ui-panel p-4 flex items-start gap-3"
            >
              <span className="ui-timestamp shrink-0">
                {String(idx + 1).padStart(2, "0")}
              </span>
              <p className="text-sm text-ink leading-relaxed font-medium">
                {principle}
              </p>
            </div>
          ))}
        </div>

        <div className="rounded-control border border-line-accent bg-accent-soft p-4 space-y-2.5">
          <p className="text-xs sm:text-sm text-ink leading-relaxed">
            {site.disclaimer}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="ui-badge ui-badge-accent">
              {site.license} 开源协议
            </span>
            <span className="ui-badge">主播：{site.streamerName}</span>
            <span className="ui-badge">纯外链索引 · 零音视频存储</span>
          </div>
        </div>
      </section>

      {loadFailed && (
        <div role="status" className="ui-alert-warn text-xs">
          动态致谢名单暂时无法加载，已为你展示站点基础说明；稍后刷新页面即可查看完整录播员与贡献者列表。
        </div>
      )}

      {/* 区块 3：录播员致谢墙（动态联动 uploaders，平级展示无权重数字） */}
      <section
        aria-labelledby="about-uploaders-heading"
        className="ui-card p-6 sm:p-7 space-y-5"
      >
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-line pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="about-uploaders-heading"
                className="text-lg font-semibold ui-display-heading"
              >
                录播员致谢墙
              </h2>
              {!loading && (
                <span className="ui-badge font-mono">
                  {uploaders.length} 位记录者
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-ink-secondary">
              衷心感谢每一位用爱发电、坚持记录与保存 {site.streamerName} 过往直播的录播员与补档伙伴。
            </p>
          </div>
        </div>

        {loading ? (
          <div className="ui-panel p-6 text-center text-sm text-ink-muted">
            正在加载录播员致谢名单...
          </div>
        ) : uploaders.length === 0 ? (
          <div className="ui-panel p-6 text-center space-y-1.5">
            <p className="text-sm font-medium text-ink">录播员致谢名单整理中</p>
            <p className="text-xs text-ink-muted">
              随着场次归档推进，参与记录与补档的各位 UP 主将在此一一呈现并直达其 B 站空间。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {uploaders.map((uploader) => (
              <a
                key={uploader.id}
                href={buildBilibiliSpaceUrl(uploader.uid)}
                target="_blank"
                rel="noreferrer"
                className="ui-card-interactive p-4 flex items-center gap-3.5 min-w-0 ui-focus-ring"
              >
                <UploaderAvatar
                  url={uploader.avatarUrl}
                  name={uploader.name}
                  size="md"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-sm font-semibold text-ink truncate">
                    {uploader.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="ui-badge ui-badge-accent">
                      {siteConfig.sourceTypes[uploader.defaultSourceType].label}
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      B 站空间 ↗
                    </span>
                  </div>
                </div>
              </a>
            ))}
          </div>
        )}
      </section>

      {/* 区块 4：贡献者与特别鸣谢（动态联动 contributors） */}
      <section
        aria-labelledby="about-contributors-heading"
        className="ui-card p-6 sm:p-7 space-y-5"
      >
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-line pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="about-contributors-heading"
                className="text-lg font-semibold ui-display-heading"
              >
                贡献者与特别鸣谢
              </h2>
              {!loading && contributors.length > 0 && (
                <span className="ui-badge font-mono">
                  {contributors.length} 位伙伴
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-ink-secondary">
              感谢参与时间轴整理、资料校对、补档线索提供以及站点建设维护的每一位社区伙伴。
            </p>
          </div>
        </div>

        {loading ? (
          <div className="ui-panel p-6 text-center text-sm text-ink-muted">
            正在加载贡献者名单...
          </div>
        ) : contributors.length === 0 ? (
          <div className="ui-panel p-6 text-center space-y-1.5">
            <p className="text-sm font-medium text-ink">
              贡献者名单持续收录中
            </p>
            <p className="text-xs text-ink-muted">
              欢迎课代表与热心观众共同完善时间轴与作品归档记录。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {contributors.map((item) => {
              const href =
                item.linkUrl ||
                (item.uid ? buildBilibiliSpaceUrl(item.uid) : null);

              const inner = (
                <>
                  <UploaderAvatar
                    url={item.avatarUrl}
                    name={item.name}
                    size="md"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-ink truncate">
                        {item.name}
                      </span>
                      <span className="ui-badge ui-badge-accent shrink-0">
                        {item.role}
                      </span>
                    </div>
                    {item.contributionNote && (
                      <p className="text-xs text-ink-secondary line-clamp-2 leading-relaxed">
                        {item.contributionNote}
                      </p>
                    )}
                    {href && (
                      <p className="text-[11px] text-accent">
                        {item.linkUrl ? "访问主页 ↗" : "B 站主页 ↗"}
                      </p>
                    )}
                  </div>
                </>
              );

              return href ? (
                <a
                  key={item.id}
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="ui-card-interactive p-4 flex items-start gap-3.5 min-w-0 ui-focus-ring"
                >
                  {inner}
                </a>
              ) : (
                <div
                  key={item.id}
                  className="ui-panel p-4 flex items-start gap-3.5 min-w-0"
                >
                  {inner}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 区块 5：开放数据与技术鸣谢 */}
      <section
        aria-labelledby="about-tech-heading"
        className="ui-card p-6 sm:p-7 space-y-4"
      >
        <div className="space-y-1">
          <h2
            id="about-tech-heading"
            className="text-base font-semibold ui-display-heading"
          >
            开放数据与技术鸣谢
          </h2>
          <p className="text-xs text-ink-muted">
            本站作品元数据检索、封面拉取与边缘部署依托以下开放接口与基础设施服务。
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {OPEN_TECH_CREDITS.map((credit) => (
            <a
              key={credit.name}
              href={credit.url}
              target="_blank"
              rel="noreferrer"
              className="ui-card-interactive p-3.5 space-y-1 block ui-focus-ring"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink">{credit.name}</p>
                <span className="text-[11px] text-ink-muted" aria-hidden="true">
                  ↗
                </span>
              </div>
              <p className="text-xs text-ink-secondary leading-relaxed">
                {credit.desc}
              </p>
            </a>
          ))}
        </div>

        <p className="text-xs font-mono text-ink-muted pt-2 border-t border-line leading-relaxed">
          This product uses the TMDB API but is not endorsed or certified by TMDB.
        </p>
      </section>
    </div>
  );
}
