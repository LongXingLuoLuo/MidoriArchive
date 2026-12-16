import { lazy, Suspense } from "react";
import { FileQuestion } from "lucide-react";
import { Link, Navigate, Route, Routes, useLocation, useSearchParams } from "react-router";
import { LayoutShell } from "@/web/components/LayoutShell";
import { Button } from "@/web/components/ui";
import { AboutPage } from "@/web/pages/AboutPage";
import { CreditsPage } from "@/web/pages/CreditsPage";
import { FaqPage } from "@/web/pages/FaqPage";
import { GamesPage } from "@/web/pages/GamesPage";
import { RecapPage } from "@/web/pages/RecapPage";
import { SearchPage } from "@/web/pages/SearchPage";
import { StreamsPage } from "@/web/pages/StreamsPage";
import { WorkDetailPage } from "@/web/pages/WorkDetailPage";
import { WorksPage } from "@/web/pages/WorksPage";
import { AboutEditorManager } from "@/web/pages/admin/AboutEditorManager";
import { AdminAuditLogsManager } from "@/web/pages/admin/AdminAuditLogsManager";
import { AdminStudio } from "@/web/pages/admin/AdminStudio";
import { AdminUsersManager } from "@/web/pages/admin/AdminUsersManager";
import { AutomationManager } from "@/web/pages/admin/AutomationManager";
import { BlocklistManager } from "@/web/pages/admin/BlocklistManager";
import { ContributorsManager } from "@/web/pages/admin/ContributorsManager";
import { InboxManager } from "@/web/pages/admin/InboxManager";
import { SettingsManager } from "@/web/pages/admin/SettingsManager";
import { SuggestionsManager } from "@/web/pages/admin/SuggestionsManager";
import { TrackedUpsManager } from "@/web/pages/admin/TrackedUpsManager";
import { WorksManager } from "@/web/pages/admin/WorksManager";

const DomainShowcasePage = import.meta.env.DEV
  ? lazy(() =>
      import("@/web/pages/dev/DomainShowcasePage").then((mod) => ({
        default: mod.DomainShowcasePage,
      })),
    )
  : null;

const LEGACY_WORKS_QUERY_KEYS = ["category", "status", "hasActiveVideo", "sort"] as const;
const SEARCH_QUERY_KEYS = ["q", "scope", "stream"] as const;

function HomeRoute() {
  const [searchParams] = useSearchParams();
  const hasLegacyWorksParam = LEGACY_WORKS_QUERY_KEYS.some((key) =>
    searchParams.has(key),
  );
  const hasSearchParam = SEARCH_QUERY_KEYS.some((key) => searchParams.has(key));

  if (hasLegacyWorksParam && !hasSearchParam) {
    const query = searchParams.toString();
    return <Navigate to={query ? `/watch?${query}` : "/watch"} replace />;
  }

  return <SearchPage />;
}

function LegacySearchRedirect() {
  const location = useLocation();
  return <Navigate to={`/${location.search}`} replace />;
}

function NotFoundView() {
  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-7 min-w-0">
      <section className="py-16 px-4 text-center max-w-md mx-auto flex flex-col items-center gap-3">
        <FileQuestion
          className="size-6 text-ink-muted"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <h1 className="text-xl font-semibold tracking-tight ui-display-heading">
          未找到该页面
        </h1>
        <p className="text-sm text-ink-secondary leading-relaxed">
          链接地址可能已变更，你可以先返回首页继续浏览。
        </p>
        <div className="pt-1">
          <Button asChild size="sm">
            <Link to="/">返回首页</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<LayoutShell />}>
        <Route index element={<HomeRoute />} />
        <Route path="watch" element={<WorksPage />} />
        <Route path="games" element={<GamesPage />} />
        <Route path="search" element={<LegacySearchRedirect />} />
        <Route path="works/:slug" element={<WorkDetailPage />} />
        <Route path="streams" element={<StreamsPage />} />
        <Route path="recap" element={<RecapPage />} />
        <Route path="recap/:year" element={<RecapPage />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="credits" element={<CreditsPage />} />
        <Route path="faq" element={<FaqPage />} />
        {DomainShowcasePage && (
          <Route
            path="dev/components"
            element={
              <Suspense fallback={null}>
                <DomainShowcasePage />
              </Suspense>
            }
          />
        )}
        <Route path="admin" element={<AdminStudio />}>
          <Route index element={<InboxManager />} />
          <Route path="suggestions" element={<SuggestionsManager />} />
          <Route path="works" element={<WorksManager />} />
          <Route path="tracked-ups" element={<TrackedUpsManager />} />
          <Route path="contributors" element={<ContributorsManager />} />
          <Route path="blocklist" element={<BlocklistManager />} />
          <Route path="users" element={<AdminUsersManager />} />
          <Route path="about-editor" element={<AboutEditorManager />} />
          <Route path="audit-logs" element={<AdminAuditLogsManager />} />
          <Route path="automation" element={<AutomationManager />} />
          <Route path="settings" element={<SettingsManager />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
        <Route path="*" element={<NotFoundView />} />
      </Route>
    </Routes>
  );
}

export default App;
