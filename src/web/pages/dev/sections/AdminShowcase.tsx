import { useState } from "react";
import {
  CheckCircle2,
  FilterX,
  LayoutDashboard,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  AdminConfirmDialog,
  AdminPageHeader,
  AdminStateView,
} from "@/web/components/admin";
import { Badge, Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  ShowcaseItemBlock,
  ShowcaseSectionHeader,
  type ShowcaseDensity,
} from "../components/ShowcaseChrome";

export interface AdminShowcaseProps {
  density: ShowcaseDensity;
}

type AdminFilterKey = "all" | "pending" | "active" | "broken";

interface AdminFilterTab {
  key: AdminFilterKey;
  label: string;
  count: number;
  summary: string;
}

const ADMIN_FILTER_TABS: readonly AdminFilterTab[] = [
  {
    key: "all",
    label: "全部",
    count: 142,
    summary: "包含全部已审核、待处理及失效留档录播稿件",
  },
  {
    key: "pending",
    label: "待审核",
    count: 12,
    summary: "新入列投稿，等待补齐分集落点与关联作品",
  },
  {
    key: "active",
    label: "正常可用",
    count: 124,
    summary: "前台可见且最近一次可用性巡检通过的录播源",
  },
  {
    key: "broken",
    label: "已失效",
    count: 6,
    summary: "原稿下架或不可播放，自动折叠归档至历史源区域",
  },
];

type PreviewDialogMode = "destructive" | "busy" | null;

