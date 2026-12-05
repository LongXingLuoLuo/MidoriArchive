import { CreditsOverviewView } from "@/web/components/domain";
import { usePublicAbout } from "@/web/hooks/usePublicAbout";

export function CreditsPage() {
  const { data, loading, loadFailed, reload } = usePublicAbout();

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-6 sm:py-8 min-w-0">
      <CreditsOverviewView
        data={data}
        loading={loading}
        loadFailed={loadFailed}
        onRetry={reload}
      />
    </div>
  );
}
