export type ThemeId = "light" | "dark";
export const WORK_CATEGORY_VALUES = ["game", "movie", "series", "anime", "video_series", "other"] as const;
export type WorkCategory = (typeof WORK_CATEGORY_VALUES)[number];
export const WORK_DOMAIN_VALUES = ["watch", "game"] as const;
export type WorkDomain = (typeof WORK_DOMAIN_VALUES)[number];
export const WATCH_CATEGORY_VALUES = ["anime", "movie", "series", "video_series", "other"] as const;
export type WatchCategory = (typeof WATCH_CATEGORY_VALUES)[number];
export const GAME_CATEGORY_VALUES = ["game"] as const;
export type GameCategory = (typeof GAME_CATEGORY_VALUES)[number];
export const WATCH_STATUS_VALUES = ["in_progress", "completed", "paused"] as const;
export type WatchWorkStatus = (typeof WATCH_STATUS_VALUES)[number];
export const GAME_STATUS_VALUES = ["in_progress", "completed", "recurring", "paused"] as const;
export type GameWorkStatus = (typeof GAME_STATUS_VALUES)[number];
export const WORK_STATUS_VALUES = ["in_progress", "completed", "recurring", "paused"] as const;
export type WorkStatus = (typeof WORK_STATUS_VALUES)[number];
export function isGameCategory(category: WorkCategory): boolean { return category === "game"; }
export function getWorkDomain(category: WorkCategory): WorkDomain { return isGameCategory(category) ? "game" : "watch"; }
export function getAllowedWorkStatuses(categoryOrDomain: WorkCategory | WorkDomain): readonly WorkStatus[] {
  return categoryOrDomain === "game" ? GAME_STATUS_VALUES : WATCH_STATUS_VALUES;
}
export function isWorkStatusAllowed(categoryOrDomain: WorkCategory | WorkDomain, status: string): status is WorkStatus {
  return (getAllowedWorkStatuses(categoryOrDomain) as readonly string[]).includes(status);
}
export type StreamStatus = "draft" | "published" | "archived";
export type AdminStreamStatusCounts = Record<StreamStatus, number>;
export type VideoAvailability = "active" | "broken";
export const TRACKED_UP_ROLE_VALUES = ["archiver", "clipper"] as const;
export type TrackedUpRole = (typeof TRACKED_UP_ROLE_VALUES)[number];
export function normalizeTrackedUpRoles(roles: readonly string[]): TrackedUpRole[] {
  const set = new Set(roles);
  return TRACKED_UP_ROLE_VALUES.filter(role => set.has(role));
}
export type BlocklistTargetType = "uid" | "bvid";
export const SUGGESTION_TYPE_VALUES = ["report_broken", "add_source", "progress_update", "correction", "site_feedback"] as const;
export type SuggestionType = (typeof SUGGESTION_TYPE_VALUES)[number];
export type SuggestionStatus = "pending" | "approved" | "rejected";
export const SUGGESTION_TOPIC_VALUES = ["missing_stream", "bug", "feature_request", "other"] as const;
export type SuggestionTopic = (typeof SUGGESTION_TOPIC_VALUES)[number];
export interface SuggestionSubmitter { name?: string | null; uid?: string | null }
export interface SuggestionPayload {
  submitter?: SuggestionSubmitter;
  pageUrl?: string;
  note?: string;
  targetKind?: "stream_video" | "clip";
  targetSourceId?: string;
  bvid?: string;
  mode?: "progress" | "chapter_notes";
  episodeEnd?: number;
  currentEpisode?: number;
  progressSummary?: string;
  progressNote?: string;
  timelineText?: string;
  field?: string;
  suggestedValue?: string;
  reason?: string;
  topic?: SuggestionTopic;
  streamDate?: string;
  summary?: string;
}
export interface SuggestionChallengeDto { turnstileSiteKey: string | null; mathChallenge: { token: string; prompt: string } | null }
export interface SuggestionSubmitResponse { ok: true; id: string; receiptToken: string; merged: boolean; reportCount: number }
export interface SuggestionReceiptQueryItem { id: string; receiptToken: string }
export interface SuggestionReceiptDto {
  id: string; type: SuggestionType; status: SuggestionStatus; reviewNote: string | null; reportCount: number;
  contextLabel: string; summaryPreview: string; createdAt: string; updatedAt: string;
}
export type AdminSuggestionStatusCounts = Record<SuggestionStatus, number>;
export interface AdminSuggestionDto {
  id: string; type: SuggestionType; status: SuggestionStatus;
  targetWorkId: string | null; targetWorkTitle: string | null; targetWorkSlug: string | null; targetWorkCategory: WorkCategory | null;
  targetStreamId: string | null; targetStreamTitle: string | null; targetStreamDate: string | null;
  payload: SuggestionPayload; reportCount: number; reviewNote: string | null; createdAt: string; updatedAt: string;
}
export interface AdminSuggestionListResponse { ok: true; items: AdminSuggestionDto[]; statusCounts: AdminSuggestionStatusCounts; total: number; page: number; pageSize: number }
export interface AdminSuggestionReviewInput {
  decision: "approve" | "reject"; reviewNote?: string | null; applyAutomatically?: boolean;
  overwriteExisting?: boolean;
  addToContributors?: boolean; contributorRole?: string | null;
}
export interface AdminSuggestionReviewResponse { ok: true; item: AdminSuggestionDto; appliedSummary?: string | null; contributor?: ContributorDto | null }
export type IngestJobStatus = "running" | "succeeded" | "partial" | "failed" | "aborted_risk_control";
export interface IngestJobDto {
  id: string; jobType: string; idempotencyKey: string; status: IngestJobStatus;
  summaryJson: string | null; createdAt: string; updatedAt: string;
}
export type WorkAnchor = { level: 0 | 1 | 2 | 3 | 4; page?: number; startSec?: number };
export type ChapterNoteItem = { page: number; startSec: number; title: string };
export type TimelineParseResult = { items: ChapterNoteItem[]; warnings: Array<{ line: number; raw: string; reason: string }> };
export type ChapterNotes = { authorName: string; authorUid?: string | null; items: ChapterNoteItem[] };
export interface ClipScoringConfig { minRuleScoreForAi?: number; autoPublishMinScore?: number; officialCredit?: number; trackedClipperCredit?: number; repeatUploaderCredit?: number; repeatUploaderMinClips?: number }
export const CLIP_SCORING_DEFAULTS: Required<ClipScoringConfig> = {
  minRuleScoreForAi: 25, autoPublishMinScore: 55, officialCredit: 35,
  trackedClipperCredit: 30, repeatUploaderCredit: 15, repeatUploaderMinClips: 2,
};
export interface ClipFilterConfig { minDurationSec?: number | null; maxDurationSec?: number | null; minViews?: number | null; maxPerWork?: number | null; maxPerStream?: number | null; excludeKeywords?: string[]; scoring?: ClipScoringConfig }
export type WorkLookupProvider = "bangumi" | "steam" | "tmdb" | "igdb" | "vndb";
export type WorkArtworkProvider = "tmdb" | "steam" | "anilist" | "bangumi" | "steamgriddb" | "igdb" | "vndb";
export interface WorkLookupCandidate { provider: WorkLookupProvider; externalRef: string; alternateRefs?: string[]; mergedProviders?: WorkLookupProvider[]; title: string; originalTitle: string | null; aliases: string[]; category: WorkCategory; releaseDate: string | null; totalEpisodes: number | null; coverUrl: string | null; posterUrl: string | null; existingWorkId: string | null; categoryEditable?: boolean }
export interface WorkProviderConfig { enabled: boolean; apiBaseUrl: string | null; imageBaseUrl: string | null; maxResults: number }
export interface WorkLookupRankingConfig { hasEpisodesWeight: number; hasReleaseDateWeight: number; hasOriginalTitleWeight: number; hasDualArtworkWeight: number; hasAnyArtworkWeight: number; demoteUnmatchedNoise: boolean }
export interface WorkLookupConfig { providers: Record<WorkArtworkProvider, WorkProviderConfig>; categoryProviders: Record<WorkCategory | "all", WorkLookupProvider[]>; enrichTmdbTvEpisodes: boolean; ranking: WorkLookupRankingConfig }
export interface WorkArtworkOption { url: string; provider: WorkArtworkProvider; label: string; width: number | null; height: number | null }
export interface WorkArtworkLookupResult { landscapes: WorkArtworkOption[]; portraits: WorkArtworkOption[]; tmdbConfigured: boolean; igdbConfigured?: boolean; steamGridDbConfigured?: boolean; warnings: string[] }
export type AdminRole = "owner" | "editor";
export type AdminAuthMode = "bilibili-qr" | "one-time-code" | "emergency-password" | "dev-bypass" | "system";
export interface AdminUser { uid: string | null; name: string; avatarUrl: string | null; role: AdminRole; authMode: AdminAuthMode }
export interface AdminUserRecordDto {
  uid: string; name: string; avatarUrl: string | null; role: AdminRole; isActive: boolean; isEnvOwner: boolean;
  note: string | null; lastLoginAt: string | null; activeLoginCodeExpiresAt: string | null; createdAt: string; updatedAt: string;
}
export interface AdminLoginCodeIssueDto { targetUid: string; code: string; expiresAt: string }
export type AdminAuditTargetType = "stream" | "work" | "video" | "clip" | "tracked_up" | "contributor" | "suggestion" | "blocklist" | "admin_user" | "settings" | "auth";
export interface AdminAuditLogDto {
  id: string; actorUid: string | null; actorName: string; actorRole: AdminRole; actorAuthMode: AdminAuthMode;
  action: string; targetType: AdminAuditTargetType; targetId: string | null; targetLabel: string | null;
  detailJson: Record<string, unknown> | null; createdAt: string;
}
export interface AdminAuditLogListResponse { items: AdminAuditLogDto[]; total: number; page: number; pageSize: number }
export interface VideoSourcePage { page: number; part: string; durationSec: number }
export interface BilibiliVideoLookupResult { bvid: string; title: string; uploaderName: string; uploaderUid: string; uploaderAvatarUrl: string | null; coverUrl: string | null; pubDate: string | null; pages: VideoSourcePage[] }
export interface WorkDto { id: string; slug: string; category: WorkCategory; isCommentary: boolean; title: string; aliases: string[]; status: WorkStatus; currentEpisode: number | null; totalEpisodes: number | null; progressSummary: string | null; externalRef: string | null; coverUrl: string | null; posterUrl: string | null; streamCount: number; activeVideoStreamCount: number; clipCount?: number; firstStreamDate?: string | null; latestStreamDate?: string | null; createdAt: string; updatedAt: string }
export interface StreamWorkDto { streamId: string; workId: string; episodeEnd: number | null; progressNote: string | null; sortOrder: number; createdAt: string; updatedAt: string; work: WorkDto }
export interface VideoSourcePriorityItem { uid: string | null; name: string }
export interface IncompleteVideoCandidateDto {
  streamId: string;
  streamDate: string;
  streamTitle: string;
  streamDurationSec: number | null;
  videoIds: string[];
  bvids: string[];
  uploaderUid: string | null;
  uploaderName: string;
  totalVideoDurationSec: number | null;
  coverageRatio: number | null;
  reasons: string[];
  suggestedNote: string;
  alreadyMarkedIncomplete: boolean;
}
export interface IncompleteVideoScanResponse { ok: true; candidates: IncompleteVideoCandidateDto[]; scannedStreams: number; scannedGroups: number }
export interface BatchMarkIncompleteInput { items: Array<{ videoIds: string[]; isIncomplete: boolean; incompleteNote?: string | null }> }
export interface BatchMarkIncompleteResponse { ok: true; updatedCount: number }
export interface StreamVideoDto { id: string; streamId: string; bvid: string; title: string; uploaderUid: string | null; uploaderName: string; coverUrl: string | null; partIndex: number | null; partLabel: string | null; sortOrder: number | null; isIncomplete: boolean; incompleteNote: string | null; availability: VideoAvailability; pages: VideoSourcePage[]; workAnchors: Record<string, WorkAnchor>; chapterNotes: ChapterNotes | null; lastCheckedAt: string | null; createdAt: string; updatedAt: string }
export interface ClipDto { id: string; bvid: string; workId: string | null; streamId: string | null; title: string; uploaderUid: string | null; uploaderName: string; coverUrl: string | null; durationSec: number | null; pubDate: string | null; availability: VideoAvailability; lastCheckedAt?: string | null; createdAt: string; updatedAt: string }
export interface StreamSummaryDto { id: string; streamDate: string; startTime: string | null; durationSec: number | null; title: string; quickTags: string[]; externalLiveId: string | null; status: StreamStatus; autoPublished?: boolean; createdAt: string; updatedAt: string }
export interface ClaimedIngestVideoDto { streamId: string; streamTitle: string; streamDate: string }
export interface DanmakusLiveDto { liveId: string; title: string; streamDate: string; startTime: string; durationSec: number; startMs: number; stopMs: number; existingStreamId: string | null; source?: string; area?: string | null; coverUrl?: string | null; titleHistory?: Array<{ title: string; area?: string | null; at: number }> }
export type LiveSessionDto = DanmakusLiveDto;
export interface StreamDetailDto extends StreamSummaryDto { aiDraftJson: string | null; works: StreamWorkDto[]; videos: StreamVideoDto[]; clips: ClipDto[]; videoSourcePriority?: VideoSourcePriorityItem[] }
export interface PublicWorkSummaryDto extends WorkDto { firstStreamDate: string | null; latestStreamDate: string | null; clipCount: number }
export interface PublicWorkListResponse { ok: true; items: PublicWorkSummaryDto[]; counts: Record<WorkCategory | "all", number>; statusCounts: Record<WorkStatus | "all", number> }
export interface PublicWorkStreamEntryDto { streamId: string; streamDate: string; startTime: string | null; durationSec: number | null; title: string; quickTags: string[]; episodeEnd: number | null; progressNote: string | null; videos: StreamVideoDto[]; primaryVideo: StreamVideoDto | null; primaryAnchor: WorkAnchor | null; hasActiveVideo: boolean }
export interface PublicWorkDetailDto { work: PublicWorkSummaryDto; streams: PublicWorkStreamEntryDto[]; clips: ClipDto[]; videoSourcePriority?: VideoSourcePriorityItem[] }
export interface PublicStreamSummaryDto extends StreamSummaryDto { works: Array<{ id: string; slug: string; title: string; category: WorkCategory; isCommentary: boolean; coverUrl: string | null; posterUrl: string | null; episodeEnd: number | null; progressNote: string | null }>; activeVideoCount: number; totalVideoCount: number; clipCount: number; liveCoverUrl?: string | null; firstVideoCoverUrl: string | null; allActiveVideosIncomplete: boolean }
export interface PublicCalendarDayDto { date: string; streamCount: number; hasActiveVideo: boolean; quickTags: string[]; workTitles: string[]; streamIds: string[] }
export interface PublicStreamActivityDayDto { date: string; streamCount: number; totalDurationSec: number; hasActiveVideo: boolean; topTitle: string; streamIds: string[] }
export interface PublicStreamListResponse { ok: true; items: PublicStreamSummaryDto[]; total: number; availableQuickTags: string[]; calendarMonth: string | null; calendarDays: PublicCalendarDayDto[]; activityDays: PublicStreamActivityDayDto[] }
export type PublicStreamDetailDto = Omit<StreamDetailDto, "aiDraftJson">;
export interface TrackedUpDto { uid: string; name: string; avatarUrl: string | null; roles: TrackedUpRole[]; isActive: boolean; showInThanks: boolean; sourcePriority: number | null; createdAt: string; updatedAt: string }
export interface ContributorDto { id: string; uid: string | null; name: string; avatarUrl: string | null; role: string; contributionNote: string | null; linkUrl: string | null; createdAt: string; updatedAt: string }
export interface BlocklistEntryDto { targetType: BlocklistTargetType; targetValue: string; targetName: string | null; reason: string | null; createdAt: string }
export interface AboutOpenDataCreditItem { id: string; name: string; url: string; desc: string }
export interface AboutFaqItem { id: string; question: string; answer: string }
export interface AboutPageConfig {
  heroImageUrl: string | null; pageTitle: string; pageSubtitle: string; streamerName: string; streamerUid: string;
  streamerRoomId: string; streamerAvatarUrl: string | null; introBody: string; principles: string[]; showStats: boolean;
  creditsIntro: string; contributorsIntro: string; openDataCredits: AboutOpenDataCreditItem[]; openDataFootnote: string;
  faqIntro: string; faqs: AboutFaqItem[]; optOutTitle: string; optOutNotice: string; optOutHideTitle: string;
  optOutHideDesc: string; optOutRemoveTitle: string; optOutRemoveDesc: string; disclaimer: string; license: string; repositoryUrl: string;
}
export interface PublicAboutStatsDto { watchWorkCount: number; gameWorkCount: number; completedWorkCount: number; publishedStreamCount: number; activeVideoCount: number; activeClipCount: number; earliestStreamDate: string | null; latestStreamDate: string | null }
export interface PublicAboutDto { site: { name: string; subtitle: string; streamerName: string; disclaimer: string; license: string; timezone: string; purpose: string; principles: readonly string[] }; trackedUps: TrackedUpDto[]; contributors: ContributorDto[]; config: AboutPageConfig; stats: PublicAboutStatsDto }
export interface HealthResponse { ok: boolean; service: string; phase: string; runtime: "bun"; db: "ok" | "error"; latencyMs?: number; error?: string; timestamp: string }
export interface SecretFieldView {
  configured: boolean;
  source: "db" | "env" | "none";
  masked: string | null;
}
export interface WorkLookupSecretsView {
  tmdbApiToken: SecretFieldView;
  igdbClientId: SecretFieldView;
  igdbClientSecret: SecretFieldView;
  steamGridDbApiKey: SecretFieldView;
  updatedAt: string | null;
}
export interface WorkLookupSecretsPatch {
  tmdbApiToken?: string;
  clearTmdbApiToken?: boolean;
  igdbClientId?: string;
  clearIgdbClientId?: boolean;
  igdbClientSecret?: string;
  clearIgdbClientSecret?: boolean;
  steamGridDbApiKey?: string;
  clearSteamGridDbApiKey?: boolean;
}
export interface RuntimeOpsConfigView {
  liveIngestToken: SecretFieldView;
  livePollEnabled: boolean;
  livePollEnabledSource: "db" | "env" | "default";
  livePollIntervalMs: number;
  livePollIntervalSource: "db" | "default";
  turnstileSiteKey: string;
  turnstileSiteKeySource: "db" | "env" | "none";
  turnstileSecretKey: SecretFieldView;
  suggestionAllowMathFallback: boolean;
  suggestionAllowMathFallbackSource: "db" | "env" | "default";
  imageCacheMaxMb: number;
  imageCacheMaxMbSource: "db" | "env" | "default";
  updatedAt: string | null;
}
export interface RuntimeOpsConfigPatch {
  liveIngestToken?: string;
  clearLiveIngestToken?: boolean;
  livePollEnabled?: boolean;
  resetLivePollEnabled?: boolean;
  livePollIntervalMs?: number;
  resetLivePollIntervalMs?: boolean;
  turnstileSiteKey?: string;
  clearTurnstileSiteKey?: boolean;
  turnstileSecretKey?: string;
  clearTurnstileSecretKey?: boolean;
  suggestionAllowMathFallback?: boolean;
  resetSuggestionAllowMathFallback?: boolean;
  imageCacheMaxMb?: number;
  resetImageCacheMaxMb?: boolean;
}
export interface ImageCacheStatsDto { fileCount: number; totalBytes: number; maxBytes: number; maxMb: number }
export interface ImageCachePruneResultDto {
  mode: "limit" | "all";
  removedFiles: number;
  freedBytes: number;
  stats: ImageCacheStatsDto;
}
export type RecapVisibilityMode = "window" | "always" | "hidden";
export interface RecapEntryConfig {
  visibilityMode: RecapVisibilityMode;
  windowStart: string;
  windowEnd: string;
}
export interface RecapEntryConfigResponse {
  config: RecapEntryConfig;
  customized: boolean;
  updatedAt: string | null;
}
export interface RecapRecordsConfig {
  dayCutoffHour: number;
  mergeGapMin: number;
}
export interface RecapRecordsConfigResponse {
  config: RecapRecordsConfig;
  customized: boolean;
  updatedAt: string | null;
}
export interface PublicRecapEntryMeta extends RecapEntryConfig {
  isEntryVisible: boolean;
  defaultYear: number;
  availableYears: number[];
}

