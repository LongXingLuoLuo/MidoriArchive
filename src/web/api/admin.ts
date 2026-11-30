import type {
  AdminUser,
  BilibiliVideoLookupResult,
  ContributorDto,
  ParsedTimelineSegment,
  SegmentDto,
  SegmentType,
  SourceAvailability,
  SourceType,
  StreamCategory,
  StreamDetailDto,
  StreamStatus,
  StreamSummaryDto,
  StreamWorkDto,
  TagDto,
  TimelineParseResult,
  TimelineParseWarning,
  UploaderDto,
  UploaderStatus,
  VideoSourceDto,
  VideoSourcePage,
  WorkArtworkLookupResult,
  WorkCategory,
  WorkDto,
  WorkLookupCandidate,
  WorkProgressStatus,
} from "@/shared/types";

export class AdminApiError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.details = details;
  }
}

export interface AdminStreamListItem extends StreamSummaryDto {
  sourceCount: number;
  segmentCount: number;
  coverUrl: string | null;
  tags: TagDto[];
  works: StreamWorkDto[];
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
  title: string;
  category: WorkCategory;
  aliases?: string[];
  progressStatus?: WorkProgressStatus;
  totalEpisodes?: number | null;
  externalRef?: string | null;
  coverUrl?: string | null;
  posterUrl?: string | null;
  slug?: string;
}

export type UpdateWorkInput = Partial<CreateWorkInput>;

export interface CreateTagInput {
  name: string;
}

export type UpdateTagInput = Partial<CreateTagInput>;

export interface StreamWorkLinkInput {
  workId: string;
  episodeEnd?: number | null;
  progressNote?: string | null;
}

export interface UpsertStreamWorkInput {
  episodeEnd?: number | null;
  progressNote?: string | null;
}

export interface UpsertStreamWorkResult {
  item: StreamWorkDto;
  suggestComplete: boolean;
}

export interface CreateStreamInput {
  streamDate: string;
  startTime?: string | null;
  title: string;
  status?: StreamStatus;
  categories?: StreamCategory[];
  tagIds?: string[];
  works?: StreamWorkLinkInput[];
}

export type UpdateStreamInput = Partial<CreateStreamInput>;

export interface CreateUploaderInput {
  uid: string;
  name?: string;
  defaultSourceType?: SourceType;
  isTracked?: boolean;
  status?: UploaderStatus;
}

export type UpdateUploaderInput = Partial<CreateUploaderInput>;

export interface CreateContributorInput {
  uid?: string | null;
  name?: string;
  role?: string;
  contributionNote?: string | null;
  linkUrl?: string | null;
}

export type UpdateContributorInput = Partial<CreateContributorInput>;

export interface CreateVideoSourceInput {
  bvid: string;
  title: string;
  uploaderName: string;
  uploaderUid?: string | null;
  uploaderId?: string | null;
  coverUrl?: string | null;
  sourceType: SourceType;
  availability?: SourceAvailability;
  pages?: VideoSourcePage[];
}

export type UpdateVideoSourceInput = Partial<CreateVideoSourceInput>;

export interface CreateSegmentInput {
  sourceId: string;
  workId?: string | null;
  segmentType?: SegmentType | null;
  title: string;
  pageNum?: number;
  startSec: number;
  endSec?: number | null;
}

export type UpdateSegmentInput = Partial<CreateSegmentInput>;

export interface ParseTimelineInput {
  rawText: string;
  defaultPageNum?: number;
  defaultSegmentType?: SegmentType | null;
}

export interface ImportSegmentsInput {
  rawText: string;
  sourceId: string;
  defaultPageNum?: number;
  defaultSegmentType?: SegmentType | null;
  mode: "append" | "replace";
}

export interface ImportSegmentsResult {
  importedCount: number;
  items: SegmentDto[];
  warnings: TimelineParseWarning[];
}

interface ApiErrorPayload {
  ok?: false;
  error?: string;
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
  if (init?.body !== undefined && !headers.has("Content-Type")) {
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
        ? "未通过 Cloudflare Access 身份验证"
        : response.status === 403
          ? "当前账号无权执行该操作"
          : response.status === 404
            ? "未找到请求的记录"
            : `请求失败（HTTP ${response.status}）`;
    throw new AdminApiError(
      response.status,
      errPayload?.error || fallbackMessage,
      errPayload?.details,
    );
  }

