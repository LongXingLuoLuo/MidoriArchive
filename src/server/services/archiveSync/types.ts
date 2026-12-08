import type { VideoSourcePage } from "../../../shared/types";

export type CookieState = "valid" | "expired" | "none" | "error";

export interface BiliGatewayStatus {
  cookieState: CookieState;
  globalCircuitOpen: boolean;
  replyCircuitOpen: boolean;
  cooldownRemainingSec: number;
  account?: { mid: number; uname: string };
}

export interface BiliSeasonSeriesItem {
  kind: "season" | "series";
  id: number;
  name: string;
  total: number;
}

export interface BiliReplyItem {
  rpid: string;
  uid: string;
  uname: string;
  message: string;
  like: number;
  isTop: boolean;
}

export interface BiliVideoCandidate {
  bvid: string;
  aid?: number;
  title: string;
  desc?: string;
  pic?: string;
  pubdate: number;
  durationSec: number;
  uploaderUid: string;
  uploaderName: string;
  sourceType: string;
  isOfficial?: boolean;
  isTrackedArchiver?: boolean;
  isTrackedClipper?: boolean;
  matchedBackfillWorkId?: string;
  tags?: string[];
}

export interface BiliVideoDetail {
  bvid: string;
  aid: number;
  title: string;
  desc: string;
  coverUrl: string;
  pubdate: number;
  durationSec: number;
  uploaderUid: string;
  uploaderName: string;
  views: number;
  like: number;
  coin: number;
  favorite: number;
  pages: VideoSourcePage[];
  tags: string[];
}

export type BiliVideoViewResult =
  | {
      status: "ok";
      detail: BiliVideoDetail;
      replies?: { topReplies: BiliReplyItem[]; hotReplies: BiliReplyItem[] } | null;
      replyCircuitOpen?: boolean;
    }
  | {
      status: "broken";
      code: number;
      message: string;
    };

export interface BiliBatchAvailabilityItem {
  bvid: string;
  availability: "active" | "broken";
  checkedAt: string;
}

export interface BiliBatchAvailabilityResponse {
  items: BiliBatchAvailabilityItem[];
  riskControlTriggered: boolean;
}

export interface ChapterNotesRawPayload {
  authorName: string;
  authorUid?: string;
  rawText: string;
}

export interface UnmatchedArchiveRecord {
  bvid: string;
  title: string;
  uploaderName: string;
  reason: string;
  candidateLiveIds: string[];
}

export interface ClipScoreBreakdown {
  uploaderCredit: number;
  popularityScore: number;
  metadataScore: number;
  ruleScore: number;
  aiQualityScore: number;
  totalScore: number;
}

export interface ClipScoreSample {
  bvid: string;
  scoreBreakdown: ClipScoreBreakdown;
}

export interface LlmUsageStats {
  requests: number;
  promptTokens: number;
  completionTokens: number;
}
