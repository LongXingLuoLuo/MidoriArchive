import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { buildBilibiliSpaceUrl } from "../../shared/bilibili";
import { parseTimelineText } from "../../shared/timelineParser";
import type {
  AdminSuggestionDto, AdminSuggestionListResponse, AdminSuggestionReviewInput, AdminSuggestionReviewResponse,
  AdminSuggestionStatusCounts, AdminUser, ChapterNotes, ContributorDto, SuggestionChallengeDto, SuggestionPayload,
  SuggestionReceiptDto, SuggestionReceiptQueryItem, SuggestionStatus, SuggestionSubmitResponse, SuggestionType, WorkCategory,
} from "../../shared/types";
import type { DbClient, DbTransaction } from "../db";
import { clips, contributors, streams, streamVideos, streamWorks, suggestions, works } from "../db/schema";
import type { AppBindings } from "../env";
import { isBlocked, toContributorDto, toStreamVideoDto } from "./admin";
import { recordAdminAudit } from "./adminAudit";
import { fetchBilibiliVideoMetadata } from "./bilibili";
import { suggestionSubmitSchema } from "./suggestionInput";
import {
  getSuggestionReceiptSecret, hashClientIp, issueReceiptToken, issueSuggestionChallenge, SUGGESTION_SHORT_WINDOW_MS, verifyMathChallenge,
  verifyReceiptToken, verifyTurnstileToken,
} from "./suggestionVerification";

export {
  hashClientIp, issueReceiptToken, issueSuggestionChallenge,
  setSuggestionTurnstileVerifierForTest, verifyReceiptToken, verifyTurnstileToken,
} from "./suggestionVerification";

export class SuggestionError extends Error {
  constructor(public status: 400 | 403 | 404 | 409 | 429, message: string, options?: {
    challenge?: SuggestionChallengeDto; code?: string; details?: Record<string, unknown>;
  }) {
    super(message);
    this.challenge = options?.challenge;
    this.code = options?.code;
    this.details = options?.details;
  }
  readonly challenge?: SuggestionChallengeDto;
  readonly code?: string;
  readonly details?: Record<string, unknown>;
}

type Connection = DbClient | DbTransaction;
type TargetIds = { targetWorkId?: string | null; targetStreamId?: string | null };
type SuggestionRow = typeof suggestions.$inferSelect;
type StoredSuggestionPayload = SuggestionPayload & { targetSourceStreamId?: string | null };
type StoredSuggestion = Omit<AdminSuggestionDto, "payload"> & { payload: StoredSuggestionPayload };
type Metadata = Awaited<ReturnType<typeof fetchBilibiliVideoMetadata>>;
const DAY_MS = 24 * 60 * 60_000;
const isPending = eq(suggestions.status, "pending");
const typeLabels: Record<SuggestionType, string> = {
  report_broken: "失效上报", add_source: "补充来源", progress_update: "补充进度",
  correction: "纠错反馈", site_feedback: "站点反馈",
};

interface SubmissionEvent { time: number; merged: boolean }
interface RateState { byIp: Map<string, SubmissionEvent[]>; lastSweep: number }
let rateStates = new WeakMap<DbClient, RateState>();

export function resetSuggestionRateLimitForTest(): void {
  rateStates = new WeakMap();
}

function getRateState(db: DbClient, now: number): RateState {
  let state = rateStates.get(db);
  if (!state) {
    state = { byIp: new Map(), lastSweep: now };
    rateStates.set(db, state);
  }
  if (now - state.lastSweep >= SUGGESTION_SHORT_WINDOW_MS) {
    for (const [key, events] of state.byIp) {
      const active = events.filter(event => event.time >= now - (event.merged ? DAY_MS : SUGGESTION_SHORT_WINDOW_MS));
      if (active.length) state.byIp.set(key, active);
      else state.byIp.delete(key);
    }
    state.lastSweep = now;
  }
  return state;
}