  if (!payload) {
    throw new AdminApiError(response.status, "服务端返回了无法解析的响应内容");
  }

  return payload as T;
}

// ============================================================================
// Identity
// ============================================================================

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

// ============================================================================
// Uploaders & Bilibili Lookup
// ============================================================================

export async function listUploaders(params?: {
  status?: UploaderStatus | "";
  q?: string;
}): Promise<UploaderDto[]> {
  const query = buildQuery({
    status: params?.status,
    q: params?.q,
  });
  const data = await requestJson<{ ok: true; items: UploaderDto[] }>(
    `/api/admin/uploaders${query}`,
    { method: "GET" },
  );
  return data.items;
}

export async function createUploader(
  input: CreateUploaderInput,
): Promise<UploaderDto> {
  const data = await requestJson<{ ok: true; item: UploaderDto }>(
    "/api/admin/uploaders",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function updateUploader(
  id: string,
  input: UpdateUploaderInput,
): Promise<UploaderDto> {
  const data = await requestJson<{ ok: true; item: UploaderDto }>(
    `/api/admin/uploaders/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function deleteUploader(id: string): Promise<string> {
  const data = await requestJson<{ ok: true; id: string }>(
    `/api/admin/uploaders/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return data.id;
}

export async function syncUploader(id: string): Promise<UploaderDto> {
  const data = await requestJson<{ ok: true; item: UploaderDto }>(
    `/api/admin/uploaders/${encodeURIComponent(id)}/sync`,
    { method: "POST" },
  );
  return data.item;
}

// ============================================================================
// Contributors (感谢名单)
// ============================================================================

export async function listContributors(q?: string): Promise<ContributorDto[]> {
  const query = buildQuery({ q });
  const data = await requestJson<{ ok: true; items: ContributorDto[] }>(
    `/api/admin/contributors${query}`,
    { method: "GET" },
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

export async function lookupBilibiliVideo(
  bvid: string,
): Promise<BilibiliVideoLookupResult> {
  const query = buildQuery({ bvid });
  const data = await requestJson<{ ok: true; item: BilibiliVideoLookupResult }>(
    `/api/admin/bilibili/video${query}`,
    { method: "GET" },
  );
  return data.item;
}

// ============================================================================
// Works & External Lookup
// ============================================================================

export async function lookupExternalWorks(params: {
  q: string;
  category?: WorkCategory | "all" | "";
}): Promise<WorkLookupResponse> {
  const query = buildQuery({
    q: params.q,
    category: params.category || "all",
  });
  const data = await requestJson<{
    ok: true;
    items: WorkLookupCandidate[];
    tmdbConfigured: boolean;
    warnings: string[];
  }>(`/api/admin/works/lookup${query}`, { method: "GET" });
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

export async function lookupWorkArtwork(
  workId: string,
  q?: string,
): Promise<WorkArtworkLookupResult> {
  const query = buildQuery({ q });
  const data = await requestJson<{ ok: true; item: WorkArtworkLookupResult }>(
    `/api/admin/works/${encodeURIComponent(workId)}/artwork${query}`,
    { method: "GET" },
  );
  return data.item;
}

export async function listWorks(params?: {
  category?: WorkCategory | "";
  progressStatus?: WorkProgressStatus | "";
  q?: string;
}): Promise<WorkDto[]> {
  const query = buildQuery({
    category: params?.category,
    progressStatus: params?.progressStatus,
    q: params?.q,
  });
  const data = await requestJson<{ ok: true; items: WorkDto[] }>(
    `/api/admin/works${query}`,
    { method: "GET" },
  );
  return data.items;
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

// ============================================================================
// Tags (Flat)
// ============================================================================

export async function listTags(params?: { q?: string }): Promise<TagDto[]> {
  const query = buildQuery({
    q: params?.q,
  });
  const data = await requestJson<{ ok: true; items: TagDto[] }>(
    `/api/admin/tags${query}`,
    { method: "GET" },
  );
  return data.items;
}

export async function createTag(input: CreateTagInput): Promise<TagDto> {
  const data = await requestJson<{ ok: true; item: TagDto }>(
    "/api/admin/tags",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function updateTag(
  id: string,
  input: UpdateTagInput,
): Promise<TagDto> {
  const data = await requestJson<{ ok: true; item: TagDto }>(
    `/api/admin/tags/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function deleteTag(id: string): Promise<string> {
  const data = await requestJson<{ ok: true; id: string }>(
    `/api/admin/tags/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return data.id;
}

// ============================================================================
// Streams & Stream Works
// ============================================================================

export async function listStreams(params?: {
  status?: StreamStatus | "";
  category?: StreamCategory | "";
  q?: string;
}): Promise<AdminStreamListItem[]> {
  const query = buildQuery({
    status: params?.status,
    category: params?.category,
    q: params?.q,
  });
  const data = await requestJson<{ ok: true; items: AdminStreamListItem[] }>(
    `/api/admin/streams${query}`,
    { method: "GET" },
  );
  return data.items;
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
): Promise<UpsertStreamWorkResult> {
  const data = await requestJson<{
    ok: true;
    item: StreamWorkDto;
    suggestComplete: boolean;
  }>(
    `/api/admin/streams/${encodeURIComponent(streamId)}/works/${encodeURIComponent(workId)}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    },
  );
  return {
    item: data.item,
    suggestComplete: data.suggestComplete,
  };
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

// ============================================================================
// Video Sources
// ============================================================================

export async function createSource(
  streamId: string,
  input: CreateVideoSourceInput,
): Promise<VideoSourceDto> {
  const data = await requestJson<{ ok: true; item: VideoSourceDto }>(
    `/api/admin/streams/${encodeURIComponent(streamId)}/sources`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function updateSource(
  id: string,
  input: UpdateVideoSourceInput,
): Promise<VideoSourceDto> {
  const data = await requestJson<{ ok: true; item: VideoSourceDto }>(
    `/api/admin/sources/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function deleteSource(id: string): Promise<string> {
  const data = await requestJson<{ ok: true; id: string }>(
    `/api/admin/sources/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return data.id;
}

export async function syncSource(id: string): Promise<VideoSourceDto> {
  const data = await requestJson<{ ok: true; item: VideoSourceDto }>(
    `/api/admin/sources/${encodeURIComponent(id)}/sync`,
    { method: "POST" },
  );
  return data.item;
}

// ============================================================================
// Segments & Timeline Parser
// ============================================================================

export async function createSegment(
  streamId: string,
  input: CreateSegmentInput,
): Promise<SegmentDto> {
  const data = await requestJson<{ ok: true; item: SegmentDto }>(
    `/api/admin/streams/${encodeURIComponent(streamId)}/segments`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function updateSegment(
  id: string,
  input: UpdateSegmentInput,
): Promise<SegmentDto> {
  const data = await requestJson<{ ok: true; item: SegmentDto }>(
    `/api/admin/segments/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return data.item;
}

export async function deleteSegment(id: string): Promise<string> {
  const data = await requestJson<{ ok: true; id: string }>(
    `/api/admin/segments/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return data.id;
}

export async function parseTimelineServer(
  input: ParseTimelineInput,
): Promise<TimelineParseResult> {
  const data = await requestJson<{
    ok: true;
    segments: ParsedTimelineSegment[];
    warnings: TimelineParseWarning[];
  }>("/api/admin/segments/parse", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return { segments: data.segments, warnings: data.warnings };
}

export async function importStreamSegments(
  streamId: string,
  input: ImportSegmentsInput,
): Promise<ImportSegmentsResult> {
  const data = await requestJson<{
    ok: true;
    importedCount: number;
    items: SegmentDto[];
    warnings: TimelineParseWarning[];
  }>(`/api/admin/streams/${encodeURIComponent(streamId)}/segments/import`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return {
    importedCount: data.importedCount,
    items: data.items,
    warnings: data.warnings,
  };
}
