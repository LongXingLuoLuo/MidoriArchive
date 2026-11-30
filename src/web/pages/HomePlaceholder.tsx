import { useCallback, useEffect, useRef, useState } from "react";
import { siteConfig } from "@/config/site.config";
import type { HealthResponse, ThemeId } from "@/shared/types";
import { useTheme } from "@/web/hooks/useTheme";

type HealthState =
  | { status: "loading"; data: HealthResponse | null; error: null }
  | { status: "ready"; data: HealthResponse; error: null }
  | { status: "error"; data: HealthResponse | null; error: string };

interface DemoSegment {
  id: string;
  timestamp: string;
  categoryLabel: string;
  title: string;
  workTag?: string;
  isHighlight?: boolean;
}

const DEMO_SEGMENTS: readonly DemoSegment[] = [
  {
    id: "seg-1",
    timestamp: "P1 00:14:20",
    categoryLabel: "杂谈",
    title: "开播聊近期书单与本周排期安排",
  },
  {
    id: "seg-2",
    timestamp: "P1 01:12:30",
    categoryLabel: "看剧",
    title: "一起看第 4 集 · 片尾伏笔逐帧复盘名场面",
    workTag: "示例剧集档案",
    isHighlight: true,
  },
  {
    id: "seg-3",
    timestamp: "P2 00:42:05",
    categoryLabel: "打游戏",
    title: "主线 Boss 二阶段初见通关实况",
    workTag: "示例游戏进度",
  },
];

function formatHealthTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toLocaleTimeString("zh-CN", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function HomePlaceholder() {
  const { theme, setTheme, themes } = useTheme();
  const [healthState, setHealthState] = useState<HealthState>({
    status: "loading",
    data: null,
    error: null,
  });
  const [previewNotice, setPreviewNotice] = useState<string>(
    "当前为 M1 静态样式演示，M3 阶段将接入真实 B 站外链空降与侧滑抽屉。"
  );
  const abortRef = useRef<AbortController | null>(null);

  const checkHealth = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setHealthState((prev) => ({
      status: "loading",
      data: prev.data,
      error: null,
    }));

    try {
      const response = await fetch("/api/health", {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });

      const text = await response.text();
      let payload: HealthResponse | null = null;
      try {
        payload = JSON.parse(text) as HealthResponse;
      } catch {
        payload = null;
      }

      if (!response.ok || !payload) {
        setHealthState({
          status: "error",
          data: payload,
          error: `健康检查响应异常（HTTP ${response.status}）`,
        });
        return;
      }

      setHealthState({
        status: "ready",
        data: payload,
        error: null,
      });
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      const message =
        err instanceof Error ? err.message : "无法连接到 /api/health 接口";
      setHealthState((prev) => ({
        status: "error",
        data: prev.data,
        error: message,
      }));
    }
  }, []);

  useEffect(() => {
    void checkHealth();
    return () => {
      abortRef.current?.abort();
    };
  }, [checkHealth]);

  const activeThemeMeta =
    themes.find((item) => item.id === theme) ?? themes[0];

  const streamCategoryEntries = Object.entries(siteConfig.streamCategories);
  const workCategoryEntries = Object.entries(siteConfig.workCategories);
  const sourceTypeEntries = Object.entries(siteConfig.sourceTypes);
  const workStatusEntries = Object.entries(siteConfig.workStatuses);

  const handleThemeSelect = (nextTheme: ThemeId) => {
    setTheme(nextTheme);
  };

  const healthData = healthState.data;
  const isHealthy =
    healthState.status === "ready" &&
    Boolean(healthData?.ok) &&
    Boolean(healthData?.d1.connected);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* 顶部简要标头 */}
      <section className="ui-card p-6 sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="ui-badge ui-badge-accent">
                {siteConfig.phase}
              </span>
              <span className="ui-badge">
                主播：{siteConfig.streamerName}
              </span>
              {activeThemeMeta && (
                <span className="ui-badge font-mono">
                  data-theme=&quot;{activeThemeMeta.id}&quot;
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight ui-display-heading">
              {siteConfig.name} · 直播档案索引底座
            </h1>

            <p className="text-sm sm:text-base leading-relaxed text-ink-secondary">
              面向 {siteConfig.streamerName} 过往直播记录的系统化索引与时间轴空降站。
              当前为 M1 工程底座阶段，聚焦于 Worker 与 D1 连通、站点配置解耦及三层
              Design Tokens 无痛换肤架构验收。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="ui-badge ui-badge-ok">纯外链空降</span>
            <span className="ui-badge ui-badge-ok">零音视频存储</span>
            <span className="ui-badge ui-badge-accent">Token 换肤就绪</span>
          </div>
        </div>
      </section>

      {/* 核心状态与配置双栏 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 卡片 1：运行时连通性 */}
        <section
          aria-labelledby="health-heading"
          className="ui-card p-5 sm:p-6 lg:col-span-5 flex flex-col justify-between gap-5"
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="health-heading"
                  className="text-base font-semibold ui-display-heading"
                >
                  运行时连通性
                </h2>
                <p className="mt-0.5 text-xs text-ink-muted font-mono">
                  GET /api/health
                </p>
              </div>

              {healthState.status === "loading" ? (
                <span className="ui-badge">检测中...</span>
              ) : isHealthy ? (
                <span className="ui-badge ui-badge-ok">服务在线</span>
              ) : healthState.status === "ready" && healthData?.ok ? (
                <span className="ui-badge ui-badge-warn">D1 降级</span>
              ) : (
                <span className="ui-badge ui-badge-danger">连接异常</span>
              )}
            </div>

            <div className="ui-panel p-4 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-ink-muted">Worker 服务</span>
                <span className="font-mono text-xs text-ink">
                  {healthData
                    ? `${healthData.service} (${healthData.ok ? "OK" : "ERROR"})`
                    : healthState.status === "loading"
                      ? "探测中..."
                      : "未响应"}
                </span>
              </div>

              <div className="h-px bg-line" />

              <div className="flex items-center justify-between gap-4">
                <span className="text-ink-muted">D1 数据库</span>
                <span
                  className={[
                    "text-xs font-medium",
                    healthData?.d1.connected
                      ? "text-status-ok"
                      : healthState.status === "loading"
                        ? "text-ink-muted"
                        : "text-status-danger",
                  ].join(" ")}
                >
                  {healthData
                    ? healthData.d1.connected
                      ? "已连通"
                      : "未连通"
                    : healthState.status === "loading"
                      ? "检测中..."
                      : "不可用"}
                </span>
              </div>

              <div className="h-px bg-line" />

              <div className="flex items-center justify-between gap-4">
                <span className="text-ink-muted">D1 响应延迟</span>
                <span className="font-mono text-xs tabular-nums text-ink">
                  {typeof healthData?.d1.latencyMs === "number"
                    ? `${healthData.d1.latencyMs} ms`
                    : "—"}
                </span>
              </div>

              <div className="h-px bg-line" />

              <div className="flex items-center justify-between gap-4">
                <span className="text-ink-muted">最近检测时间</span>
                <span className="font-mono text-xs tabular-nums text-ink-secondary">
                  {healthData?.timestamp
                    ? formatHealthTime(healthData.timestamp)
                    : "—"}
                </span>
              </div>
            </div>

            {(healthState.error || healthData?.d1.error) && (
              <div
                role="alert"
                className="rounded-control border border-status-danger bg-status-danger-soft px-3.5 py-2.5 text-xs text-status-danger leading-relaxed"
              >
                {healthState.error ?? healthData?.d1.error}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-xs text-ink-muted">
              {healthData ? `阶段标记：${healthData.phase}` : "同域边缘 API 联调"}
            </span>
            <button
              type="button"
              onClick={() => void checkHealth()}
              disabled={healthState.status === "loading"}
              className="ui-btn-secondary text-xs py-1.5 px-3"
            >
              {healthState.status === "loading" ? "检测中..." : "刷新检测"}
            </button>
          </div>
        </section>

        {/* 卡片 2：站点配置抽离预览 */}
        <section
          aria-labelledby="config-heading"
          className="ui-card p-5 sm:p-6 lg:col-span-7 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                id="config-heading"
                className="text-base font-semibold ui-display-heading"
              >
                站点配置抽离预览
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                全部领域词表均从 <code className="font-mono">site.config.ts</code>{" "}
                动态读取，便于开源复用。
              </p>
            </div>
            <span className="ui-badge font-mono">
              默认皮肤：{siteConfig.defaultTheme}
            </span>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>直播分类（streamCategories）</span>
                <span className="font-mono">{streamCategoryEntries.length} 项</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {streamCategoryEntries.map(([key, item]) => (
                  <span key={key} className="ui-badge ui-badge-accent">
                    <span>{item.label}</span>
                    <span className="font-mono opacity-75">{key}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="h-px bg-line" />

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>作品分类（workCategories）</span>
                <span className="font-mono">{workCategoryEntries.length} 项</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {workCategoryEntries.map(([key, item]) => (
                  <span key={key} className="ui-badge">
                    <span>{item.label}</span>
                    <span className="font-mono text-ink-muted">{key}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="h-px bg-line" />

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>录播源类型（sourceTypes）</span>
                <span className="font-mono">{sourceTypeEntries.length} 项</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {sourceTypeEntries.map(([key, item]) => (
                  <span key={key} className="ui-badge">
                    <span>{item.label}</span>
                    <span className="font-mono text-ink-muted">{key}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="h-px bg-line" />

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-ink-muted">
                <span>作品进度状态（workStatuses）</span>
                <span className="font-mono">{workStatusEntries.length} 项</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {workStatusEntries.map(([key, item]) => (
                  <span key={key} className="ui-badge">
                    <span>{item.label}</span>
                    <span className="font-mono text-ink-muted">{key}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* 卡片 3：换肤 Token 实景预览 */}
      <section aria-labelledby="token-preview-heading" className="ui-card p-5 sm:p-6 space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-4">
          <div>
            <h2
              id="token-preview-heading"
              className="text-base font-semibold ui-display-heading"
            >
              换肤 Token 实景预览
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              当前皮肤：
              <span className="text-ink font-medium">
                {activeThemeMeta?.label ?? theme}
              </span>
              {activeThemeMeta?.description
                ? ` — ${activeThemeMeta.description}`
                : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {themes.map((item) => {
              const active = theme === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleThemeSelect(item.id)}
                  className={
                    active
                      ? "ui-btn-primary text-xs py-1.5 px-3"
                      : "ui-btn-secondary text-xs py-1.5 px-3"
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 控件与状态语义展示 */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="ui-panel p-4 space-y-3">
            <p className="text-xs font-medium text-ink-muted">
              交互按钮与焦点态语义
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                className="ui-btn-primary"
                onClick={() =>
                  setPreviewNotice(
                    "主操作按钮（--accent-primary）：用于精确空降跳转与核心提交操作。"
                  )
                }
              >
                精确空降原稿件
              </button>
              <button
                type="button"
                className="ui-btn-secondary"
                onClick={() =>
                  setPreviewNotice(
                    "次级按钮（--border-strong / --bg-surface）：用于按需弹窗试看与切换备用源。"
                  )
                }
              >
                按需弹窗试看
              </button>
              <button
                type="button"
                className="ui-btn-ghost"
                onClick={() =>
                  setPreviewNotice(
                    "轻量化按钮（--text-secondary）：用于反馈失效源或折叠历史记录。"
                  )
                }
              >
                反馈失效源
              </button>
            </div>
          </div>

          <div className="ui-panel p-4 space-y-3">
            <p className="text-xs font-medium text-ink-muted">
              录播源可用性状态语义
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="ui-badge ui-badge-ok">可用源 · active</span>
              <span className="ui-badge ui-badge-warn">已报障 · reported</span>
              <span className="ui-badge ui-badge-danger">失效降权 · broken</span>
              <span className="ui-badge ui-badge-accent">高光名场面</span>
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed">
              {previewNotice}
            </p>
          </div>
        </div>

        {/* 时间轴条目样例卡片 */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-ink-secondary">
                时间轴条目布局样例（静态演示）
              </span>
              <span className="ui-badge font-mono">2025-03-14</span>
              <span className="ui-badge ui-badge-ok">主力录播组 · 精确对齐</span>
            </div>
            <span className="text-xs text-ink-muted font-mono">
              BV1xx411c7mD
            </span>
          </div>

          <div className="space-y-2.5">
            {DEMO_SEGMENTS.map((segment) => (
              <div
                key={segment.id}
                className="ui-card-interactive px-4 py-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <span className="ui-timestamp">{segment.timestamp}</span>
                  <span className="ui-badge">{segment.categoryLabel}</span>
                  {segment.isHighlight && (
                    <span className="ui-badge ui-badge-accent">高光</span>
                  )}
                  <span className="text-sm font-medium text-ink truncate">
                    {segment.title}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {segment.workTag && (
                    <span className="text-xs text-ink-muted">
                      {segment.workTag}
                    </span>
                  )}
                  <span className="text-xs font-medium text-accent">
                    外链空降 ↗
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="ui-panel px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <div className="flex items-center gap-2">
              <span className="ui-badge ui-badge-danger">失效降权示例</span>
              <span className="line-through">
                早期野生补档（保留历史档案记录，默认折叠不物理删除）
              </span>
            </div>
            <span className="font-mono">availability: broken</span>
          </div>
        </div>
      </section>
    </div>
  );
}
