import { useEffect, useState } from "react";
import { AboutOverviewView, FeedbackDialog } from "@/web/components/domain";
import { usePublicAbout } from "@/web/hooks/usePublicAbout";
import {
  FEEDBACK_RECEIPTS_CHANGED_EVENT,
  loadFeedbackReceipts,
} from "@/web/lib/feedbackReceipts";

export function AboutPage() {
  const { data } = usePublicAbout();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackTab, setFeedbackTab] = useState<"submit" | "receipts">("submit");
  const [receiptCount, setReceiptCount] = useState(0);

  useEffect(() => {
    const syncCount = () => setReceiptCount(loadFeedbackReceipts().length);
    syncCount();
    window.addEventListener(FEEDBACK_RECEIPTS_CHANGED_EVENT, syncCount);
    return () => {
      window.removeEventListener(FEEDBACK_RECEIPTS_CHANGED_EVENT, syncCount);
    };
  }, []);

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-6 sm:py-8 min-w-0">
      <AboutOverviewView
        data={data}
        receiptCount={receiptCount}
        onOpenFeedback={(tab) => {
          setFeedbackTab(tab);
          setFeedbackOpen(true);
        }}
      />

      <FeedbackDialog
        open={feedbackOpen}
        onOpenChange={setFeedbackOpen}
        context={{ kind: "site" }}
        initialTab={feedbackTab}
      />
    </div>
  );
}
