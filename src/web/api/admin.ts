import type {
  AdminAuditLogListResponse,
  AdminAuditTargetType,
  AdminLoginCodeIssueDto,
  AdminStreamStatusCounts,
  AdminSuggestionListResponse,
  AdminSuggestionReviewInput,
  AdminSuggestionReviewResponse,
  AdminSuggestionStatusCounts,
  AdminUser,
  AdminUserRecordDto,
  BatchMarkIncompleteInput,
  BatchMarkIncompleteResponse,
  BilibiliVideoLookupResult,
  BlocklistEntryDto,
  BlocklistTargetType,
  ChapterNotes,
  ClipDto,
  ClipFilterConfig,
  ContributorDto,
  DanmakusLiveDto,
  ImageCachePruneResultDto,
  ImageCacheStatsDto,
  IncompleteVideoScanResponse,
  IngestJobStatus,
  RuntimeOpsConfigPatch,
  RuntimeOpsConfigView,
  SiteProfileConfig,
  SiteProfileResponse,
  StreamDetailDto,
  StreamStatus,
  StreamSummaryDto,
  StreamVideoDto,
  StreamWorkDto,
  SuggestionStatus,
  SuggestionType,
  TrackedUpDto,
  TrackedUpRole,
  VideoAvailability,
  WorkAnchor,
  WorkArtworkLookupResult,
  WorkCategory,
  WorkDomain,
  WorkDto,
  WorkLookupCandidate,
  WorkLookupConfig,
  WorkLookupSecretsPatch,
  WorkLookupSecretsView,
  WorkStatus,
} from "../../shared/types";

export class AdminApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(
    status: number,
    message: string,
    details?: unknown,
    code?: string,
  ) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface SettingResponse<T> {
  config: T;
  customized: boolean;
  updatedAt: string | null;
}

export interface BilibiliVideoCheckResult {
  item: BilibiliVideoLookupResult;
  blocked: {
    bvid: boolean;
    uid: boolean;
  };
}

export interface WorkLookupResponse {
  items: WorkLookupCandidate[];
  tmdbConfigured: boolean;
  warnings: string[];
}

export interface BatchCreateWorksResult {
  created: WorkDto[];
  existing: WorkDto[];
}

export interface CreateWorkInput {
  slug?: string;
  category: WorkCategory;
  isCommentary?: boolean;
  title: string;
  aliases?: string[];
  status?: WorkStatus;
  currentEpisode?: number | null;
  totalEpisodes?: number | null;
  progressSummary?: string | null;
  externalRef?: string | null;
  coverUrl?: string | null;
  posterUrl?: string | null;
}

export type UpdateWorkInput = Partial<CreateWorkInput>;

export interface UpsertStreamWorkInput {
  episodeEnd?: number | null;
  progressNote?: string | null;
  sortOrder?: number;
  syncCurrentEpisode?: boolean;
}

export interface StreamWorkLinkInput extends UpsertStreamWorkInput {
  workId: string;
}

export interface CreateStreamInput {
  title?: string;
  streamDate?: string;
  startTime?: string | null;
  durationSec?: number | null;
  quickTags?: string[];
  status?: StreamStatus;
  externalLiveId?: string | null;
  works?: StreamWorkLinkInput[];
  bvid?: string;
}

export interface BatchImportDanmakusStreamItem {
  externalLiveId: string;
  title: string;
  streamDate: string;
  startTime?: string | null;
  durationSec?: number | null;
}

export interface BatchImportDanmakusStreamsResult {
  created: StreamDetailDto[];
  skippedLiveIds: string[];
}

export interface UpdateStreamInput {
  title?: string;
  streamDate?: string;
  startTime?: string | null;
  durationSec?: number | null;
  quickTags?: string[];
  status?: StreamStatus;
  externalLiveId?: string | null;
}

export interface CreateStreamVideoInput {
  bvid: string;
  partIndex?: number | null;
  partLabel?: string | null;
  sortOrder?: number | null;
  isIncomplete?: boolean;
  incompleteNote?: string | null;
  workAnchors?: Record<string, WorkAnchor>;
  chapterNotes?: ChapterNotes | null;
}

export interface UpdateStreamVideoInput {
  partIndex?: number | null;
  partLabel?: string | null;
  sortOrder?: number | null;
  isIncomplete?: boolean;
  incompleteNote?: string | null;
  availability?: VideoAvailability;
  workAnchors?: Record<string, WorkAnchor>;
  chapterNotes?: ChapterNotes | null;
}

export type ReorderStreamVideosInput =
  | { reset: true }
  | { groupOrders: Array<{ videoIds: string[]; sortOrder: number | null }> };

export interface ScanIncompleteVideosParams {
  minRatio?: number;
  minGapSec?: number;
  maxStreamDurationSec?: number;
  includeAlreadyMarked?: boolean;
}

export interface ListAdminClipsParams { workId?: string; streamId?: string }
export interface CreateAdminClipInput {
  bvid: string;
  workId?: string | null;
  streamId?: string | null;
  title?: string;
  uploaderName?: string;
  uploaderUid?: string | null;
  coverUrl?: string | null;
  durationSec?: number | null;
  pubDate?: string | null;
}
export interface UpdateAdminClipInput {
  workId?: string | null;
  streamId?: string | null;
  availability?: VideoAvailability;
  title?: string;
}

export interface CreateTrackedUpInput {
  uid: string;
  roles: TrackedUpRole[];
  name?: string;
  isActive?: boolean;
  showInThanks?: boolean;
}

export interface UpdateTrackedUpInput {
  roles?: TrackedUpRole[];
  name?: string;
  isActive?: boolean;
  showInThanks?: boolean;
}

export interface CreateContributorInput {
  uid?: string | null;
  name?: string;
  role?: string;
  contributionNote?: string | null;
  linkUrl?: string | null;
}

export type UpdateContributorInput = Partial<CreateContributorInput>;

export interface AddBlocklistInput {
  targetType: BlocklistTargetType;
  targetValue: string;
  targetName?: string | null;
  reason?: string | null;
}

export interface BlocklistCleanupStats {
  trackedUpsDisabled: number;
  contributorsRemoved: number;
  videosRemoved: number;
  clipsRemoved: number;
  chapterNotesCleared: number;
}

export interface AddBlocklistResult {
  item: BlocklistEntryDto;
  cleaned: BlocklistCleanupStats;
}

export interface WorkLookupConfigPatch {
  providers?: Partial<
    Record<
      keyof WorkLookupConfig["providers"],
      Partial<WorkLookupConfig["providers"][keyof WorkLookupConfig["providers"]]>
    >
  >;
  categoryProviders?: Partial<WorkLookupConfig["categoryProviders"]>;
  enrichTmdbTvEpisodes?: boolean;
  ranking?: Partial<WorkLookupConfig["ranking"]>;
}

import type { ClaimedIngestVideoDto, IngestJobDto } from "../../shared/types";

export async function listIngestJobs(limit = 20, signal?: AbortSignal): Promise<{ items: IngestJobDto[]; claimedVideos: Record<string, ClaimedIngestVideoDto> }> {
  const data = await requestJson<{ ok: true; items: IngestJobDto[]; claimedVideos?: Record<string, ClaimedIngestVideoDto> }>(
    `/api/admin/ingest-jobs?limit=${encodeURIComponent(String(limit))}`, { method: "GET", signal });
  return { items: data.items, claimedVideos: data.claimedVideos ?? {} };
}