function needsChallenge(db: Connection, events: SubmissionEvent[], ipHash: string, now: number): boolean {
  const shortCutoff = now - SUGGESTION_SHORT_WINDOW_MS;
  const dayCutoff = now - DAY_MS;
  const recent = db.select({ createdAt: suggestions.createdAt, status: suggestions.status }).from(suggestions)
    .where(and(eq(suggestions.ipHash, ipHash), gte(suggestions.createdAt, new Date(dayCutoff).toISOString())))
    .limit(8).all();
  const shortDb = recent.filter(row => Date.parse(row.createdAt) >= shortCutoff).length;
  const shortEvents = events.filter(event => event.time >= shortCutoff);
  const shortCount = Math.max(shortEvents.length, shortDb + shortEvents.filter(event => event.merged).length);
  const dayCount = recent.length + events.filter(event => event.merged && event.time >= dayCutoff).length;
  if (shortCount >= 3 || dayCount >= 8) throw new SuggestionError(429, "提交过于频繁，请稍后再试");
  return shortCount >= 1 || recent.filter(row => row.status === "rejected").length >= 2;
}

function readTargets(db: Connection, ids: TargetIds) {
  const work = ids.targetWorkId ? db.select().from(works).where(eq(works.id, ids.targetWorkId)).get() : undefined;
  const stream = ids.targetStreamId ? db.select().from(streams).where(eq(streams.id, ids.targetStreamId)).get() : undefined;
  if (ids.targetStreamId && stream?.status !== "published") throw new SuggestionError(400, "关联的场次不存在或未发布");
  if (ids.targetWorkId && !work) throw new SuggestionError(400, "关联的作品或场次不存在");
  return { work, stream };
}

function publishedStreamIds(db: Connection) {
  return db.select({ id: streams.id }).from(streams).where(eq(streams.status, "published"));
}

function publicClipCondition(db: Connection) {
  return or(isNull(clips.streamId), inArray(clips.streamId, publishedStreamIds(db)));
}

function findStreamVideo(db: Connection, bvid: string, ids: TargetIds) {
  const workStreams = ids.targetWorkId
    ? db.select({ streamId: streamWorks.streamId }).from(streamWorks).where(eq(streamWorks.workId, ids.targetWorkId))
    : undefined;
  return db.select().from(streamVideos).where(and(
    eq(streamVideos.bvid, bvid),
    inArray(streamVideos.streamId, publishedStreamIds(db)),
    ids.targetStreamId ? eq(streamVideos.streamId, ids.targetStreamId) : undefined,
    workStreams ? inArray(streamVideos.streamId, workStreams) : undefined,
  )).orderBy(desc(sql`${streamVideos.availability} = 'active'`), desc(streamVideos.createdAt), streamVideos.id).get();
}

function findReportedSource(db: Connection, ids: TargetIds, payload: SuggestionPayload) {
  if (!ids.targetStreamId && !ids.targetWorkId) throw new SuggestionError(400, "请选择作品或场次");
  const source = payload.targetKind === "clip"
    ? db.select().from(clips).where(and(
      eq(clips.bvid, payload.bvid!),
      publicClipCondition(db),
      ids.targetWorkId ? eq(clips.workId, ids.targetWorkId) : undefined,
      ids.targetStreamId ? eq(clips.streamId, ids.targetStreamId) : undefined,
    )).get()
    : findStreamVideo(db, payload.bvid!, ids);
  if (!source) throw new SuggestionError(400, "视频不属于所选作品或场次");
  if (source.availability !== "active") throw new SuggestionError(409, "该视频已被标记为失效");
  return source;
}

function validateNewSource(db: Connection, ids: TargetIds, payload: SuggestionPayload, forReview = false) {
  const { bvid, targetKind } = payload;
  if (!ids.targetStreamId && !(targetKind === "clip" && ids.targetWorkId)) {
    throw new SuggestionError(400, "请选择场次，或为作品补充切片");
  }
  if (isBlocked(db, { bvid })) throw new SuggestionError(409, "该视频已被列入黑名单");
  const existing = targetKind === "clip"
    ? db.select({ id: clips.id }).from(clips).where(and(
      eq(clips.bvid, bvid!), forReview ? undefined : publicClipCondition(db),
    )).get()
    : findStreamVideo(db, bvid!, { targetStreamId: ids.targetStreamId });
  if (existing) throw new SuggestionError(409, "该视频已收录");
}