export function AdminShowcase({ density }: AdminShowcaseProps) {
  const isCompact = density === "compact";

  const [activeFilter, setActiveFilter] = useState<AdminFilterKey>("all");
  const [headerActionLog, setHeaderActionLog] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [clearFilterCount, setClearFilterCount] = useState(0);
  const [dialogMode, setDialogMode] = useState<PreviewDialogMode>(null);
  const [dialogFeedback, setDialogFeedback] = useState<string | null>(null);

  const currentTab =
    ADMIN_FILTER_TABS.find((tab) => tab.key === activeFilter) ??
    ADMIN_FILTER_TABS[0];

  const handleConfirmDestructive = () => {
    setDialogMode(null);
    setDialogFeedback(
      "已确认删除示例录播记录《2026-04-12 一起看甄嬛传（主源）》，弹窗已关闭。",
    );
  };

  const handleCancelDestructive = (open: boolean) => {
    if (!open) {
      setDialogMode(null);
      setDialogFeedback("已取消危险删除确认，示例记录保持不变。");
    }
  };

  const handleFinishBusyPreview = () => {
    setDialogMode(null);
    setDialogFeedback("已模拟提交完成，弹窗解除锁定并自动关闭。");
  };

  return (
    <section aria-label="后台工作台骨架展示" className="min-w-0 space-y-8">
      <ShowcaseSectionHeader
        icon={
          <LayoutDashboard
            className="size-4"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        }
        title="后台工作台骨架"
        components="AdminPageHeader / AdminStateView / AdminConfirmDialog"
        description="校验后台页头与状态筛选栏、加载失败重试与条件空态、以及不可逆危险确认弹窗在亮暗主题下的交互表现。"
      />

      <ShowcaseItemBlock
        id="admin-page-header"
        title="AdminPageHeader · 后台页头与筛选栏"
        note="含标题、等宽计数、简短副标题、右侧主操作按钮，以及下方可点击切换的横向状态筛选胶囊。"
      >
        <div
          className={cn(
            "rounded-card border border-line bg-surface space-y-4 min-w-0",
            isCompact ? "p-4" : "p-5",
          )}
        >
          <AdminPageHeader
            title="录播与投稿队列"
            count={currentTab.count}
            description="核对录播稿件的分集落点、审核新投稿，并定期巡检失效视频源。"
            actions={
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setHeaderActionLog(
                      `已触发列表刷新（当前筛选：${currentTab.label}）`,
                    )
                  }
                >
                  <RefreshCw
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>刷新</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    setHeaderActionLog("已点击主操作按钮：打开录入稿件表单")
                  }
                >
                  <Plus
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>录入稿件</span>
                </Button>
              </>
            }
            filters={
              <div
                role="tablist"
                aria-label="录播状态筛选"
                className="flex items-center gap-1.5 overflow-x-auto pb-0.5 min-w-0"
              >
                {ADMIN_FILTER_TABS.map((tab) => {
                  const isSelected = tab.key === activeFilter;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => {
                        setActiveFilter(tab.key);
                        setHeaderActionLog(null);
                      }}
                      className={cn(
                        "inline-flex items-center gap-1.5 shrink-0 rounded-pill border px-3 py-1 text-xs transition-colors duration-150 cursor-pointer ui-focus-ring",
                        isSelected
                          ? "border-line-accent bg-accent-soft text-accent font-medium"
                          : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink",
                      )}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={cn(
                          "font-mono text-[11px] tabular-nums",
                          isSelected ? "text-accent" : "text-ink-muted",
                        )}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            }
          />

          <div className="rounded-control border border-line bg-surface-muted/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
            <span className="text-ink-secondary min-w-0 break-words">
              {currentTab.summary}
            </span>
            {headerActionLog ? (
              <Badge variant="accent" className="shrink-0">
                {headerActionLog}
              </Badge>
            ) : (
              <span className="font-mono text-[11px] tabular-nums text-ink-muted shrink-0">
                filter={currentTab.key} · count={currentTab.count}
              </span>
            )}
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="admin-state-view"
        title="AdminStateView · 加载错误重试与条件空态"
        note="左：variant='error' 客观原因与可点击重试按钮；右：variant='empty' 条件空态与单一清空筛选行动按钮。"
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          <div className="rounded-card border border-line bg-surface flex flex-col min-w-0 overflow-hidden">
            <div className="px-4 py-2 border-b border-line bg-surface-muted/40 flex items-center justify-between gap-2 min-w-0">
              <span className="font-mono text-[11px] text-ink-muted truncate">
                variant=&quot;error&quot;
              </span>
              <span className="font-mono text-[11px] tabular-nums text-ink-secondary shrink-0">
                {retryCount > 0
                  ? `已点击重试 ${retryCount} 次`
                  : "点击下方按钮计数"}
              </span>
            </div>
            <AdminStateView
              variant="error"
              title="无法加载录播列表"
              message="后端接口响应超时（HTTP 504），当前未修改本地数据，请稍后重试。"
              onRetry={() => setRetryCount((count) => count + 1)}
              className={isCompact ? "py-8" : undefined}
            />
          </div>

          <div className="rounded-card border border-line bg-surface flex flex-col min-w-0 overflow-hidden">
            <div className="px-4 py-2 border-b border-line bg-surface-muted/40 flex items-center justify-between gap-2 min-w-0">
              <span className="font-mono text-[11px] text-ink-muted truncate">
                variant=&quot;empty&quot;
              </span>
              <span className="font-mono text-[11px] tabular-nums text-ink-secondary shrink-0">
                {clearFilterCount > 0
                  ? `已清空筛选 ${clearFilterCount} 次`
                  : "已启用条件筛选"}
              </span>
            </div>
            <AdminStateView
              variant="empty"
              icon={
                <FilterX
                  className="size-5 shrink-0 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              title="没有符合条件的录播条目"
              message="当前筛选条件「已失效 · 2026-04」下暂无匹配记录，可清空筛选查看全部数据。"
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setClearFilterCount((count) => count + 1)}
                >
                  清空筛选
                </Button>
              }
              className={isCompact ? "py-8" : undefined}
            />
          </div>
        </div>
      </ShowcaseItemBlock>

      <ShowcaseItemBlock
        id="admin-confirm-dialog"
        title="AdminConfirmDialog · 不可逆危险确认弹窗"
        note="点击下方按钮真实弹出 AlertDialog，核对危险确认按钮对比度、Esc/遮罩交互，以及 busy 提交中锁定态。"
      >
        <div
          className={cn(
            "rounded-card border border-line bg-surface space-y-4 min-w-0",
            isCompact ? "p-4" : "p-5",
          )}
        >
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <Button
              type="button"
              variant="destructive"
              size={isCompact ? "sm" : "default"}
              onClick={() => setDialogMode("destructive")}
            >
              <Trash2
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>预览危险删除确认（destructive）</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size={isCompact ? "sm" : "default"}
              onClick={() => setDialogMode("busy")}
            >
              <Loader2
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>预览提交中锁定态（busy）</span>
            </Button>
          </div>

          {dialogFeedback ? (
            <div
              role="status"
              className="rounded-control border border-line-accent bg-accent-soft px-3.5 py-2.5 flex items-center gap-2 text-xs text-ink min-w-0"
            >
              <CheckCircle2
                className="size-4 shrink-0 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="min-w-0 break-words">{dialogFeedback}</span>
            </div>
          ) : (
            <p className="text-xs text-ink-muted leading-relaxed">
              点击上方任一按钮可真实拉起确认弹窗；支持在弹窗打开时核对暗色模式遮罩层与焦点样式。
            </p>
          )}
        </div>

        <AdminConfirmDialog
          open={dialogMode === "destructive"}
          onOpenChange={handleCancelDestructive}
          title="确认彻底删除该录播记录？"
          description="将移除《2026-04-12 一起看甄嬛传（主源）》及其关联的 3 条分集落点配置。此操作不可撤销，不会影响 B 站原稿。"
          confirmLabel="确认删除"
          cancelLabel="取消"
          variant="destructive"
          onConfirm={handleConfirmDestructive}
        />

        <AdminConfirmDialog
          open={dialogMode === "busy"}
          onOpenChange={(open) => {
            if (!open) setDialogMode(null);
          }}
          title="正在删除录播与关联锚点"
          description={
            <div className="space-y-3">
              <p>
                正在向服务端提交删除请求。提交期间底部「取消」按钮、Esc 键与遮罩点击均已锁定，防止重复提交。
              </p>
              <div className="pt-2.5 border-t border-line flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-ink-muted">
                  开发态锁定预览：核对完成后可手动结束模拟
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleFinishBusyPreview}
                >
                  模拟完成并关闭
                </Button>
              </div>
            </div>
          }
          confirmLabel="正在删除"
          cancelLabel="取消"
          variant="destructive"
          busy
          onConfirm={handleFinishBusyPreview}
        />
      </ShowcaseItemBlock>
    </section>
  );
}