interface ApiErrorPayload {
  ok?: false;
  error?: string;
  code?: string;
  details?: unknown;
}

function buildQuery(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const trimmed = value?.trim();
    if (trimmed) {
      search.set(key, trimmed);
    }
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  if (init?.body !== undefined && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      ...init,
      headers,
    });
  } catch (err) {
    if (
      (err instanceof DOMException && err.name === "AbortError") ||
      init?.signal?.aborted
    ) {
      throw err;
    }
    const message =
      err instanceof Error ? err.message : "网络请求失败，请检查服务连接";
    throw new AdminApiError(0, message);
  }

  const rawText = await response.text();
  let payload: (T & { ok?: boolean }) | ApiErrorPayload | null = null;
  if (rawText) {
    try {
      payload = JSON.parse(rawText) as
        | (T & { ok?: boolean })
        | ApiErrorPayload;
    } catch {
      payload = null;
    }
  }

  if (!response.ok || (payload && "ok" in payload && payload.ok === false)) {
    const errPayload = payload as ApiErrorPayload | null;
    const fallbackMessage =
      response.status === 401
        ? "登录状态已失效，请重新登录管理后台"
        : response.status === 403
          ? "当前账号无权执行该操作"
          : response.status === 404
            ? "未找到请求的记录"
            : `请求失败（HTTP ${response.status}）`;
    throw new AdminApiError(
      response.status,
      errPayload?.error || fallbackMessage,
      errPayload?.details,
      errPayload?.code,
    );
  }

  if (!payload) {
    throw new AdminApiError(response.status, "服务端返回了无法解析的响应内容");
  }

  return payload as T;
}

export async function getAboutPageSettings() {
  return requestJson<{ ok: true; config: import("@/shared/types").AboutPageConfig; customized: boolean; updatedAt: string | null }>("/api/admin/settings/about-page");
}
export async function saveAboutPageSettings(config: import("@/shared/types").AboutPageConfig) {
  return requestJson<{ ok: true; config: import("@/shared/types").AboutPageConfig; customized: boolean; updatedAt: string }>("/api/admin/settings/about-page", { method: "PUT", body: JSON.stringify(config) });
}
export async function resetAboutPageSettings() {
  return requestJson<{ ok: true; config: import("@/shared/types").AboutPageConfig; customized: boolean; updatedAt: null }>("/api/admin/settings/about-page", { method: "DELETE" });
}
export async function uploadAboutAsset(file: File) {
  const form = new FormData(); form.set("file", file);
  return requestJson<{ ok: true; url: string }>("/api/admin/settings/about-assets", { method: "POST", body: form });
}
export async function lookupBilibiliUser(input: string, signal?: AbortSignal) {
  return requestJson<{ ok: true; item: { uid: string; name: string; avatarUrl: string | null }; blocked: boolean }>(`/api/admin/bilibili/user${buildQuery({ input })}`, { signal });
}

// ============================================================================
// Identity
// ============================================================================

export interface BilibiliQrGenerateResult {
  url: string;
  qrcodeKey: string;
}

export type BilibiliQrPollResult =
  | { status: "pending" | "scanned" | "expired" }
  | { status: "confirmed"; user: AdminUser };

export async function generateBilibiliQr(signal?: AbortSignal): Promise<BilibiliQrGenerateResult> {
  return requestJson<BilibiliQrGenerateResult>("/api/auth/bilibili/qr", { method: "POST", signal });
}

export async function pollBilibiliQr(qrcodeKey: string, signal?: AbortSignal): Promise<BilibiliQrPollResult> {
  return requestJson<BilibiliQrPollResult>(
    `/api/auth/bilibili/poll${buildQuery({ qrcodeKey })}`,
    { method: "GET", signal },
  );
}