function validateProgress(db: Connection, ids: TargetIds, payload: SuggestionPayload) {
  const { work, stream } = readTargets(db, ids);
  if (!work) throw new SuggestionError(400, "请选择要更新进度的作品");
  const { episodeEnd, currentEpisode, progressSummary, progressNote } = payload;
  if (work.category === "game" ? episodeEnd !== undefined || currentEpisode !== undefined : progressSummary !== undefined) {
    throw new SuggestionError(400, "进度字段与作品分类不匹配");
  }
  if (episodeEnd === undefined && currentEpisode === undefined && !progressSummary && !progressNote) {
    throw new SuggestionError(400, "请填写要更新的进度");
  }
  if ((episodeEnd !== undefined || progressNote) && !stream) throw new SuggestionError(400, "场次进度需关联场次");
  const link = stream ? db.select().from(streamWorks)
    .where(and(eq(streamWorks.workId, work.id), eq(streamWorks.streamId, stream.id))).get() : undefined;
  if (stream && !link) throw new SuggestionError(400, "作品未关联到所选场次");
  return { work, link };
}

function readChapterNotes(db: Connection, ids: TargetIds, payload: SuggestionPayload) {
  if (!ids.targetStreamId) throw new SuggestionError(400, "课代表目录需关联场次");
  const video = findStreamVideo(db, payload.bvid!, ids);
  if (!video) throw new SuggestionError(400, "视频不属于所选场次");
  const { items } = parseTimelineText(payload.timelineText!);
  if (!items.length) throw new SuggestionError(400, "课代表目录至少需要一条有效时间戳");
  return { video, items };
}

function validateSubmission(db: Connection, type: SuggestionType, ids: TargetIds, payload: StoredSuggestionPayload): string | null {
  readTargets(db, ids);
  switch (type) {
    case "report_broken": {
      const source = findReportedSource(db, ids, payload);
      payload.targetSourceId = source.id;
      payload.targetSourceStreamId = source.streamId;
      return `report_broken:${payload.targetKind}:${source.id}`;
    }
    case "add_source":
      validateNewSource(db, ids, payload);
      return `add_source:${payload.targetKind ?? "stream_video"}:${ids.targetStreamId ?? "-"}:${ids.targetWorkId ?? "-"}:${payload.bvid}`;
    case "progress_update": {
      const { mode, episodeEnd, currentEpisode, progressSummary, progressNote, bvid } = payload;
      const content = mode === "chapter_notes"
        ? [mode, bvid, readChapterNotes(db, ids, payload).items]
        : [mode, validateProgress(db, ids, payload).work.id, episodeEnd, currentEpisode, progressSummary, progressNote];
      const key = createHash("sha256").update(JSON.stringify([ids.targetWorkId ?? null, ids.targetStreamId ?? null, content])).digest("hex");
      return `progress_update:${key}`;
    }
    case "correction":
      if (!ids.targetWorkId && !ids.targetStreamId) throw new SuggestionError(400, "请选择要纠错的作品或场次");
      return null;
    case "site_feedback":
      return null;
  }
}

function challengeRequired(env: AppBindings, ipHash: string): never {
  throw new SuggestionError(403, "请完成人机验证后再提交", {
    code: "CHALLENGE_REQUIRED", challenge: issueSuggestionChallenge(env, ipHash),
  });
}

