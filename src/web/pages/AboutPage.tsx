import { AboutOverviewView } from "@/web/components/domain";
import { usePublicAbout } from "@/web/hooks/usePublicAbout";

export function AboutPage() {
  const { data } = usePublicAbout();

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-16 min-w-0">
      <AboutOverviewView data={data} />
    </div>
  );
}