export async function loginWithOneTimeCode(code: string): Promise<AdminUser> {
  const data = await requestJson<{ user: AdminUser }>("/api/auth/one-time-login", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  return data.user;
}

export async function loginWithEmergencyPassword(password: string): Promise<AdminUser> {
  const data = await requestJson<{ user: AdminUser }>("/api/auth/emergency-login", {
    method: "POST",
    body: JSON.stringify({ password }),
  });
  return data.user;
}

export async function logoutAdmin(): Promise<void> {
  await requestJson<{ ok: true }>("/api/auth/logout", { method: "POST" });
}

export async function getAuthSession(signal?: AbortSignal): Promise<AdminUser | null> {
  const data = await requestJson<{ ok: true; user: AdminUser | null }>("/api/auth/session", { method: "GET", signal });
  return data.user;
}

export async function getAdminMe(signal?: AbortSignal): Promise<AdminUser> {
  const data = await requestJson<{ ok: true; user: AdminUser }>(
    "/api/admin/me",
    {
      method: "GET",
      signal,
    },
  );
  return data.user;
}

export interface CreateAdminUserInput {
  uid: string;
  name?: string | null;
  note?: string | null;
  isActive?: boolean;
}

export interface UpdateAdminUserInput {
  name?: string;
  note?: string | null;
  isActive?: boolean;
}

export async function listAdminUsers(signal?: AbortSignal): Promise<AdminUserRecordDto[]> {
  const data = await requestJson<{ items: AdminUserRecordDto[] }>("/api/admin/users", { method: "GET", signal });
  return data.items;
}

export async function createAdminUser(input: CreateAdminUserInput): Promise<AdminUserRecordDto> {
  const data = await requestJson<{ item: AdminUserRecordDto }>("/api/admin/users", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.item;
}

export async function updateAdminUser(uid: string, input: UpdateAdminUserInput): Promise<AdminUserRecordDto> {
  const data = await requestJson<{ item: AdminUserRecordDto }>(`/api/admin/users/${encodeURIComponent(uid)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return data.item;
}

export async function deleteAdminUser(uid: string): Promise<{ deletedUid: string }> {
  return requestJson<{ deletedUid: string }>(`/api/admin/users/${encodeURIComponent(uid)}`, { method: "DELETE" });
}

export async function issueAdminLoginCode(uid: string, ttlMinutes = 15): Promise<AdminLoginCodeIssueDto> {
  const data = await requestJson<{ item: AdminLoginCodeIssueDto }>(
    `/api/admin/users/${encodeURIComponent(uid)}/login-code`,
    { method: "POST", body: JSON.stringify({ ttlMinutes }) },
  );
  return data.item;
}

export async function revokeAdminLoginCode(uid: string): Promise<{ revokedCount: number }> {
  return requestJson<{ revokedCount: number }>(
    `/api/admin/users/${encodeURIComponent(uid)}/login-code`,
    { method: "DELETE" },
  );
}

export interface ListAdminAuditLogsParams {
  actorUid?: string;
  targetType?: AdminAuditTargetType;
  action?: string;
  from?: string;
  to?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export async function listAdminAuditLogs(
  params?: ListAdminAuditLogsParams,
  signal?: AbortSignal,
): Promise<AdminAuditLogListResponse> {
  return requestJson<AdminAuditLogListResponse>(
    `/api/admin/audit-logs${buildQuery({
      actorUid: params?.actorUid,
      targetType: params?.targetType,
      action: params?.action,
      from: params?.from,
      to: params?.to,
      q: params?.q,
      page: params?.page?.toString(),
      pageSize: params?.pageSize?.toString(),
    })}`,
    { method: "GET", signal },
  );
}

// ============================================================================
// Settings
// ============================================================================

export async function getWorkLookupSettings(
  signal?: AbortSignal,
): Promise<SettingResponse<WorkLookupConfig>> {
  const data = await requestJson<
    { ok: true } & SettingResponse<WorkLookupConfig>
  >("/api/admin/settings/work-lookup", { method: "GET", signal });
  return {
    config: data.config,
    customized: data.customized,
    updatedAt: data.updatedAt,
  };
}

export async function saveWorkLookupSettings(
  patch: WorkLookupConfigPatch,
): Promise<SettingResponse<WorkLookupConfig>> {
  const data = await requestJson<
    { ok: true } & SettingResponse<WorkLookupConfig>
  >("/api/admin/settings/work-lookup", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
  return {
    config: data.config,
    customized: data.customized,
    updatedAt: data.updatedAt,
  };
}

export async function resetWorkLookupSettings(): Promise<
  SettingResponse<WorkLookupConfig>
> {
  const data = await requestJson<
    { ok: true } & SettingResponse<WorkLookupConfig>
  >("/api/admin/settings/work-lookup", { method: "DELETE" });
  return {
    config: data.config,
    customized: data.customized,
    updatedAt: data.updatedAt,
  };
}

export async function getStreamQuickTags(
  signal?: AbortSignal,
): Promise<SettingResponse<string[]>> {
  const data = await requestJson<{ ok: true } & SettingResponse<string[]>>(
    "/api/admin/settings/stream-quick-tags",
    { method: "GET", signal },
  );
  return {
    config: data.config,
    customized: data.customized,
    updatedAt: data.updatedAt,
  };
}

export async function saveStreamQuickTags(
  tags: string[],
): Promise<SettingResponse<string[]>> {
  const data = await requestJson<{ ok: true } & SettingResponse<string[]>>(
    "/api/admin/settings/stream-quick-tags",
    {
      method: "PUT",
      body: JSON.stringify(tags),
    },
  );
  return {
    config: data.config,
    customized: data.customized,
    updatedAt: data.updatedAt,
  };
}

export async function resetStreamQuickTags(): Promise<
  SettingResponse<string[]>
> {
  const data = await requestJson<{ ok: true } & SettingResponse<string[]>>(
    "/api/admin/settings/stream-quick-tags",
    { method: "DELETE" },
  );
  return {
    config: data.config,
    customized: data.customized,
    updatedAt: data.updatedAt,
  };
}

export async function getClipFilterSettings(
  signal?: AbortSignal,
): Promise<SettingResponse<ClipFilterConfig>> {
  const data = await requestJson<
    { ok: true } & SettingResponse<ClipFilterConfig>
  >("/api/admin/settings/clip-filter", { method: "GET", signal });
  return {
    config: data.config,
    customized: data.customized,
    updatedAt: data.updatedAt,
  };
}

export async function saveClipFilterSettings(
  config: ClipFilterConfig,
): Promise<SettingResponse<ClipFilterConfig>> {
  const data = await requestJson<
    { ok: true } & SettingResponse<ClipFilterConfig>
  >("/api/admin/settings/clip-filter", {
    method: "PUT",
    body: JSON.stringify(config),
  });
  return {
    config: data.config,
    customized: data.customized,
    updatedAt: data.updatedAt,
  };
}

export async function resetClipFilterSettings(): Promise<
  SettingResponse<ClipFilterConfig>
> {
  const data = await requestJson<
    { ok: true } & SettingResponse<ClipFilterConfig>
  >("/api/admin/settings/clip-filter", { method: "DELETE" });
  return {
    config: data.config,
    customized: data.customized,
    updatedAt: data.updatedAt,
  };
}

// ============================================================================
// Bilibili Lookup
// ============================================================================

export async function lookupBilibiliVideo(
  bvid: string,
  signal?: AbortSignal,
): Promise<BilibiliVideoCheckResult> {
  const query = buildQuery({ bvid });
  const data = await requestJson<{
    ok: true;
    item: BilibiliVideoLookupResult;
    blocked: { bvid: boolean; uid: boolean };
  }>(`/api/admin/bilibili/video${query}`, { method: "GET", signal });
  return {
    item: data.item,
    blocked: data.blocked,
  };
}

// ============================================================================
// Danmakus Live Catalog
// ============================================================================

export async function listDanmakusLives(
  params?: {
    date?: string;
    dateFrom?: string;
    dateTo?: string;
    q?: string;
    limit?: number;
    refresh?: boolean;
  },
  signal?: AbortSignal,
): Promise<DanmakusLiveDto[]> {
  const query = buildQuery({
    date: params?.date,
    dateFrom: params?.dateFrom,
    dateTo: params?.dateTo,
    q: params?.q,
    limit:
      params?.limit !== undefined && Number.isFinite(params.limit)
        ? String(Math.max(1, Math.round(params.limit)))
        : undefined,
    refresh: params?.refresh ? "1" : undefined,
  });
  const data = await requestJson<{ ok: true; items: DanmakusLiveDto[] }>(
    `/api/admin/danmakus/lives${query}`,
    { method: "GET", signal },
  );
  return data.items;
}

// ============================================================================
// Streams, Stream Works & Stream Videos
// ============================================================================

export async function listAdminClips(params?: ListAdminClipsParams, signal?: AbortSignal): Promise<ClipDto[]> {
  const data = await requestJson<{ ok: true; items: ClipDto[] }>(
    `/api/admin/clips${buildQuery({ workId: params?.workId, streamId: params?.streamId })}`, { method: "GET", signal });
  return data.items;
}

export async function createAdminClip(input: CreateAdminClipInput): Promise<{ item: ClipDto; merged: boolean }> {
  const data = await requestJson<{ ok: true; item: ClipDto; merged: boolean }>("/api/admin/clips", {
    method: "POST", body: JSON.stringify(input),
  });
  return { item: data.item, merged: data.merged };
}

export async function updateAdminClip(id: string, patch: UpdateAdminClipInput): Promise<ClipDto> {
  const data = await requestJson<{ ok: true; item: ClipDto }>(`/api/admin/clips/${encodeURIComponent(id)}`, {
    method: "PATCH", body: JSON.stringify(patch),
  });
  return data.item;
}

export async function deleteAdminClip(id: string): Promise<void> {
  await requestJson<{ ok: true; id: string }>(`/api/admin/clips/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function listStreams(
  params?: {
    status?: StreamStatus | "";
    q?: string;
    quickTag?: string;
    dateFrom?: string;
    dateTo?: string;
    autoPublished?: boolean;
    page?: number;
    pageSize?: number;
  },
  signal?: AbortSignal,
): Promise<StreamSummaryDto[]> {
  const query = buildQuery({
    status: params?.status,
    q: params?.q,
    quickTag: params?.quickTag,
    dateFrom: params?.dateFrom,
    dateTo: params?.dateTo,
    autoPublished: params?.autoPublished ? "1" : undefined,
    page: params?.page !== undefined ? String(params.page) : undefined,
    pageSize: params?.pageSize !== undefined ? String(params.pageSize) : undefined,
  });
  const data = await requestJson<{ ok: true; items: StreamSummaryDto[] }>(
    `/api/admin/streams${query}`,
    { method: "GET", signal },
  );
  return data.items;
}

export async function listStreamsWithDetail(
  params?: {
    status?: StreamStatus | "";
    q?: string;
    quickTag?: string;
    dateFrom?: string;
    dateTo?: string;
    autoPublished?: boolean;
    page?: number;
    pageSize?: number;
  },
  signal?: AbortSignal,
): Promise<StreamDetailDto[]> {
  const query = buildQuery({
    status: params?.status,
    q: params?.q,
    quickTag: params?.quickTag,
    dateFrom: params?.dateFrom,
    dateTo: params?.dateTo,
    autoPublished: params?.autoPublished ? "1" : undefined,
    page: params?.page !== undefined ? String(params.page) : undefined,
    pageSize: params?.pageSize !== undefined ? String(params.pageSize) : undefined,
    includeDetail: "1",
  });
  const data = await requestJson<{ ok: true; items: StreamDetailDto[] }>(
    `/api/admin/streams${query}`,
    { method: "GET", signal },
  );
  return data.items;
}

export async function listStreamsWithDetailAndCounts(
  params?: {
    status?: StreamStatus | "";
    q?: string;
    quickTag?: string;
    dateFrom?: string;
    dateTo?: string;
    autoPublished?: boolean;
    page?: number;
    pageSize?: number;
  },
  signal?: AbortSignal,
): Promise<{ items: StreamDetailDto[]; statusCounts: AdminStreamStatusCounts; availableYears: number[]; total: number; page: number; pageSize: number }> {
  const query = buildQuery({
    status: params?.status,
    q: params?.q,
    quickTag: params?.quickTag,
    dateFrom: params?.dateFrom,
    dateTo: params?.dateTo,
    autoPublished: params?.autoPublished ? "1" : undefined,
    page: params?.page !== undefined ? String(params.page) : undefined,
    pageSize: params?.pageSize !== undefined ? String(params.pageSize) : undefined,
    includeDetail: "1",
  });
  const data = await requestJson<{ ok: true; items: StreamDetailDto[]; statusCounts?: AdminStreamStatusCounts; availableYears?: number[]; total?: number; page?: number; pageSize?: number }>(
    `/api/admin/streams${query}`,
    { method: "GET", signal },
  );
  const statusCounts = data.statusCounts ?? { draft: 0, published: 0, archived: 0 };
  if (!data.statusCounts) {
    for (const item of data.items) {
      if (item.status === "draft" || item.status === "published" || item.status === "archived") statusCounts[item.status]++;
    }
  }
  return {
    items: data.items,
    statusCounts,
    availableYears: data.availableYears ?? [],
    total: data.total ?? data.items.length,
    page: data.page ?? params?.page ?? 1,
    pageSize: data.pageSize ?? params?.pageSize ?? (data.items.length || 25),
  };
}

export async function batchUpdateStreamStatus(
  ids: string[],
  status: StreamStatus,
): Promise<string[]> {
  const data = await requestJson<{ ok: true; ids: string[] }>(
    "/api/admin/streams/batch-status",
    {
      method: "POST",
      body: JSON.stringify({ ids, status }),
    },
  );
  return data.ids;
}

export async function batchImportDanmakusStreams(
  items: BatchImportDanmakusStreamItem[],
): Promise<BatchImportDanmakusStreamsResult> {
  const data = await requestJson<{
    ok: true;
    created: StreamDetailDto[];
    skippedLiveIds: string[];
  }>("/api/admin/streams/batch-danmakus", {
    method: "POST",
    body: JSON.stringify({ items }),
  });
  return {
    created: data.created,
    skippedLiveIds: data.skippedLiveIds,
  };
}

export async function createStream(
  input: CreateStreamInput,
): Promise<StreamDetailDto> {
  const data = await requestJson<{ ok: true; item: StreamDetailDto }>(
    "/api/admin/streams",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function getStream(id: string): Promise<StreamDetailDto> {
  const data = await requestJson<{ ok: true; item: StreamDetailDto }>(
    `/api/admin/streams/${encodeURIComponent(id)}`,
    { method: "GET" },
  );
  return data.item;
}

export async function updateStream(
  id: string,
  input: UpdateStreamInput,
): Promise<StreamDetailDto> {
  const data = await requestJson<{ ok: true; item: StreamDetailDto }>(
    `/api/admin/streams/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function updateStreamStatus(
  id: string,
  status: StreamStatus,
): Promise<StreamDetailDto> {
  const data = await requestJson<{ ok: true; item: StreamDetailDto }>(
    `/api/admin/streams/${encodeURIComponent(id)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );
  return data.item;
}

export async function deleteStream(id: string): Promise<string> {
  const data = await requestJson<{ ok: true; id: string }>(
    `/api/admin/streams/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return data.id;
}

export async function upsertStreamWork(
  streamId: string,
  workId: string,
  input: UpsertStreamWorkInput,
): Promise<StreamWorkDto> {
  const data = await requestJson<{ ok: true; item: StreamWorkDto }>(
    `/api/admin/streams/${encodeURIComponent(streamId)}/works/${encodeURIComponent(workId)}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function removeStreamWork(
  streamId: string,
  workId: string,
): Promise<string> {
  const data = await requestJson<{ ok: true; workId: string }>(
    `/api/admin/streams/${encodeURIComponent(streamId)}/works/${encodeURIComponent(workId)}`,
    { method: "DELETE" },
  );
  return data.workId;
}

export async function addStreamVideo(
  streamId: string,
  input: CreateStreamVideoInput,
): Promise<StreamVideoDto> {
  const data = await requestJson<{ ok: true; item: StreamVideoDto }>(
    `/api/admin/streams/${encodeURIComponent(streamId)}/videos`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function updateStreamVideo(
  streamId: string,
  videoId: string,
  input: UpdateStreamVideoInput,
): Promise<StreamVideoDto> {
  const data = await requestJson<{ ok: true; item: StreamVideoDto }>(
    `/api/admin/streams/${encodeURIComponent(streamId)}/videos/${encodeURIComponent(videoId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export function reorderStreamVideos(streamId: string, input: ReorderStreamVideosInput) {
  return requestJson<{ ok: true; updatedCount: number }>(`/api/admin/streams/${encodeURIComponent(streamId)}/videos/order`, {
    method: "PUT", body: JSON.stringify(input),
  });
}

export function scanIncompleteVideos(params: ScanIncompleteVideosParams = {}, signal?: AbortSignal) {
  const query = buildQuery(Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, String(value)])));
  return requestJson<IncompleteVideoScanResponse>(`/api/admin/videos/incomplete-scan${query}`, { method: "GET", signal });
}

export function batchMarkIncompleteVideos(input: BatchMarkIncompleteInput) {
  return requestJson<BatchMarkIncompleteResponse>("/api/admin/videos/batch-incomplete", {
    method: "POST", body: JSON.stringify(input),
  });
}

export async function syncStreamVideo(
  streamId: string,
  videoId: string,
): Promise<StreamVideoDto> {
  const data = await requestJson<{ ok: true; item: StreamVideoDto }>(
    `/api/admin/streams/${encodeURIComponent(streamId)}/videos/${encodeURIComponent(videoId)}/sync`,
    { method: "POST" },
  );
  return data.item;
}

export async function deleteStreamVideo(
  streamId: string,
  videoId: string,
): Promise<string> {
  const data = await requestJson<{ ok: true; id: string }>(
    `/api/admin/streams/${encodeURIComponent(streamId)}/videos/${encodeURIComponent(videoId)}`,
    { method: "DELETE" },
  );
  return data.id;
}

// ============================================================================
// Works & External Lookup
// ============================================================================

export interface ListWorksParams {
    group?: WorkDomain | "";
    category?: WorkCategory | "";
    status?: WorkStatus | "";
    q?: string;
    hasActiveVideo?: boolean;
}

export async function listWorks(
  params?: ListWorksParams,
  signal?: AbortSignal,
): Promise<WorkDto[]> {
  const query = buildQuery({
    group: params?.group,
    category: params?.category,
    status: params?.status,
    q: params?.q,
    hasActiveVideo: params?.hasActiveVideo ? "1" : undefined,
  });
  const data = await requestJson<{ ok: true; items: WorkDto[] }>(
    `/api/admin/works${query}`,
    { method: "GET", signal },
  );
  return data.items;
}

export async function lookupExternalWorks(
  params: {
    q: string;
    category?: WorkCategory | "all" | "";
  },
  signal?: AbortSignal,
): Promise<WorkLookupResponse> {
  const query = buildQuery({
    q: params.q,
    category: params.category || "all",
  });
  const data = await requestJson<{
    ok: true;
    items: WorkLookupCandidate[];
    tmdbConfigured: boolean;
    warnings: string[];
  }>(`/api/admin/works/lookup${query}`, { method: "GET", signal });
  return {
    items: data.items,
    tmdbConfigured: data.tmdbConfigured,
    warnings: data.warnings,
  };
}

export async function batchCreateWorks(
  items: CreateWorkInput[],
): Promise<BatchCreateWorksResult> {
  const data = await requestJson<{
    ok: true;
    created: WorkDto[];
    existing: WorkDto[];
  }>("/api/admin/works/batch", {
    method: "POST",
    body: JSON.stringify({ items }),
  });
  return {
    created: data.created,
    existing: data.existing,
  };
}

export async function createWork(input: CreateWorkInput): Promise<WorkDto> {
  const data = await requestJson<{ ok: true; item: WorkDto }>(
    "/api/admin/works",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function getWork(id: string, signal?: AbortSignal): Promise<WorkDto> {
  const data = await requestJson<{ ok: true; item: WorkDto }>(
    `/api/admin/works/${encodeURIComponent(id)}`,
    { method: "GET", signal },
  );
  return data.item;
}

export async function updateWork(
  id: string,
  input: UpdateWorkInput,
): Promise<WorkDto> {
  const data = await requestJson<{ ok: true; item: WorkDto }>(
    `/api/admin/works/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function deleteWork(id: string): Promise<string> {
  const data = await requestJson<{ ok: true; id: string }>(
    `/api/admin/works/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return data.id;
}

export async function lookupWorkArtwork(
  workId: string,
  q?: string,
  signal?: AbortSignal,
): Promise<WorkArtworkLookupResult> {
  const query = buildQuery({ q });
  const data = await requestJson<{ ok: true; item: WorkArtworkLookupResult }>(
    `/api/admin/works/${encodeURIComponent(workId)}/artwork${query}`,
    { method: "GET", signal },
  );
  return data.item;
}

// ============================================================================
// Tracked UPs
// ============================================================================

export async function listTrackedUps(
  params?: {
    role?: TrackedUpRole | "";
    isActive?: boolean | "";
  },
  signal?: AbortSignal,
): Promise<TrackedUpDto[]> {
  const query = buildQuery({
    role: params?.role || undefined,
    isActive:
      params?.isActive === "" || params?.isActive === undefined
        ? undefined
        : params.isActive
          ? "1"
          : "0",
  });
  const data = await requestJson<{ ok: true; items: TrackedUpDto[] }>(
    `/api/admin/tracked-ups${query}`,
    { method: "GET", signal },
  );
  return data.items;
}

export async function createTrackedUp(
  input: CreateTrackedUpInput,
): Promise<TrackedUpDto> {
  const data = await requestJson<{ ok: true; item: TrackedUpDto }>(
    "/api/admin/tracked-ups",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function updateTrackedUp(
  uid: string,
  input: UpdateTrackedUpInput,
): Promise<TrackedUpDto> {
  const data = await requestJson<{ ok: true; item: TrackedUpDto }>(
    `/api/admin/tracked-ups/${encodeURIComponent(uid)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function syncTrackedUp(uid: string): Promise<TrackedUpDto> {
  const data = await requestJson<{ ok: true; item: TrackedUpDto }>(
    `/api/admin/tracked-ups/${encodeURIComponent(uid)}/sync`,
    { method: "POST" },
  );
  return data.item;
}

export async function deleteTrackedUp(uid: string): Promise<string> {
  const data = await requestJson<{ ok: true; uid: string }>(
    `/api/admin/tracked-ups/${encodeURIComponent(uid)}`,
    { method: "DELETE" },
  );
  return data.uid;
}

export async function reorderTrackedUpPriority(
  uids: string[],
): Promise<{ ok: true; items: TrackedUpDto[] }> {
  return requestJson<{ ok: true; items: TrackedUpDto[] }>(
    "/api/admin/tracked-ups/priority",
    {
      method: "PUT",
      body: JSON.stringify({ uids }),
    },
  );
}

// ============================================================================
// Contributors
// ============================================================================

export async function listContributors(
  q?: string,
  signal?: AbortSignal,
): Promise<ContributorDto[]> {
  const query = buildQuery({ q });
  const data = await requestJson<{ ok: true; items: ContributorDto[] }>(
    `/api/admin/contributors${query}`,
    { method: "GET", signal },
  );
  return data.items;
}

export async function createContributor(
  input: CreateContributorInput,
): Promise<ContributorDto> {
  const data = await requestJson<{ ok: true; item: ContributorDto }>(
    "/api/admin/contributors",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function updateContributor(
  id: string,
  input: UpdateContributorInput,
): Promise<ContributorDto> {
  const data = await requestJson<{ ok: true; item: ContributorDto }>(
    `/api/admin/contributors/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function syncContributor(id: string): Promise<ContributorDto> {
  const data = await requestJson<{ ok: true; item: ContributorDto }>(
    `/api/admin/contributors/${encodeURIComponent(id)}/sync`,
    { method: "POST" },
  );
  return data.item;
}

export async function deleteContributor(id: string): Promise<string> {
  const data = await requestJson<{ ok: true; id: string }>(
    `/api/admin/contributors/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return data.id;
}

// ============================================================================
// Blocklist
// ============================================================================

export async function listBlocklist(
  targetType?: BlocklistTargetType | "",
  signal?: AbortSignal,
): Promise<BlocklistEntryDto[]> {
  const query = buildQuery({ targetType: targetType || undefined });
  const data = await requestJson<{ ok: true; items: BlocklistEntryDto[] }>(
    `/api/admin/blocklist${query}`,
    { method: "GET", signal },
  );
  return data.items;
}

export async function addBlocklistEntry(
  input: AddBlocklistInput,
): Promise<AddBlocklistResult> {
  const data = await requestJson<{
    ok: true;
    item: BlocklistEntryDto;
    cleaned: BlocklistCleanupStats;
  }>("/api/admin/blocklist", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return {
    item: data.item,
    cleaned: data.cleaned,
  };
}

export async function syncBlocklistEntry(
  targetType: BlocklistTargetType,
  targetValue: string,
): Promise<BlocklistEntryDto> {
  const data = await requestJson<{ ok: true; item: BlocklistEntryDto }>(
    `/api/admin/blocklist/${encodeURIComponent(targetType)}/${encodeURIComponent(targetValue)}/sync`,
    { method: "POST" },
  );
  return data.item;
}

export async function updateBlocklistReason(
  targetType: BlocklistTargetType,
  targetValue: string,
  reason: string | null,
): Promise<BlocklistEntryDto> {
  const data = await requestJson<{ ok: true; item: BlocklistEntryDto }>(
    `/api/admin/blocklist/${encodeURIComponent(targetType)}/${encodeURIComponent(targetValue)}`,
    { method: "PATCH", body: JSON.stringify({ reason }) },
  );
  return data.item;
}

export async function removeBlocklistEntry(
  targetType: BlocklistTargetType,
  targetValue: string,
): Promise<{ targetType: BlocklistTargetType; targetValue: string }> {
  const data = await requestJson<{
    ok: true;
    targetType: BlocklistTargetType;
    targetValue: string;
  }>(
    `/api/admin/blocklist/${encodeURIComponent(targetType)}/${encodeURIComponent(targetValue)}`,
    { method: "DELETE" },
  );
  return {
    targetType: data.targetType,
    targetValue: data.targetValue,
  };
}

// ============================================================================
// Suggestions
// ============================================================================

export interface AdminSuggestionQuery {
  status?: SuggestionStatus | "";
  type?: SuggestionType | "";
  q?: string;
  page?: number;
  pageSize?: number;
}

export async function listAdminSuggestions(
  params?: AdminSuggestionQuery,
  signal?: AbortSignal,
): Promise<AdminSuggestionListResponse> {
  const query = buildQuery({
    status: params?.status || undefined,
    type: params?.type || undefined,
    q: params?.q,
    page: params?.page !== undefined ? String(params.page) : undefined,
    pageSize: params?.pageSize !== undefined ? String(params.pageSize) : undefined,
  });
  return requestJson<AdminSuggestionListResponse>(
    `/api/admin/suggestions${query}`,
    { method: "GET", signal },
  );
}

export async function getAdminSuggestionCounts(
  signal?: AbortSignal,
): Promise<AdminSuggestionStatusCounts> {
  const data = await requestJson<{
    ok: true;
    statusCounts: AdminSuggestionStatusCounts;
  }>("/api/admin/suggestions/counts", { method: "GET", signal });
  return data.statusCounts;
}

export async function reviewAdminSuggestion(
  id: string,
  input: AdminSuggestionReviewInput,
): Promise<AdminSuggestionReviewResponse> {
  return requestJson<AdminSuggestionReviewResponse>(
    `/api/admin/suggestions/${encodeURIComponent(id)}/review`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function deleteAdminSuggestion(
  id: string,
): Promise<{ ok: true; id: string }> {
  return requestJson<{ ok: true; id: string }>(
    `/api/admin/suggestions/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

// ============================================================================
// Archive Sync Automation (Owner-only)
// ============================================================================

export interface ArchiveSyncSecretFieldDto {
  configured: boolean;
  source: "db" | "env" | "none";
  masked: string | null;
}

export interface ArchiveSyncLlmPricingDto {
  currency: string;
  inputPricePer1M: number;
  outputPricePer1M: number;
}

export interface ArchiveSyncSettingsDto {
  enabled: boolean;
  disableClips: boolean;
  autoPublishEnabled: boolean;
  autoPublishDelayHours: number;
  autoPublishAllowNewWorks: boolean;
  intervalMs: number;
  archiveLookbackDays: number;
  clipLookbackDays: number;
  liveSettleDelayMs: number;
  availabilityBatchSize: number;
  gatewayUrl: string;
  gatewayToken: ArchiveSyncSecretFieldDto;
  llmBaseUrl: string;
  llmApiKey: ArchiveSyncSecretFieldDto;
  llmModel: string;
  llmTimeoutMs: number;
  llmMaxTokensPerRun: number;
  pricing: ArchiveSyncLlmPricingDto;
  updatedAt: string | null;
}

export interface ArchiveSyncSettingsPatchInput {
  enabled?: boolean;
  disableClips?: boolean;
  autoPublishEnabled?: boolean;
  autoPublishDelayHours?: number;
  autoPublishAllowNewWorks?: boolean;
  intervalMs?: number;
  archiveLookbackDays?: number;
  clipLookbackDays?: number;
  liveSettleDelayMs?: number;
  availabilityBatchSize?: number;
  gatewayUrl?: string;
  gatewayToken?: string;
  clearGatewayToken?: boolean;
  llmBaseUrl?: string;
  llmApiKey?: string;
  clearLlmApiKey?: boolean;
  llmModel?: string;
  llmTimeoutMs?: number;
  llmMaxTokensPerRun?: number;
  llmCurrency?: string;
  llmInputPricePer1M?: number;
  llmOutputPricePer1M?: number;
}

export interface ArchiveSyncRuntimeStatusDto {
  enabled: boolean;
  schedulerRunning: boolean;
  inFlight: boolean;
  gatewayConfigured: boolean;
  llmConfigured: boolean;
  lastRunAt: string | null;
  lastStatus: Exclude<IngestJobStatus, "running"> | null;
}

export interface ArchiveSyncLlmUsageBucketDto {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCost: number;
}

export interface ArchiveSyncLlmMetricsDto {
  currency: string;
  inputPricePer1M: number;
  outputPricePer1M: number;
  today: ArchiveSyncLlmUsageBucketDto;
  last7d: ArchiveSyncLlmUsageBucketDto;
  last30d: ArchiveSyncLlmUsageBucketDto;
  total: ArchiveSyncLlmUsageBucketDto;
}

export interface ArchiveSyncOverviewResponse {
  ok: true;
  status: ArchiveSyncRuntimeStatusDto;
  settings: ArchiveSyncSettingsDto;
  metrics: ArchiveSyncLlmMetricsDto;
  recentJobs: IngestJobDto[];
}

export interface ArchiveSyncGatewayTestResponse {
  ok: true;
  reachable: boolean;
  latencyMs?: number;
  error?: string;
  gatewayStatus?: {
    cookieState: "valid" | "expired" | "none" | "error";
    globalCircuitOpen: boolean;
    replyCircuitOpen: boolean;
    cooldownRemainingSec: number;
    account?: { mid: number; uname: string };
  };
}

export interface ArchiveSyncLlmTestResponse {
  ok: true;
  reachable: boolean;
  latencyMs?: number;
  model?: string;
  reply?: string;
  usage?: { promptTokens: number; completionTokens: number } | null;
  error?: string;
}

export interface ArchiveSyncRunInput {
  dryRun?: boolean;
  lookbackDays?: number;
  clipLookbackDays?: number;
  skipClips?: boolean;
  skipAvailability?: boolean;
}

export interface ArchiveSyncRunReportDto {
  idempotencyKey: string;
  dryRun: boolean;
  status: Exclude<IngestJobStatus, "running">;
  cookieState: "valid" | "expired" | "none" | "error";
  streamsPrepared: Array<{
    externalLiveId: string;
    streamDate: string;
    title: string;
    quickTags: string[];
    works: Array<{ workId: string; episodeEnd?: number | null; progressNote?: string | null }>;
    videos: Array<{ bvid: string; title: string; uploaderName: string }>;
    aiDraft?: { summary?: string; autoCreatedWorkIds?: string[]; unresolvedNewWorks?: unknown[] } | null;
  }>;
  clipsPrepared: Array<{ bvid: string; title: string; uploaderName: string; workId?: string | null; streamId?: string | null }>;
  unmatchedArchives: Array<{ bvid: string; title: string; uploaderName: string; reason: string; candidateLiveIds: string[] }>;
  availability: { totalTargets: number; checked: number; active: number; broken: number; riskControlTriggered: boolean; reported: boolean } | null;
  llmUsage: { requests: number; promptTokens: number; completionTokens: number };
  riskControlTriggered: boolean;
  warnings: string[];
  errorMessage: string | null;
}

export async function getArchiveSyncOverview(
  signal?: AbortSignal,
): Promise<ArchiveSyncOverviewResponse> {
  return requestJson<ArchiveSyncOverviewResponse>(
    "/api/admin/archive-sync/overview",
    { method: "GET", signal },
  );
}

export async function saveArchiveSyncSettings(
  patch: ArchiveSyncSettingsPatchInput,
): Promise<{ ok: true; settings: ArchiveSyncSettingsDto; metrics: ArchiveSyncLlmMetricsDto }> {
  return requestJson<{ ok: true; settings: ArchiveSyncSettingsDto; metrics: ArchiveSyncLlmMetricsDto }>(
    "/api/admin/archive-sync/settings",
    {
      method: "PUT",
      body: JSON.stringify(patch),
    },
  );
}

export async function testArchiveSyncGateway(
  input?: { gatewayUrl?: string; gatewayToken?: string },
): Promise<ArchiveSyncGatewayTestResponse> {
  return requestJson<ArchiveSyncGatewayTestResponse>(
    "/api/admin/archive-sync/test-gateway",
    {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    },
  );
}

export interface ArchiveSyncLlmModelsResponse {
  ok: true;
  reachable: boolean;
  latencyMs?: number;
  models: string[];
  error?: string;
}

export async function testArchiveSyncLlm(
  input?: { llmBaseUrl?: string; llmApiKey?: string; llmModel?: string },
): Promise<ArchiveSyncLlmTestResponse> {
  return requestJson<ArchiveSyncLlmTestResponse>(
    "/api/admin/archive-sync/test-llm",
    {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    },
  );
}

export async function fetchArchiveSyncLlmModels(
  input?: { llmBaseUrl?: string; llmApiKey?: string },
): Promise<ArchiveSyncLlmModelsResponse> {
  return requestJson<ArchiveSyncLlmModelsResponse>(
    "/api/admin/archive-sync/llm-models",
    {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    },
  );
}

export async function runArchiveSync(
  input: ArchiveSyncRunInput,
): Promise<{ ok: true; report: ArchiveSyncRunReportDto }> {
  return requestJson<{ ok: true; report: ArchiveSyncRunReportDto }>(
    "/api/admin/archive-sync/run",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

/* -------------------------------------------------------------------------- */
/*  国内节点运维（bili-live-tracker）                                           */
/* -------------------------------------------------------------------------- */

export interface TrackerOpsConfigDto {
  trackerUrl: string;
  effectiveBaseUrl: string;
  baseUrlSource: "custom" | "env" | "gateway" | "none";
  adminApiToken: ArchiveSyncSecretFieldDto;
  publicApiKey: ArchiveSyncSecretFieldDto;
  updatedAt: string | null;
}

export interface TrackerOpsConfigPatchInput {
  trackerUrl?: string;
  adminApiToken?: string;
  clearAdminApiToken?: boolean;
  publicApiKey?: string;
  clearPublicApiKey?: boolean;
}

export interface TrackerHealthDto {
  ok: boolean;
  service?: string;
  timestamp?: string;
  sqlite?: { connected: boolean; error?: string };
  poller?: {
    lastPollAt: string | null;
    lastSuccessAt: string | null;
    consecutiveFailures: number;
    currentIntervalMs: number;
    enabledChannels: number;
    activeStreams: number;
  };
  webhooks?: {
    pendingDeliveries: number;
    deadLetterDeliveries: number;
  };
  biliGateway?: {
    enabled: boolean;
    cookieState: string;
    globalCircuitOpen: boolean;
    replyCircuitOpen: boolean;
    cooldownRemainingSec: number;
  };
}

export interface TrackerHealthProbeResponse {
  ok: true;
  reachable: boolean;
  latencyMs?: number;
  health?: TrackerHealthDto;
  error?: string;
}

export interface TrackerRuntimeSettingsSnapshotDto {
  values: Record<string, unknown>;
  defaults: Record<string, unknown>;
  overrides: Record<string, unknown>;
  sources: Record<string, "db" | "env">;
  secretStatus?: {
    hasPublicApiKey: boolean;
    hasBiliGatewayToken: boolean;
  };
}

export type TrackerAlertCategory = "cookie_expired" | "risk_control";
export type TrackerAlertChannelType = "onebot" | "smtp" | "webhook";

export interface TrackerAlertChannelDto {
  id: string;
  name: string;
  type: TrackerAlertChannelType;
  config: Record<string, unknown> | null;
  categories: TrackerAlertCategory[];
  enabled: boolean;
  invalid?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface TrackerAlertChannelsResponse {
  ok: true;
  items: TrackerAlertChannelDto[];
  envSmtpFallback?: {
    configured: boolean;
    active: boolean;
    host?: string | null;
    to?: string | null;
  };
}

export interface TrackerSyncLivesInput {
  uid?: string;
  date?: string;
  q?: string;
  limit?: number;
  includeShort?: boolean;
  includeActive?: boolean;
}

export interface TrackerSyncLivesResponse {
  ok: true;
  uid: string;
  fetched: number;
  imported: number;
  updated: number;
  skipped: number;
}

export type TrackerBiliCookieState = "valid" | "expired" | "none" | "error";

export interface TrackerBiliAuthStatusDto {
  state: TrackerBiliCookieState;
  uname?: string;
  mid?: number;
  updatedAt?: string;
  message?: string;
}

export interface TrackerBiliAuthResponse {
  ok: true;
  auth: TrackerBiliAuthStatusDto;
}

export interface TrackerBiliQrSessionDto {
  sessionId: string;
  url: string;
  qrDataUrl: string;
  qrSvg: string;
  expiresAt: string;
  expiresInSec: number;
}

export interface TrackerBiliQrGenerateResponse {
  ok: true;
  session: TrackerBiliQrSessionDto;
}

export type TrackerBiliQrPollResultDto =
  | { status: "waiting" | "scanned"; message: string; expiresAt: string; expiresInSec: number }
  | { status: "expired"; message: string }
  | { status: "confirmed"; uname?: string; mid?: number; updatedAt: string };

export interface TrackerBiliQrPollResponse {
  ok: true;
  result: TrackerBiliQrPollResultDto;
}

export function getTrackerBiliAuth(signal?: AbortSignal): Promise<TrackerBiliAuthResponse> {
  return requestJson("/api/admin/tracker/bili/auth", { method: "GET", signal });
}

export function generateTrackerBiliQr(): Promise<TrackerBiliQrGenerateResponse> {
  return requestJson("/api/admin/tracker/bili/qr/generate", { method: "POST" });
}

export function pollTrackerBiliQr(sessionId: string, signal?: AbortSignal): Promise<TrackerBiliQrPollResponse> {
  return requestJson(
    `/api/admin/tracker/bili/qr/${encodeURIComponent(sessionId)}/poll`,
    { method: "POST", signal },
  );
}

export function cancelTrackerBiliQr(sessionId: string): Promise<{ ok: true; deleted: boolean }> {
  return requestJson(
    `/api/admin/tracker/bili/qr/${encodeURIComponent(sessionId)}`,
    { method: "DELETE" },
  );
}

export async function getTrackerOpsConfig(
  signal?: AbortSignal,
): Promise<{ ok: true; config: TrackerOpsConfigDto }> {
  return requestJson<{ ok: true; config: TrackerOpsConfigDto }>(
    "/api/admin/tracker/config",
    { method: "GET", signal },
  );
}

export async function saveTrackerOpsConfig(
  patch: TrackerOpsConfigPatchInput,
): Promise<{ ok: true; config: TrackerOpsConfigDto }> {
  return requestJson<{ ok: true; config: TrackerOpsConfigDto }>(
    "/api/admin/tracker/config",
    { method: "PATCH", body: JSON.stringify(patch) },
  );
}

export async function probeTrackerHealth(
  signal?: AbortSignal,
): Promise<TrackerHealthProbeResponse> {
  return requestJson<TrackerHealthProbeResponse>(
    "/api/admin/tracker/health",
    { method: "GET", signal },
  );
}

export async function syncLivesFromTrackerApi(
  input: TrackerSyncLivesInput,
): Promise<TrackerSyncLivesResponse> {
  return requestJson<TrackerSyncLivesResponse>(
    "/api/admin/tracker/sync-lives",
    { method: "POST", body: JSON.stringify(input) },
  );
}

export async function getTrackerRuntimeSettings(
  signal?: AbortSignal,
): Promise<{ ok: true; snapshot: TrackerRuntimeSettingsSnapshotDto }> {
  return requestJson<{ ok: true; snapshot: TrackerRuntimeSettingsSnapshotDto }>(
    "/api/admin/tracker/settings",
    { method: "GET", signal },
  );
}

export async function patchTrackerRuntimeSettings(
  patch: Record<string, unknown>,
): Promise<{ ok: true; snapshot: TrackerRuntimeSettingsSnapshotDto }> {
  return requestJson<{ ok: true; snapshot: TrackerRuntimeSettingsSnapshotDto }>(
    "/api/admin/tracker/settings",
    { method: "PATCH", body: JSON.stringify(patch) },
  );
}

export async function resetTrackerRuntimeSettings(
  key?: string,
): Promise<{ ok: true; snapshot: TrackerRuntimeSettingsSnapshotDto }> {
  const path = key
    ? `/api/admin/tracker/settings/${encodeURIComponent(key)}`
    : "/api/admin/tracker/settings";
  return requestJson<{ ok: true; snapshot: TrackerRuntimeSettingsSnapshotDto }>(
    path,
    { method: "DELETE" },
  );
}

export async function listTrackerAlertChannels(
  signal?: AbortSignal,
): Promise<TrackerAlertChannelsResponse> {
  return requestJson<TrackerAlertChannelsResponse>(
    "/api/admin/tracker/alerts/channels",
    { method: "GET", signal },
  );
}

export async function saveTrackerAlertChannel(
  payload: Record<string, unknown>,
): Promise<{ ok: true; item: TrackerAlertChannelDto }> {
  return requestJson<{ ok: true; item: TrackerAlertChannelDto }>(
    "/api/admin/tracker/alerts/channels",
    { method: "POST", body: JSON.stringify(payload) },
  );
}

export async function patchTrackerAlertChannel(
  id: string,
  payload: Record<string, unknown>,
): Promise<{ ok: true; item: TrackerAlertChannelDto }> {
  return requestJson<{ ok: true; item: TrackerAlertChannelDto }>(
    `/api/admin/tracker/alerts/channels/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(payload) },
  );
}

export async function deleteTrackerAlertChannel(
  id: string,
): Promise<{ ok: true; deleted: boolean }> {
  return requestJson<{ ok: true; deleted: boolean }>(
    `/api/admin/tracker/alerts/channels/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export async function testTrackerAlertChannel(
  id: string,
  payload?: { subject?: string; text?: string },
): Promise<{ ok: true; sent: boolean }> {
  return requestJson<{ ok: true; sent: boolean }>(
    `/api/admin/tracker/alerts/channels/${encodeURIComponent(id)}/test`,
    { method: "POST", body: JSON.stringify(payload ?? {}) },
  );
}

/* -------------------------------------------------------------------------- */
/*  系统配置外放：作品库凭据 / 运行与安全 / 图片缓存 / 站点基础身份                */
/* -------------------------------------------------------------------------- */

export async function getWorkLookupSecrets(
  signal?: AbortSignal,
): Promise<WorkLookupSecretsView> {
  const { ok: _ok, ...view } = await requestJson<
    { ok: true } & WorkLookupSecretsView
  >("/api/admin/settings/work-lookup/secrets", { method: "GET", signal });
  return view;
}

export async function updateWorkLookupSecrets(
  patch: WorkLookupSecretsPatch,
): Promise<WorkLookupSecretsView> {
  const { ok: _ok, ...view } = await requestJson<
    { ok: true } & WorkLookupSecretsView
  >("/api/admin/settings/work-lookup/secrets", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
  return view;
}

export async function getRuntimeOpsConfig(
  signal?: AbortSignal,
): Promise<RuntimeOpsConfigView> {
  const { ok: _ok, ...view } = await requestJson<
    { ok: true } & RuntimeOpsConfigView
  >("/api/admin/settings/runtime-ops", { method: "GET", signal });
  return view;
}

export async function updateRuntimeOpsConfig(
  patch: RuntimeOpsConfigPatch,
): Promise<RuntimeOpsConfigView> {
  const { ok: _ok, ...view } = await requestJson<
    { ok: true } & RuntimeOpsConfigView
  >("/api/admin/settings/runtime-ops", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
  return view;
}

export async function getImageCacheStats(
  signal?: AbortSignal,
): Promise<ImageCacheStatsDto> {
  const { ok: _ok, ...stats } = await requestJson<
    { ok: true } & ImageCacheStatsDto
  >("/api/admin/settings/image-cache/stats", { method: "GET", signal });
  return stats;
}

export async function pruneImageCache(
  mode: "limit" | "all",
): Promise<ImageCachePruneResultDto> {
  const { ok: _ok, ...result } = await requestJson<
    { ok: true } & ImageCachePruneResultDto
  >("/api/admin/settings/image-cache/prune", {
    method: "POST",
    body: JSON.stringify({ mode }),
  });
  return result;
}

export async function getSiteProfileConfig(
  signal?: AbortSignal,
): Promise<SiteProfileResponse> {
  const { ok: _ok, ...data } = await requestJson<
    { ok: true } & SiteProfileResponse
  >("/api/admin/settings/site-profile", { method: "GET", signal });
  return data;
}

export async function updateSiteProfileConfig(
  config: SiteProfileConfig,
): Promise<SiteProfileResponse> {
  const { ok: _ok, ...data } = await requestJson<
    { ok: true } & SiteProfileResponse
  >("/api/admin/settings/site-profile", {
    method: "PUT",
    body: JSON.stringify(config),
  });
  return data;
}

export async function resetSiteProfileConfig(): Promise<SiteProfileResponse> {
  const { ok: _ok, ...data } = await requestJson<
    { ok: true } & SiteProfileResponse
  >("/api/admin/settings/site-profile", { method: "DELETE" });
  return data;
}
