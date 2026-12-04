import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, RotateCcw } from "lucide-react";
import type { AdminSuggestionStatusCounts } from "@/shared/types";
import { getAdminSuggestionCounts } from "@/web/api/admin";
import {
  AdminPageHeader,
  SuggestionsInboxPanel,
} from "@/web/components/admin";
import type {
  SuggestionsInboxPanelHandle,
  SuggestionsInboxPanelState,
} from "@/web/components/admin/SuggestionsInboxPanel";
import { Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

const INITIAL_PANEL_STATE: SuggestionsInboxPanelState = {
  statusTab: "pending",
  statusCounts: { pending: 0, approved: 0, rejected: 0 },
  total: 0,
  loading: true,
  hasFilters: false,
};

export function SuggestionsManager() {
  const panelRef = useRef<SuggestionsInboxPanelHandle | null>(null);
  const [panelState, setPanelState] =
    useState<SuggestionsInboxPanelState>(INITIAL_PANEL_STATE);
  const [initialCounts, setInitialCounts] =
    useState<AdminSuggestionStatusCounts | null>(null);

  const loadCounts = useCallback(async (signal?: AbortSignal) => {
    try {
      const counts = await getAdminSuggestionCounts(signal);
      if (!signal?.aborted) {
        setInitialCounts(counts);
      }
    } catch {
      // 轻量计数初始化失败不阻塞主列表加载
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadCounts(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadCounts]);

  const handleStateChange = useCallback((next: SuggestionsInboxPanelState) => {
    setPanelState(next);
    if (!next.loading) {
      setInitialCounts(next.statusCounts);
    }
  }, []);

  const handleRefresh = () => {
    void loadCounts();
    panelRef.current?.refresh();
  };

  const pendingCount = panelState.loading
    ? (initialCounts?.pending ?? null)
    : panelState.statusCounts.pending;

  const headerCount = (() => {
    if (panelState.loading) {
      return pendingCount !== null ? `待处理 ${pendingCount} 条` : null;
    }
    if (panelState.statusTab === "pending" && !panelState.hasFilters) {
      return `待处理 ${panelState.total} 条`;
    }
    return panelState.statusCounts.pending > 0
      ? `当前 ${panelState.total} 条 · 待处理 ${panelState.statusCounts.pending} 条`
      : `当前 ${panelState.total} 条`;
  })();

  return (
    <div className="space-y-4 min-w-0">
      <AdminPageHeader
        title="粉丝反馈"
        count={headerCount}
        description="集中审核粉丝提交的失效上报、补充片源、进度与课代表目录及信息纠错。"
        actions={
          <>
            {panelState.hasFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => panelRef.current?.resetFilters()}
                className="text-ink-secondary hover:text-status-danger"
              >
                <RotateCcw
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                清空筛选
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={panelState.loading}
              onClick={handleRefresh}
            >
              <RefreshCw
                className={cn(
                  "size-3.5",
                  panelState.loading && "animate-spin",
                )}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              刷新
            </Button>
          </>
        }
      />

      <SuggestionsInboxPanel
        ref={panelRef}
        showResetFilterButton={false}
        onStateChange={handleStateChange}
      />
    </div>
  );
}
