import { useState } from "react";
import { FaqOverviewView, FeedbackDialog } from "@/web/components/domain";
import { usePublicAbout } from "@/web/hooks/usePublicAbout";

export function FaqPage() {
  const { data } = usePublicAbout();
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-6 sm:py-8 min-w-0">
      <FaqOverviewView
        data={data}
        onOpenFeedback={() => setFeedbackOpen(true)}
      />

      <FeedbackDialog
        open={feedbackOpen}
        onOpenChange={setFeedbackOpen}
        context={{ kind: "site" }}
        initialTab="submit"
      />
    </div>
  );
}
