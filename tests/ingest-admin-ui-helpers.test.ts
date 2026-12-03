import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { parseIngestJobSummary, parseStreamAiDraft, partitionClaimCandidateStreams } from "../src/shared/ingest";
import { app } from "../src/server/index";
import { createTestDb } from "./helpers/testDb";

describe("ingest admin jobs", () => {
  let test: ReturnType<typeof createTestDb>;
  beforeEach(() => { test = createTestDb(); });
  afterEach(() => { test.close(); });
  it("requires access, sorts, limits and validates query", async () => {
    const get = (query = "", bypass = true) => app.request(`/api/admin/ingest-jobs${query}`, {}, { db: test.db, sqlite: test.sqlite, ...(bypass ? { DEV_BYPASS_ACCESS: "true" } : {}) });
    expect((await get("", false)).status).toBe(401);
    const insert = test.sqlite.prepare("INSERT INTO ingest_jobs (id, job_type, idempotency_key, status, summary_json, created_at, updated_at) VALUES (?, 'cron_sync', ?, 'succeeded', NULL, ?, ?)");
    insert.run("a", "a", "2026-01-01", "2026-01-01");
    insert.run("b", "b", "2026-01-02", "2026-01-03");
    insert.run("c", "c", "2026-01-03", "2026-01-03");
    const result = await (await get("?limit=2")).json() as { items: Record<string, unknown>[] };
    expect(result.items.map(x => x.id)).toEqual(["c", "b"]);
    expect(result.items[0]).toEqual({ id: "c", jobType: "cron_sync", idempotencyKey: "c", status: "succeeded", summaryJson: null, createdAt: "2026-01-03", updatedAt: "2026-01-03" });
    for (const limit of ["0", "-1", "101", "abc", ""]) expect((await get(`?limit=${limit}`)).status).toBe(400);
  });
  it("returns the latest claimed stream for unmatched archives", async () => {
    const stream = test.sqlite.prepare("INSERT INTO streams (id, stream_date, title, created_at, updated_at) VALUES (?, ?, ?, '2026-01-01', '2026-01-01')");
    stream.run("old", "2026-01-01", "Old");
    stream.run("new", "2026-01-02", "New");
    const video = test.sqlite.prepare("INSERT INTO stream_videos (id, stream_id, bvid, title, uploader_name, created_at, updated_at) VALUES (?, ?, 'BV1234567890', 'Video', 'UP', '2026-01-01', ?)");
    video.run("v1", "old", "2026-01-01");
    video.run("v2", "new", "2026-01-02");
    test.sqlite.prepare("INSERT INTO ingest_jobs (id, job_type, idempotency_key, status, summary_json, created_at, updated_at) VALUES ('j', 'cron_sync', 'j', 'succeeded', ?, '2026-01-01', '2026-01-01')")
      .run(JSON.stringify({ unmatchedArchives: [{ bvid: "BV1234567890" }, { bvid: "BVabcdefghij" }] }));
    const response = await app.request("/api/admin/ingest-jobs", {}, { db: test.db, sqlite: test.sqlite, DEV_BYPASS_ACCESS: "true" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ claimedVideos: { BV1234567890: { streamId: "new", streamTitle: "New", streamDate: "2026-01-02" } } });
    const body = await (await app.request("/api/admin/ingest-jobs", {}, { db: test.db, sqlite: test.sqlite, DEV_BYPASS_ACCESS: "true" })).json() as { claimedVideos: Record<string, unknown> };
    expect(body.claimedVideos).not.toHaveProperty("BVabcdefghij");
  });
});

describe("ingest parsing", () => {
  it("parses and deduplicates AI drafts safely", () => {
    for (const raw of [null, "", "{", "[]", "{}"]) expect(parseStreamAiDraft(raw)).toBeNull();
    const raw = JSON.stringify({ summary: " text ", autoCreatedWorkIds: [" a ", "a", ""], unresolvedNewWorks: [" Foo ", { title: "foo" }, { name: "Bar", category: "game", reason: "ambiguous", topCandidates: [{ title: " X ", externalRef: "123", provider: "steam", category: "game" }] }] });
    expect(parseStreamAiDraft(raw)).toEqual({ summary: "text", autoCreatedWorkIds: ["a"], unresolvedNewWorks: [{ queryTitle: "Foo", category: null, reason: null, topCandidates: [] }, { queryTitle: "Bar", category: "game", reason: "ambiguous", topCandidates: [{ title: "X", externalRef: "123", provider: "steam", category: "game" }] }], rawJson: raw });
  });
  it("parses sync and availability summaries", () => {
    const parsed = parseIngestJobSummary(JSON.stringify({ cookieState: "ok", llmUsage: { input_tokens: 10, outputTokens: 5, requestCount: 2 }, warnings: [" x ", "x"], unmatchedArchives: ["bv1234567890", { bvid: "BV1234567890" }, { bvid: "bad" }], serverStats: { streamsCreated: 3 } }));
    expect(parsed).toMatchObject({ cookieState: "ok", llmUsage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, calls: 2 }, warnings: ["x"], unmatchedArchives: [{ bvid: "BV1234567890" }], serverStats: { streamsCreated: 3 } });
    expect(parseIngestJobSummary(JSON.stringify({ totalUpdates: 4, updatedVideos: 2, updatedClips: 2, activeCount: 3, brokenCount: 1 })).serverStats).toEqual({ updatedCount: 4, videoUpdated: 2, clipUpdated: 2, activeCount: 3, brokenCount: 1 });
    expect(parseIngestJobSummary("{")).toEqual({ cookieState: null, llmUsage: null, warnings: [], unmatchedArchives: [], serverStats: null, raw: null });
  });
  it("accepts specification and tracker unresolved work titles", () => {
    const result = parseStreamAiDraft(JSON.stringify({ unresolvedNewWorks: [{ candidateTitle: "Spec" }, { queryTitle: "Tracker", candidateTitle: "Fallback" }] }));
    expect(result?.unresolvedNewWorks.map(item => item.queryTitle)).toEqual(["Spec", "Tracker"]);
  });
  it("parses tracker candidate live IDs and legacy stream IDs", () => {
    const result = parseIngestJobSummary(JSON.stringify({ unmatchedArchives: [{ bvid: "BV1234567890", candidateLiveIds: [" live ", "live"], candidateStreamIds: ["stream"] }] }));
    expect(result.unmatchedArchives[0]).toMatchObject({ candidateLiveIds: ["live"], candidateStreamIds: ["stream"] });
  });
  it("partitions candidates by live ID or stream ID and filters by title or date", () => {
    const streams = [
      { id: "published", externalLiveId: "live", title: "Published Alpha", streamDate: "2026-01-01", status: "published" },
      { id: "legacy", externalLiveId: null, title: "Legacy", streamDate: "2026-02-02", status: "draft" },
      { id: "other", externalLiveId: null, title: "Other Alpha", streamDate: "2026-03-03", status: "draft" },
    ];
    const archive = { candidateLiveIds: ["live"], candidateStreamIds: ["legacy"] };
    expect(partitionClaimCandidateStreams(streams, archive)).toEqual({ recommended: [streams[0], streams[1]], others: [streams[2]] });
    expect(partitionClaimCandidateStreams(streams, archive, " ALPHA ")).toEqual({ recommended: [streams[0]], others: [streams[2]] });
    expect(partitionClaimCandidateStreams(streams, archive, "2026-02")).toEqual({ recommended: [streams[1]], others: [] });
  });
});