export interface SiteProfileConfig {
  name: string;
  subtitle: string;
  streamerName: string;
  streamerUid: string;
  streamerRoomId: string;
  defaultTheme: ThemeId;
  disclaimer: string;
  repositoryUrl: string;
}
export interface SiteProfileResponse { config: SiteProfileConfig; customized: boolean; updatedAt: string | null }
export interface PublicMetaResponse extends SiteProfileConfig {
  timezone: string;
  phase: string;
  recapEntry: PublicRecapEntryMeta;
}

export interface RecapStreamRef {
  id: string;
  streamDate: string;
  startTime: string;
  durationSec: number;
  title: string;
}
export interface RecapRecordItem {
  durationSec: number;
  label: string;
  streams: RecapStreamRef[];
}
export interface RecapStreakRecord {
  days: number;
  startDate: string;
  endDate: string;
}
export interface RecapClockRecord {
  clock: string;
  effectiveSec: number;
  isNextDay: boolean;
  stream: RecapStreamRef;
}
export interface RecapShortestRestRecord {
  gapSec: number;
  previousEndClock: string;
  nextStartClock: string;
  previousStream: RecapStreamRef;
  nextStream: RecapStreamRef;
}
export interface RecapContentMixItem {
  key: string;
  label: string;
  kind: "category" | "tag";
  streamCount: number;
  sharePct: number;
  monthlyCounts?: number[];
}
export type RecapMonthlySegmentKind = "work" | "tag" | "other";
export interface RecapMonthlySegment {
  kind: RecapMonthlySegmentKind;
  workId: string;
  slug: string | null;
  title: string;
  category: WorkCategory | null;
  coverUrl: string | null;
  posterUrl: string | null;
  colorSlot: number;
  durationSec: number;
  streamCount: number;
  yearSharePct: number;
  monthSharePct: number;
}
export interface RecapFeaturedTagLegendItem {
  tagId: string;
  label: string;
  colorSlot: number;
  streamCount: number;
  estimatedDurationSec: number;
}
export interface RecapMonthlyWorkEntry {
  workId: string;
  slug: string;
  title: string;
  category: WorkCategory;
  coverUrl: string | null;
  posterUrl: string | null;
  colorSlot: number | null;
  streamCount: number;
  durationSec: number;
  monthSharePct: number;
  isFirstMonthInYear: boolean;
  isNewInYear: boolean;
}
export interface RecapMonthlyItem {
  month: number;
  streamCount: number;
  totalDurationSec: number;
  yearSharePct: number;
  segments: RecapMonthlySegment[];
  works: RecapMonthlyWorkEntry[];
  topTags: string[];
  highlightStream: RecapStreamRef | null;
}
export interface RecapWorkItem {
  id: string;
  slug: string;
  title: string;
  category: WorkCategory;
  status: WorkStatus;
  coverUrl: string | null;
  posterUrl: string | null;
  currentEpisode: number;
  totalEpisodes: number | null;
  progressSummary: string | null;
  streamCount: number;
  estimatedDurationSec: number;
  yearSharePct: number;
  monthlyCounts: number[];
  monthlyDurationSec: number[];
  firstStreamDate: string | null;
  lastStreamDate: string | null;
  allTimeFirstStreamDate: string | null;
  isNewInYear: boolean;
  clipCount: number;
  streams: RecapStreamRef[];
  colorSlot: number | null;
}
export interface RecapOverview {
  totalStreams: number;
  totalDurationSec: number;
  avgDurationSec: number;
  activeDays: number;
  uniqueGamesCount: number;
  uniqueWatchCount: number;
  prevYear: {
    year: number;
    totalStreams: number;
    totalDurationSec: number;
    streamsDeltaPct: number | null;
    durationDeltaPct: number | null;
  } | null;
  records: {
    longestStream: RecapRecordItem | null;
    longestCalendarDay: RecapRecordItem | null;
    longestSliding24h: RecapRecordItem | null;
    longestStreak: RecapStreakRecord | null;
    latestEnd: RecapClockRecord | null;
    latestStart: RecapClockRecord | null;
    shortestRest: RecapShortestRestRecord | null;
  };
}
export interface RecapDailyActivityItem {
  date: string;
  streamCount: number;
  durationSec: number;
}
export interface PublicRecapResponse {
  year: number;
  availableYears: number[];
  generatedAt: string;
  streamerAvatarUrl: string | null;
  overview: RecapOverview;
  dailyActivity: RecapDailyActivityItem[];
  contentMix: RecapContentMixItem[];
  featuredWorksLegend: Array<{
    workId: string;
    slug: string;
    title: string;
    category: WorkCategory;
    coverUrl: string | null;
    colorSlot: number;
    streamCount: number;
    estimatedDurationSec: number;
  }>;
  featuredTagsLegend: RecapFeaturedTagLegendItem[];
  monthly: RecapMonthlyItem[];
  topGames: RecapWorkItem[];
  watchWorks: RecapWorkItem[];
}
