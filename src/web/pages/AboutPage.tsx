import { useEffect, useState } from "react";
import { siteConfig } from "@/config/site.config";
import { buildBilibiliSpaceUrl } from "@/shared/bilibili";
import type { PublicAboutDto } from "@/shared/types";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";

const FALLBACK_ABOUT: PublicAboutDto = {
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
  trackedUps: [],
  contributors: [],
};

const OPEN_DATA_CREDITS = [
  {
    name: "Bilibili",
    url: "https://www.bilibili.com/",
    desc: "全部直播录播与切片原稿件承载平台，本站仅提供直达原稿外链。",
  },
  {
    name: "Danmakus",
    url: "https://danmakus.com/",
    desc: "直播开播时间、时长与场次骨架信息参考来源。",
  },
  {
    name: "Bangumi",
    url: "https://bgm.tv/",
    desc: "番剧、剧集与 ACG 作品条目检索及中文译名参考来源。",
  },
  {
    name: "TMDB",
    url: "https://www.themoviedb.org/",
    desc: "电影、剧集与番剧高清横竖海报及集数元数据检索来源。",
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
] as const;

export function AboutPage() {
  const [data, setData] = useState<PublicAboutDto>(FALLBACK_ABOUT);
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
        const payload = (await res.json()) as PublicAboutDto & { ok?: boolean };
        if (payload && payload.site) {
          setData({
            site: payload.site,
            trackedUps: Array.isArray(payload.trackedUps)
              ? payload.trackedUps
              : [],
            contributors: Array.isArray(payload.contributors)
              ? payload.contributors
              : [],
          });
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

  const { site, trackedUps, contributors } = data;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* 区块 1：项目初心与定位 */}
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
          过去 B 站上由同好手工维护的「{site.streamerName}」看剧整理专栏因精力负担较重而停更；本站希望以更轻量的自动化整理与人工审核方式接棒，把看剧、看番、看电影与打游戏的补档脉络持续保存下去。
        </p>
      </section>

      {loadFailed && (
        <div role="status" className="ui-alert-warn text-xs">
          动态致谢名单暂时无法加载，已先展示站点基础说明；稍后刷新页面即可查看完整的录播员与贡献者列表。
        </div>
      )}

      {/* 区块 2：录播员与切片同好致谢 */}
      <section
        aria-labelledby="about-tracked-ups-heading"
        className="ui-card p-6 sm:p-7 space-y-5"
      >
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-line pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="about-tracked-ups-heading"
                className="text-lg font-semibold ui-display-heading"
              >
                录播员与切片同好致谢
              </h2>
              {!loading && (
                <span className="ui-badge font-mono">
                  {trackedUps.length} 位同好
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-ink-secondary">
              衷心感谢每一位长期记录完整录播与剪辑精彩切片的 UP 主；本站仅提供直达 B 站原稿与个人主页的外链。
            </p>
          </div>
        </div>

        {loading ? (
          <div className="ui-panel p-6 text-center text-sm text-ink-muted">
            正在加载录播员与切片同好名单...
          </div>
        ) : trackedUps.length === 0 ? (
          <div className="ui-panel p-6 text-center space-y-1.5">
            <p className="text-sm font-medium text-ink">
              录播员与切片同好名单整理中
            </p>
            <p className="text-xs text-ink-muted">
              随着场次归档推进，愿意展示致谢的录播员与切片同好将在此呈现并直达其 B 站主页。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {trackedUps.map((up) => (
              <a
                key={up.uid}
                href={buildBilibiliSpaceUrl(up.uid)}
                target="_blank"
                rel="noopener noreferrer"
                className="ui-card-interactive p-4 flex items-center gap-3.5 min-w-0 ui-focus-ring"
              >
                <UploaderAvatar url={up.avatarUrl} name={up.name} size="md" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-sm font-semibold text-ink truncate">
                    {up.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={
                        up.role === "archiver"
                          ? "ui-badge ui-badge-accent"
                          : "ui-badge"
                      }
                    >
                      {up.role === "archiver" ? "录播员" : "切片同好"}
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      B 站主页 ↗
                    </span>
                  </div>
                </div>
              </a>
            ))}
          </div>
        )}
      </section>

      {/* 区块 3：贡献者与特别鸣谢 */}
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
              特别感谢原看剧整理专栏作者，以及提供资料、协助测试、整理课代表目录、参与视觉与开发的各位同好。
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
              贡献者与特别鸣谢持续收录中
            </p>
            <p className="text-xs text-ink-muted">
              每一份线索、测试反馈与整理记录都在帮助这份档案走得更久。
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
                  rel="noopener noreferrer"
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

      {/* 区块 4：UP 主拒绝收录（Opt-out）与隐私隐藏通道 */}
      <section
        aria-labelledby="about-optout-heading"
        className="ui-card p-6 sm:p-7 space-y-4 border-line-accent"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="ui-badge ui-badge-warn">UP 主意愿与移除通道</span>
          <span className="ui-badge">一键隐藏 / 永久防复抓</span>
        </div>

        <div className="space-y-2">
          <h2
            id="about-optout-heading"
            className="text-lg font-semibold ui-display-heading"
          >
            不希望展示致谢或收录稿件外链？
          </h2>
          <p className="text-sm text-ink-secondary leading-relaxed">
            {siteConfig.optOutNotice}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="ui-panel p-4 space-y-1.5">
            <p className="text-xs font-semibold text-ink">
              选项一：仅隐藏关于页致谢展示
            </p>
            <p className="text-xs text-ink-secondary leading-relaxed">
              若你允许保留视频外链但希望低调不露面，告知 UID 后我们将在后台立即关闭致谢展示开关。
            </p>
          </div>
          <div className="ui-panel p-4 space-y-1.5">
            <p className="text-xs font-semibold text-ink">
              选项二：彻底移除链接并永久防复抓
            </p>
            <p className="text-xs text-ink-secondary leading-relaxed">
              提供你的 B 站 UID 或指定 BV 号后，后台将一键清理站内所有相关录播、切片与评论目录，并写入防复抓黑名单确保不再收录。
            </p>
          </div>
        </div>

        {siteConfig.repositoryUrl && (
          <div className="pt-1">
            <a
              href={siteConfig.repositoryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-btn-secondary ui-btn-sm"
            >
              前往开源仓库提交移除反馈 ↗
            </a>
          </div>
        )}
      </section>

      {/* 区块 5：运行原则、纯外链合规声明与开放数据鸣谢 */}
      <section
        aria-labelledby="about-principles-heading"
        className="ui-card p-6 sm:p-7 space-y-5"
      >
        <div className="space-y-1">
          <h2
            id="about-principles-heading"
            className="text-lg font-semibold ui-display-heading"
          >
            合规声明与开放数据鸣谢
          </h2>
          <p className="text-xs text-ink-muted">
            明前奶绿非官方粉丝开源索引站，全站零音视频存储与转码，零站内 iframe 嵌入。
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {site.principles.map((principle, idx) => (
            <div
              key={principle}
              className="ui-panel p-3.5 flex items-start gap-3"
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

        <div className="rounded-control border border-line-accent bg-accent-soft p-4 space-y-2">
          <p className="text-xs sm:text-sm text-ink leading-relaxed">
            {site.disclaimer}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="ui-badge ui-badge-accent">
              {site.license} 开源协议
            </span>
            <span className="ui-badge">纯 B 站原稿外链 · 零 iframe</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
          {OPEN_DATA_CREDITS.map((credit) => (
            <a
              key={credit.name}
              href={credit.url}
              target="_blank"
              rel="noopener noreferrer"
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