export async function submitSuggestion(db: DbClient, env: AppBindings, ip: string, input: unknown): Promise<SuggestionSubmitResponse> {
  const parsed = suggestionSubmitSchema.safeParse(input);
  if (!parsed.success) throw new SuggestionError(400, "反馈内容或请求参数无效");
  const { type, payload, targetWorkId, targetStreamId, challengeToken, challengeAnswer, turnstileToken } = parsed.data;
  const ids = { targetWorkId: targetWorkId ?? null, targetStreamId: targetStreamId ?? null };
  const ipHash = hashClientIp(ip, env);
  getSuggestionReceiptSecret(env);
  const start = Date.now();
  const { byIp } = getRateState(db, start);
  let verified = false;
  if (needsChallenge(db, byIp.get(ipHash) ?? [], ipHash, start)) {
    verified = !!challengeToken && challengeAnswer !== undefined && verifyMathChallenge(env, ipHash, challengeToken, challengeAnswer);
    if (!verified && turnstileToken) verified = await verifyTurnstileToken(env, turnstileToken, ip);
    if (!verified) challengeRequired(env, ipHash);
  }

  const time = Date.now();
  const timestamp = new Date(time).toISOString();
  const events = byIp.get(ipHash) ?? [];
  const result = db.transaction(tx => {
    if (payload.submitter?.uid && isBlocked(tx, { uid: payload.submitter.uid })) {
      throw new SuggestionError(409, "该署名信息暂不可提交");
    }
    if (needsChallenge(tx, events, ipHash, time) && !verified) challengeRequired(env, ipHash);
    const dedupeKey = validateSubmission(tx, type, ids, payload);
    const existing = dedupeKey ? tx.select({ id: suggestions.id }).from(suggestions)
      .where(and(eq(suggestions.dedupeKey, dedupeKey), isPending)).orderBy(suggestions.createdAt, suggestions.id).get() : undefined;
    if (existing) {
      const { reportCount } = tx.update(suggestions).set({ reportCount: sql`${suggestions.reportCount} + 1`, updatedAt: timestamp })
        .where(eq(suggestions.id, existing.id)).returning({ reportCount: suggestions.reportCount }).get()!;
      return { id: existing.id, merged: true, reportCount };
    }
    const id = randomUUID();
    tx.insert(suggestions).values({
      id, type, ...ids, payloadJson: JSON.stringify(payload), ipHash, dedupeKey, createdAt: timestamp, updatedAt: timestamp,
    }).run();
    return { id, merged: false, reportCount: 1 };
  }, { behavior: "immediate" });

  // A merged row retains the original reporter, so only these extra submissions are not represented in SQLite.
  byIp.set(ipHash, [...events.filter(event => event.time >= time - (event.merged ? DAY_MS : SUGGESTION_SHORT_WINDOW_MS)),
    { time, merged: result.merged }]);
  return { ok: true, ...result, receiptToken: issueReceiptToken(env, result.id) };
}

function suggestionDetails(db: Connection) {
  return db.select({
    suggestion: suggestions,
    work: { title: works.title, slug: works.slug, category: works.category },
    stream: { title: streams.title, date: streams.streamDate, status: streams.status },
  }).from(suggestions).leftJoin(works, eq(suggestions.targetWorkId, works.id))
    .leftJoin(streams, eq(suggestions.targetStreamId, streams.id));
}

function parsePayload(row: SuggestionRow): StoredSuggestionPayload {
  try {
    const payload: unknown = JSON.parse(row.payloadJson);
    if (payload && typeof payload === "object" && !Array.isArray(payload)) return payload as StoredSuggestionPayload;
  } catch { /* Old or damaged feedback remains visible in the inbox. */ }
  return {};
}

