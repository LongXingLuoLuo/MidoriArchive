export type ThemeId = "neutral-mint" | "warm-paper" | "midnight-tea";
export const STREAM_CATEGORY_VALUES = ["game", "movie", "anime", "tokusatsu", "chat", "singing", "watch_together", "dream_flower", "radio", "collab", "special"] as const;
export type StreamCategory = (typeof STREAM_CATEGORY_VALUES)[number];
export const SEGMENT_TYPE_VALUES = ["opening", "chat", "main", "interaction", "break", "collab", "ending"] as const;
export type SegmentType = (typeof SEGMENT_TYPE_VALUES)[number];
export type SourceType = "official" | "archive_group" | "wild_backup" | "clip";
export type UploaderStatus = "active" | "retired";
export type WorkProgressStatus = "planned" | "in_progress" | "completed" | "paused" | "dropped";
export type StreamStatus = "draft" | "published" | "archived";
export type SourceAvailability = "active" | "reported" | "broken";
export const WORK_CATEGORY_VALUES = ["game", "anime", "movie", "tokusatsu", "drama", "book", "other"] as const;
export type WorkCategory = (typeof WORK_CATEGORY_VALUES)[number];
export type WorkLookupProvider = "bangumi" | "steam" | "tmdb";
export interface WorkLookupCandidate {
  provider: WorkLookupProvider; externalRef: string; title: string; originalTitle: string | null;
  aliases: string[]; category: WorkCategory; releaseDate: string | null; totalEpisodes: number | null;
  coverUrl: string | null; posterUrl: string | null; existingWorkId: string | null; categoryEditable?: boolean;
}
export type WorkArtworkProvider = "tmdb" | "steam" | "anilist" | "bangumi";
export interface WorkProviderConfig { enabled: boolean; apiBaseUrl: string | null; imageBaseUrl: string | null; maxResults: number }
export interface WorkLookupRankingConfig {
  hasEpisodesWeight: number; hasReleaseDateWeight: number; hasOriginalTitleWeight: number;
  hasDualArtworkWeight: number; hasAnyArtworkWeight: number; demoteUnmatchedNoise: boolean;
}
export interface WorkLookupConfig {
  providers: Record<WorkArtworkProvider, WorkProviderConfig>; categoryOrder: Record<WorkCategory | "all", WorkLookupProvider[]>;
  enrichTmdbTvEpisodes: boolean; ranking: WorkLookupRankingConfig;
}
export interface WorkArtworkOption { url: string; provider: WorkArtworkProvider; label: string; width: number | null; height: number | null }
export interface WorkArtworkLookupResult { landscapes: WorkArtworkOption[]; portraits: WorkArtworkOption[]; tmdbConfigured: boolean; warnings: string[] }
export type SubmissionType = "broken_report" | "backup_source" | "correction";
export type SubmissionStatus = "pending" | "approved" | "rejected";
export type IngestJobStatus = "running" | "succeeded" | "failed" | "skipped";

export interface AdminUser { email: string; authMode: "cloudflare-access" | "dev-bypass" }
export interface VideoSourcePage { page: number; part: string; durationSec: number }
export interface UploaderDto {
  id: string; uid: string; name: string; avatarUrl: string | null; defaultSourceType: SourceType;
  isTracked: boolean; status: UploaderStatus;
  createdAt: string; updatedAt: string;
}
export interface BilibiliVideoLookupResult {
  bvid: string; title: string; uploaderName: string; uploaderUid: string; uploaderAvatarUrl: string | null; coverUrl: string | null; pubDate: string | null;
  pages: VideoSourcePage[]; matchedUploader: UploaderDto | null;
  suggestedSourceType: SourceType;
}
export interface VideoSourceDto {
  id: string; streamId: string; bvid: string; title: string; uploaderName: string; uploaderUid: string | null;
  uploaderId: string | null; uploaderAvatarUrl: string | null; coverUrl: string | null;
  sourceType: SourceType; availability: SourceAvailability; pages: VideoSourcePage[];
  lastCheckedAt: string | null; createdAt: string; updatedAt: string;
}
export interface ContributorDto {
  id: string; uid: string | null; name: string; avatarUrl: string | null; role: string;
  contributionNote: string | null; linkUrl: string | null; createdAt: string; updatedAt: string;
}
export interface PublicUploaderDto {
  id: string; uid: string; name: string; avatarUrl: string | null; defaultSourceType: SourceType; status: UploaderStatus;
}
export interface PublicAboutResponse {
  site: { name: string; subtitle: string; streamerName: string; disclaimer: string; license: string; timezone: string; purpose: string; principles: readonly string[] };
  uploaders: PublicUploaderDto[]; contributors: ContributorDto[];
}
export interface WorkDto {
  id: string; slug: string; category: WorkCategory; title: string; aliases: string[];
  progressStatus: WorkProgressStatus; totalEpisodes: number | null; externalRef: string | null; coverUrl: string | null; posterUrl: string | null;
  latestEpisode: number | null; latestProgressNote: string | null; streamCount: number; createdAt: string; updatedAt: string;
}
export interface StreamWorkDto {
  streamId: string; workId: string; episodeEnd: number | null; progressNote: string | null; work: WorkDto;
}
export interface TagDto { id: string; slug: string; name: string }
export interface SegmentDto {
  id: string; streamId: string; sourceId: string; workId: string | null;
  segmentType: SegmentType | null; title: string; pageNum: number; startSec: number;
  endSec: number | null; createdAt: string; updatedAt: string;
}
export interface StreamSummaryDto {
  id: string; streamDate: string; startTime: string | null; title: string;
  categories: StreamCategory[];
  status: StreamStatus; createdAt: string; updatedAt: string;
}
export interface StreamDetailDto extends StreamSummaryDto {
  sources: VideoSourceDto[]; segments: SegmentDto[]; tags: TagDto[]; works: StreamWorkDto[];
}
export interface ParsedTimelineSegment {
  title: string; pageNum: number; startSec: number; endSec: number | null;
  segmentType: SegmentType | null;
}
export interface TimelineParseWarning { line: number; raw: string; reason: string }
export interface TimelineParseResult { segments: ParsedTimelineSegment[]; warnings: TimelineParseWarning[] }

export interface HealthResponse {
  ok: boolean;
  service: string;
  phase: string;
  timestamp: string;
  d1: {
    connected: boolean;
    latencyMs?: number;
    error?: string;
  };
}

export interface PublicMetaResponse {
  name: string;
  subtitle: string;
  streamerName: string;
  timezone: string;
  phase: string;
  defaultTheme: ThemeId;
}
