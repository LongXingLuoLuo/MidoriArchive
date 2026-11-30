import { Link, Navigate, Route, Routes } from "react-router";
import { LayoutShell } from "@/web/components/LayoutShell";
import { AboutPage } from "@/web/pages/AboutPage";
import { HomePlaceholder } from "@/web/pages/HomePlaceholder";
import { WorksPlaceholder } from "@/web/pages/WorksPlaceholder";
import { AdminStudio } from "@/web/pages/admin/AdminStudio";
import { ContributorsManager } from "@/web/pages/admin/ContributorsManager";
import { StreamEditor } from "@/web/pages/admin/StreamEditor";
import { StreamsManager } from "@/web/pages/admin/StreamsManager";
import { TagsManager } from "@/web/pages/admin/TagsManager";
import { UploadersManager } from "@/web/pages/admin/UploadersManager";
import { WorksManager } from "@/web/pages/admin/WorksManager";

function NotFoundView() {
  return (
    <section className="ui-card p-8 sm:p-10 text-center max-w-xl mx-auto space-y-4">
      <div className="flex justify-center">
        <span className="ui-badge ui-badge-warn font-mono">404 · 未找到条目</span>
      </div>
      <h1 className="text-2xl font-semibold tracking-tight ui-display-heading">
        未在当前档案目录中找到该页面
      </h1>
      <p className="text-sm text-ink-secondary leading-relaxed">
        链接地址可能已变更，或对应模块尚未在当前里程碑中开放。你可以先返回档案首页继续浏览。
      </p>
      <div className="pt-2 flex justify-center">
        <Link to="/" className="ui-btn-primary">
          返回档案首页
        </Link>
      </div>
    </section>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<LayoutShell />}>
        <Route index element={<HomePlaceholder />} />
        <Route path="works" element={<WorksPlaceholder />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="admin" element={<AdminStudio />}>
          <Route index element={<StreamsManager />} />
          <Route path="streams/:id" element={<StreamEditor />} />
          <Route path="uploaders" element={<UploadersManager />} />
          <Route path="works" element={<WorksManager />} />
          <Route path="tags" element={<TagsManager />} />
          <Route path="contributors" element={<ContributorsManager />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
        <Route path="*" element={<NotFoundView />} />
      </Route>
    </Routes>
  );
}

export default App;