function toAdminDto({ suggestion: row, work, stream }: ReturnType<ReturnType<typeof suggestionDetails>["all"]>[number]): StoredSuggestion {
  return {
    id: row.id, type: row.type as SuggestionType, status: row.status as SuggestionStatus,
    targetWorkId: row.targetWorkId, targetWorkTitle: work?.title ?? null, targetWorkSlug: work?.slug ?? null,
    targetWorkCategory: (work?.category ?? null) as WorkCategory | null,
    targetStreamId: row.targetStreamId, targetStreamTitle: stream?.title ?? null, targetStreamDate: stream?.date ?? null,
    payload: parsePayload(row), reportCount: row.reportCount, reviewNote: row.reviewNote, createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}

function contextLabel(item: AdminSuggestionDto): string {
  const targets = [item.targetWorkTitle?.trim(), item.targetStreamTitle?.trim()].filter(Boolean);
  if (targets.length) return targets.join(" · ");
  const date = item.payload.streamDate;
  return (typeof date === "string" && date.trim()) || typeLabels[item.type] || "粉丝反馈";
}

function summaryPreview(item: AdminSuggestionDto): string {
  const payload = item.payload;
  let summary: string;
  switch (item.type) {
    case "report_broken":
    case "add_source": summary = `${typeLabels[item.type]}：${payload.bvid ?? "视频"}`; break;
    case "progress_update":
      summary = payload.mode === "chapter_notes" ? `课代表目录：${payload.bvid ?? "录播"}`
        : payload.progressSummary ?? payload.progressNote ??
          (payload.currentEpisode != null || payload.episodeEnd != null ? `更新至第 ${payload.currentEpisode ?? payload.episodeEnd} 集` : "补充进度");
      break;
    case "correction": summary = payload.suggestedValue ?? "纠错反馈"; break;
    case "site_feedback": summary = payload.summary ?? "站点反馈"; break;
    default: summary = "粉丝反馈";
  }
  const compact = typeof summary === "string" ? summary.replace(/\s+/g, " ").trim() : typeLabels[item.type];
  return compact.length > 100 ? `${compact.slice(0, 100)}…` : compact;
}

export function lookupSuggestionReceipts(
  db: DbClient, env: AppBindings, items: SuggestionReceiptQueryItem[],
): SuggestionReceiptDto[] {
  const ids = [...new Set(items.filter(item => verifyReceiptToken(env, item.id, item.receiptToken)).map(item => item.id))];
  if (!ids.length) return [];
  const matches = new Map(suggestionDetails(db).where(inArray(suggestions.id, ids)).all().map(row => [row.suggestion.id, row]));
  return ids.flatMap(id => {
    const row = matches.get(id);
    if (!row) return [];
    const item = toAdminDto(row);
    const { type, status, reviewNote, reportCount, createdAt, updatedAt } = item;
    const label = row.stream && row.stream.status !== "published"
      ? item.targetWorkTitle?.trim() || "关联场次（暂未公开）"
      : contextLabel(item);
    return [{ id, type, status, reviewNote, reportCount, createdAt, updatedAt, contextLabel: label, summaryPreview: summaryPreview(item) }];
  });
}

export function listAdminSuggestions(
  db: DbClient, query: { status?: SuggestionStatus; type?: SuggestionType; q?: string; page: number; pageSize: number },
): AdminSuggestionListResponse {
  const { page, pageSize } = query;
  const q = query.q?.trim().toLowerCase();
  const matches = and(
    query.type ? eq(suggestions.type, query.type) : undefined,
    q ? sql`instr(lower(coalesce(${works.title}, '') || ' ' || coalesce(${streams.title}, '') || ' ' ||
      coalesce(${streams.streamDate}, '') || ' ' || ${suggestions.payloadJson} || ' ' ||
      coalesce(${suggestions.reviewNote}, '')), ${q}) > 0` : undefined,
  );
  const statusCounts = getAdminSuggestionCounts(db, matches);
  const total = query.status ? statusCounts[query.status] : Object.values(statusCounts).reduce((sum, count) => sum + count, 0);
  const offset = (page - 1) * pageSize;
  const items = offset >= total ? [] : suggestionDetails(db)
    .where(and(matches, query.status ? eq(suggestions.status, query.status) : undefined))
    .orderBy(desc(sql`case when ${isPending} then ${suggestions.reportCount} end`), desc(suggestions.createdAt), suggestions.id)
    .limit(pageSize).offset(offset).all().map(toAdminDto);
  return { ok: true, items, statusCounts, total, page, pageSize };
}

export function getAdminSuggestionCounts(db: DbClient, matches?: SQL): AdminSuggestionStatusCounts {
  const statusCounts: AdminSuggestionStatusCounts = { pending: 0, approved: 0, rejected: 0 };
  const base = db.select({ status: suggestions.status, count: sql<number>`count(*)` }).from(suggestions);
  const query = matches
    ? base.leftJoin(works, eq(suggestions.targetWorkId, works.id)).leftJoin(streams, eq(suggestions.targetStreamId, streams.id)).where(matches)
    : base;
  const counts = query.groupBy(suggestions.status).all();
  for (const { status, count } of counts) {
    if (status === "pending" || status === "approved" || status === "rejected") statusCounts[status] = count;
  }
  return statusCounts;
}

function getSuggestion(db: Connection, id: string): StoredSuggestion {
  const row = suggestionDetails(db).where(eq(suggestions.id, id)).get();
  if (!row) throw new SuggestionError(404, "反馈不存在");
  return toAdminDto(row);
}

function requirePending(db: Connection, id: string): StoredSuggestion {
  const item = getSuggestion(db, id);
  if (item.status !== "pending") throw new SuggestionError(409, "该反馈已审核");
  return item;
}

function progressOverwriteDetails(
  fields: Record<string, [existing: string | number | null | undefined, next: string | number | null | undefined]>,
) {
  return Object.fromEntries(Object.entries(fields).flatMap(([field, [existing, next]]) =>
    existing != null && (typeof existing !== "string" || existing.trim()) && next !== undefined && existing !== next
      ? [[field, existing]] : [],
  ));
}

function applySuggestion(
  tx: DbTransaction, item: StoredSuggestion, now: string, input: AdminSuggestionReviewInput, metadata?: Metadata,
): string | null {
  const { payload, targetStreamId, targetWorkId } = item;
  switch (item.type) {
    case "report_broken": {
      const table = payload.targetKind === "clip" ? clips : streamVideos;
      // Legacy reports lack a stable source ID and can still be reviewed without an automatic write.
      const source = payload.targetSourceId ? tx.select().from(table).where(eq(table.id, payload.targetSourceId)).get() : undefined;
      if (!source || source.availability !== "active" || source.bvid !== payload.bvid ||
        (targetStreamId !== null && targetStreamId !== source.streamId) ||
        (payload.targetSourceStreamId !== undefined && payload.targetSourceStreamId !== source.streamId)) {
        throw new SuggestionError(409, "原视频记录已不存在或已被标记失效");
      }
      tx.update(table).set({ availability: "broken", lastCheckedAt: now, updatedAt: now }).where(eq(table.id, source.id)).run();
      return `已标记失效：${payload.bvid}`;
    }
    case "add_source": {
      readTargets(tx, item);
      validateNewSource(tx, item, payload, true);
      if (!metadata || isBlocked(tx, { uid: metadata.uploaderUid })) throw new SuggestionError(409, "该视频的上传者无法收录");
      const values = {
        id: randomUUID(), bvid: payload.bvid!, title: metadata.title, uploaderUid: metadata.uploaderUid || null,
        uploaderName: metadata.uploaderName, coverUrl: metadata.coverUrl, lastCheckedAt: now, createdAt: now, updatedAt: now,
      };
      if (payload.targetKind === "clip") {
        const durationSec = metadata.pages.reduce((sum, page) => sum + page.durationSec, 0) || null;
        tx.insert(clips).values({ ...values, workId: targetWorkId, streamId: targetStreamId, durationSec, pubDate: metadata.pubDate }).run();
      } else {
        tx.insert(streamVideos).values({ ...values, streamId: targetStreamId!, pagesJson: JSON.stringify(metadata.pages) }).run();
      }
      return `已收录${payload.targetKind === "clip" ? "切片" : "录播"}：${payload.bvid}`;
    }
    case "progress_update": {
      if (payload.mode === "chapter_notes") {
        const { video, items } = readChapterNotes(tx, item, payload);
        if (video.chapterNotesJson && input.overwriteExisting !== true) {
          const existing = toStreamVideoDto(video).chapterNotes;
          throw new SuggestionError(409, "该录播已存在课代表目录，如需替换请勾选「确认覆盖已有内容」", {
            code: "OVERWRITE_CONFIRM_REQUIRED",
            details: { existingAuthor: existing?.authorName ?? null, existingCount: Array.isArray(existing?.items) ? existing.items.length : 0 },
          });
        }
        const authorUid = payload.submitter?.uid ?? null;
        if (isBlocked(tx, { uid: authorUid })) throw new SuggestionError(409, "目录作者已被列入黑名单");
        const notes: ChapterNotes = { authorName: payload.submitter?.name || "热心同好", authorUid, items };
        tx.update(streamVideos).set({ chapterNotesJson: JSON.stringify(notes), updatedAt: now }).where(eq(streamVideos.id, video.id)).run();
        return `已更新课代表目录（${items.length} 条）`;
      }
      const { work, link } = validateProgress(tx, item, payload);
      const { episodeEnd, currentEpisode, progressSummary, progressNote } = payload;
      const writesLink = link && (episodeEnd !== undefined || progressNote !== undefined);
      const writesWork = currentEpisode !== undefined || progressSummary !== undefined;
      const linkEpisode = work.category === "game" ? null : episodeEnd;
      const workEpisode = work.category === "game" ? null : currentEpisode;
      const workSummary = work.category === "game" ? progressSummary : null;
      if (input.overwriteExisting !== true) {
        const details = progressOverwriteDetails({
          episodeEnd: [link?.episodeEnd, writesLink ? linkEpisode : undefined],
          progressNote: [link?.progressNote, writesLink ? progressNote : undefined],
          currentEpisode: [work.currentEpisode, writesWork ? workEpisode : undefined],
          progressSummary: [work.progressSummary, writesWork ? workSummary : undefined],
        });
        if (Object.keys(details).length) {
          throw new SuggestionError(409, "该作品或场次已存在进度，如需替换请勾选「确认覆盖已有内容」", {
            code: "OVERWRITE_CONFIRM_REQUIRED", details,
          });
        }
      }
      if (writesLink) {
        tx.update(streamWorks).set({ episodeEnd: linkEpisode, progressNote, updatedAt: now })
          .where(and(eq(streamWorks.streamId, link.streamId), eq(streamWorks.workId, work.id))).run();
      }
      if (writesWork) {
        tx.update(works).set({
          currentEpisode: workEpisode,
          totalEpisodes: work.category === "game" ? null : undefined,
          progressSummary: workSummary,
          updatedAt: now,
        }).where(eq(works.id, work.id)).run();
      }
      return "已更新进度";
    }
    default: return null;
  }
}

function creditSubmitter(tx: DbTransaction, item: AdminSuggestionDto, role: string | null | undefined, now: string): ContributorDto | null {
  const { submitter } = item.payload;
  if (!submitter?.uid && !submitter?.name) return null;
  const uid = submitter.uid || null;
  if (isBlocked(tx, { uid })) throw new SuggestionError(409, "提交者已被列入黑名单");
  const creditRole = role?.trim() || (item.payload.mode === "chapter_notes" ? "课代表" : "资料提供");
  const existing = uid
    ? tx.select().from(contributors).where(eq(contributors.uid, uid)).get()
    : tx.select().from(contributors).where(and(sql`${contributors.uid} is null`, eq(contributors.name, submitter.name!))).get();
  const creditNote = `粉丝反馈：${typeLabels[item.type]}（${item.id}）`;
  if (existing) {
    const previousNote = existing.contributionNote;
    if (previousNote?.includes(creditNote)) return toContributorDto(existing);
    const contributionNote = previousNote?.trim() ? `${previousNote}\n${creditNote}` : creditNote;
    const updated = tx.update(contributors).set({ contributionNote, updatedAt: now })
      .where(eq(contributors.id, existing.id)).returning().get()!;
    return toContributorDto(updated);
  }
  const created = tx.insert(contributors).values({
    id: randomUUID(), uid, name: submitter.name || `B 站用户 ${uid}`, role: creditRole, contributionNote: creditNote,
    linkUrl: uid ? buildBilibiliSpaceUrl(uid) : null, createdAt: now, updatedAt: now,
  }).returning().get()!;
  return toContributorDto(created);
}

export async function reviewAdminSuggestion(
  db: DbClient, actor: AdminUser, id: string, input: AdminSuggestionReviewInput,
): Promise<AdminSuggestionReviewResponse> {
  const initial = requirePending(db, id);
  const approved = input.decision === "approve";
  const apply = approved && input.applyAutomatically !== false;
  let metadata: Metadata | undefined;
  if (apply && initial.type === "add_source") {
    readTargets(db, initial);
    validateNewSource(db, initial, initial.payload, true);
    metadata = await fetchBilibiliVideoMetadata(initial.payload.bvid!);
  }
  return db.transaction(tx => {
    const item = requirePending(tx, id);
    const now = new Date().toISOString();
    const appliedSummary = apply ? applySuggestion(tx, item, now, input, metadata) : null;
    const contributor = approved && input.addToContributors ? creditSubmitter(tx, item, input.contributorRole, now) : null;
    const status = approved ? "approved" : "rejected";
    const reviewNote = input.reviewNote?.trim() || null;
    tx.update(suggestions).set({ status, reviewNote, updatedAt: now }).where(eq(suggestions.id, id)).run();
    recordAdminAudit(tx, {
      actor, action: `suggestion.${input.decision}`, targetType: "suggestion", targetId: id,
      targetLabel: contextLabel(item), detail: { type: item.type, reportCount: item.reportCount, appliedSummary, contributorId: contributor?.id },
    });
    return { ok: true, item: { ...item, status, reviewNote, updatedAt: now }, appliedSummary, contributor };
  }, { behavior: "immediate" });
}

export function deleteAdminSuggestion(db: DbClient, actor: AdminUser, id: string): { ok: true; id: string } {
  return db.transaction(tx => {
    const item = getSuggestion(tx, id);
    tx.delete(suggestions).where(eq(suggestions.id, id)).run();
    recordAdminAudit(tx, {
      actor, action: "suggestion.delete", targetType: "suggestion", targetId: id,
      targetLabel: contextLabel(item), detail: { type: item.type, status: item.status, reportCount: item.reportCount },
    });
    return { ok: true, id };
  }, { behavior: "immediate" });
}
