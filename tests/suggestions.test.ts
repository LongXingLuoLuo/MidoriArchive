import { afterEach, beforeEach, expect, it, spyOn } from "bun:test";
import { createServerApp } from "../src/server/index";
import { setBilibiliFetcherForTest } from "../src/server/services/bilibili";
import {
  hashClientIp, issueReceiptToken, issueSuggestionChallenge, resetSuggestionRateLimitForTest,
  setSuggestionTurnstileVerifierForTest, verifyReceiptToken, verifyTurnstileToken,
} from "../src/server/services/suggestions";
import { getSuggestionIpSalt, getSuggestionReceiptSecret } from "../src/server/services/suggestionVerification";
import { resolveActionDisplay } from "../src/web/pages/admin/auditLogDisplay";
import type { SuggestionChallengeDto } from "../src/shared/types";
import { createTestDb } from "./helpers/testDb";

const env = {
  IP_HASH_SALT: " suggestions-test-salt ", TRUST_PROXY: "true", DEV_BYPASS_ACCESS: "true",
  TURNSTILE_SITE_KEY: " test-site-key ", TURNSTILE_SECRET_KEY: "test-turnstile-secret",
  SUGGESTION_ALLOW_MATH_FALLBACK: "true", SUGGESTION_RECEIPT_SECRET: " suggestions-test-receipt ",
};
const base = "/api/suggestions";
const admin = "/api/admin/suggestions";
const recording = "BV1234567890";
const clip = "BV1234567891";
const source = "BV1234567892";
const otherSource = "BV1234567893";
const feedback = { type: "site_feedback", payload: { topic: "other", summary: "站点整体反馈测试" } };
const report = { type: "report_broken", targetStreamId: "s", payload: { targetKind: "stream_video", bvid: recording } };
let connection: ReturnType<typeof createTestDb>;
let app: ReturnType<typeof createServerApp>;
let ipNumber: number;

beforeEach(() => {
  connection = createTestDb();
  app = createServerApp({ ...connection, env });
  ipNumber = 0;
  connection.sqlite.exec(`
    INSERT INTO works(id,slug,category,title,current_episode,total_episodes,created_at,updated_at) VALUES
      ('w','watch','anime','映像作品',2,12,'t','t'),('g','game','game','游戏作品',NULL,NULL,'t','t');
    INSERT INTO streams(id,stream_date,title,status,quick_tags_json,created_at,updated_at) VALUES
      ('s','2026-01-01','公开场次','published','["人工标签"]','t','t'),
      ('draft','2026-01-02','草稿场次','draft','[]','t','t');
    INSERT INTO stream_works(stream_id,work_id,episode_end,progress_note,created_at,updated_at) VALUES
      ('s','w',2,'已有进度','t','t'),('s','g',NULL,NULL,'t','t'),('draft','w',1,NULL,'t','t');
    INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_name,created_at,updated_at)
      VALUES ('v','s','${recording}','旧录播','上传者','t','t');
    INSERT INTO clips(id,stream_id,work_id,bvid,title,uploader_name,created_at,updated_at)
      VALUES ('c','s','w','${clip}','旧切片','上传者','t','t');
  `);
});

afterEach(() => {
  setBilibiliFetcherForTest();
  setSuggestionTurnstileVerifierForTest();
  resetSuggestionRateLimitForTest();
  connection.close();
});

async function request(method: string, path: string, status: number, body?: unknown, ip?: string) {
  const response = await app.request(path, {
    method,
    headers: { "Content-Type": "application/json", ...(ip ? { "X-Forwarded-For": `${ip}, 192.0.2.100` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json() as any;
  expect(response.status, JSON.stringify(data)).toBe(status);
  return data;
}

function submit(body: unknown, status = 201, ip = `192.0.2.${++ipNumber}`) {
  return request("POST", base, status, body, ip);
}

function review(id: string, decision: "approve" | "reject", extra = {}, status = 200) {
  return request("POST", `${admin}/${id}/review`, status, { decision, ...extra });
}

function one(sql: string) {
  return connection.sqlite.prepare(sql).get();
}

function answerChallenge({ mathChallenge }: SuggestionChallengeDto) {
  if (!mathChallenge) throw new Error("Expected a math challenge");
  const [left, operation, right] = mathChallenge.prompt.split(" ");
  return {
    challengeToken: mathChallenge.token,
    challengeAnswer: operation === "+" ? Number(left) + Number(right) : Number(left) - Number(right),
  };
}

function mockMetadata(uid = 98) {
  setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: {
    title: "B 站稿件", owner: { name: "测试上传者", mid: uid }, pubdate: 60,
    pic: "https://i0.hdslb.com/bfs/archive/test.jpg",
    pages: [{ page: 1, part: "一", duration: 35 }, { page: 2, part: "二", duration: 18 }],
  } })) as typeof fetch);
}

it("issues isolated signed receipts and exposes only stamped public summaries", async () => {
  const challenge = await request("GET", `${base}/challenge`, 200);
  expect(challenge).toMatchObject({ turnstileSiteKey: "test-site-key" });
  expect(challenge.mathChallenge.prompt).toMatch(/^\d+ [+-] \d+ = \?$/);
  expect(issueSuggestionChallenge({}, hashClientIp("direct", {})).turnstileSiteKey).toBeNull();
  expect(getSuggestionIpSalt(env)).toBe("suggestions-test-salt");
  expect(getSuggestionReceiptSecret(env)).toBe("suggestions-test-receipt");
  expect(getSuggestionIpSalt({ SESSION_SECRET: " fallback " })).toBe("fallback");
  expect(getSuggestionReceiptSecret({ SESSION_SECRET: " fallback " })).toBe("fallback");
  const ip = "192.0.2.88";
  const first = await submit({ ...feedback, payload: { ...feedback.payload, streamDate: "2026-01-03",
    submitter: { name: "署名", uid: "123" }, note: "仅审核员可见", pageUrl: "https://midori.example/streams" } }, 201, ip);
  const second = await submit(report);
  expect(first).toMatchObject({ ok: true, merged: false, reportCount: 1 });
  expect(first.receiptToken).toBe(issueReceiptToken(env, first.id));
  expect(verifyReceiptToken(env, first.id, first.receiptToken)).toBe(true);
  expect(verifyReceiptToken({ ...env, IP_HASH_SALT: "new-salt" }, first.id, first.receiptToken)).toBe(true);
  expect(verifyReceiptToken({ ...env, SUGGESTION_RECEIPT_SECRET: "new-secret" }, first.id, first.receiptToken)).toBe(false);
  expect(hashClientIp(ip, { ...env, SUGGESTION_RECEIPT_SECRET: "new-secret" })).toBe(hashClientIp(ip, env));
  expect(verifyReceiptToken(env, second.id, first.receiptToken)).toBe(false);
  expect(hashClientIp(ip, env)).toMatch(/^[0-9a-f]{64}$/);
  expect(one(`SELECT ip_hash FROM suggestions WHERE id='${first.id}'`)).toEqual({ ip_hash: hashClientIp(ip, env) });
  await review(first.id, "reject", { reviewNote: "已经记录" });
  const { items } = await request("POST", `${base}/receipts`, 200, { items: [
    { id: second.id, receiptToken: first.receiptToken },
    { id: first.id, receiptToken: first.receiptToken },
    { id: "missing", receiptToken: issueReceiptToken(env, "missing") },
    { id: first.id, receiptToken: first.receiptToken },
    { id: second.id, receiptToken: second.receiptToken },
  ] });
  expect(items).toEqual([
    { id: first.id, type: "site_feedback", status: "rejected", reportCount: 1, reviewNote: "已经记录", contextLabel: "2026-01-03",
      summaryPreview: "站点整体反馈测试", createdAt: expect.any(String), updatedAt: expect.any(String) },
    { id: second.id, type: "report_broken", status: "pending", reportCount: 1, reviewNote: null, contextLabel: "公开场次",
      summaryPreview: expect.stringContaining(recording), createdAt: expect.any(String), updatedAt: expect.any(String) },
  ]);
  await request("POST", `${base}/receipts`, 400, { items: Array(51).fill({ id: first.id, receiptToken: first.receiptToken }) });
});

it("validates honeypot, elapsed time, free text, target fields, and malformed JSON", async () => {
  const invalid = [
    { ...feedback, _hp: "filled" },
    { ...feedback, elapsedMs: 1199 },
    { ...feedback, elapsedMs: "1200" },
    { ...feedback, payload: { ...feedback.payload, note: "https://external.example/path" } },
    { ...feedback, payload: { ...feedback.payload, note: "https://www.bilibili.com@external.example/path" } },
    { ...feedback, payload: { ...feedback.payload, note: "跳转 b23.tv.external.example" } },
    { ...feedback, payload: { ...feedback.payload, note: "哈哈哈哈哈哈哈哈哈哈" } },
    { ...feedback, payload: { ...feedback.payload, pageUrl: "javascript:invalid" } },
    { ...feedback, payload: { ...feedback.payload, topic: "unsupported" } },
    { ...feedback, payload: { ...feedback.payload, streamDate: "2026-02-29" } },
    { ...feedback, payload: { ...feedback.payload, summary: "短" } },
    { ...feedback, targetStreamId: "missing" },
    { type: "correction", payload: { suggestedValue: "更正内容" } },
    { type: "correction", targetWorkId: "w", payload: { suggestedValue: " " } },
    { type: "correction", targetWorkId: "w", payload: { suggestedValue: "一二".repeat(101) } },
    { ...report, targetStreamId: "draft" },
    { ...report, payload: { targetKind: "unknown", bvid: recording } },
    { ...report, payload: { targetKind: "clip", bvid: recording } },
    { ...report, payload: { targetKind: "stream_video", bvid: "invalid" } },
  ];
  for (const body of invalid) await submit(body, 400);
  expect((await app.request(base, { method: "POST", body: "{" })).status).toBe(400);
  expect(one("SELECT count(*) AS n FROM suggestions")).toEqual({ n: 0 });
  await submit({ ...feedback, elapsedMs: 1200, _hp: "", payload: { ...feedback.payload,
    note: "bilibili.com www.bilibili.com https://b23.tv/demo https://space.bilibili.com/123", pageUrl: "/streams" } });
  await submit({ type: "correction", targetWorkId: "w", payload: { suggestedValue: "已更正", field: "标题", reason: "资料有误" } });
});

it("requires valid math or Turnstile at the short-window threshold and caps merged submissions", async () => {
  const ip = "192.0.2.99";
  const first = await submit(report, 201, ip);
  const blocked = await submit(report, 403, ip);
  expect(blocked).toMatchObject({ ok: false, code: "CHALLENGE_REQUIRED", challenge: { turnstileSiteKey: "test-site-key" } });
  const answer = answerChallenge(blocked.challenge);
  await submit({ ...report, ...answer, challengeAnswer: answer.challengeAnswer + 1 }, 403, ip);
  await submit({ ...report, ...answer, challengeToken: `${answer.challengeToken}x` }, 403, ip);
  const expired = spyOn(Date, "now").mockReturnValue(Date.now() + 11 * 60_000);
  try {
    const fresh = await submit(report, 200, ip);
    expect(fresh.reportCount).toBe(2);
    await submit({ ...report, ...answer }, 403, ip);
  } finally { expired.mockRestore(); }
  // Use an independent IP for the exact short-window limits.
  const ip2 = "192.0.2.90";
  await submit(report, 200, ip2);
  await submit({ ...report, ...answer }, 403, ip2);
  const ip2Challenge = await request("GET", `${base}/challenge`, 200, undefined, ip2);
  const ip2Answer = answerChallenge(ip2Challenge);
  const merged = await submit({ ...report, ...ip2Answer }, 200, ip2);
  expect(merged).toMatchObject({ id: first.id, receiptToken: first.receiptToken, merged: true, reportCount: 4 });
  await submit({ ...report, ...ip2Answer }, 403, ip2);
  setSuggestionTurnstileVerifierForTest(async (token, secret, remoteIp) => {
    expect(secret).toBe("test-turnstile-secret");
    expect(remoteIp).toBe(ip2);
    return token === "valid";
  });
  await submit({ ...report, turnstileToken: "wrong" }, 403, ip2);
  const verified = await submit({ ...report, turnstileToken: "valid" }, 200, ip2);
  expect(verified.reportCount).toBe(5);
  const limited = await submit({ ...report, turnstileToken: "valid" }, 429, ip2);
  expect(limited.error).toBe("提交过于频繁，请稍后再试");
  expect(await verifyTurnstileToken({}, "valid", ip2)).toBe(false);
  setSuggestionTurnstileVerifierForTest(async () => { throw new Error("unavailable"); });
  expect(await verifyTurnstileToken(env, "valid", ip2)).toBe(false);
});

it("applies SQLite 10-minute and 24-hour thresholds, including recent rejections", async () => {
  const a = "192.0.2.91", b = "192.0.2.92", c = "192.0.2.93", d = "192.0.2.94";
  const insert = connection.sqlite.prepare("INSERT INTO suggestions(id,type,payload_json,ip_hash,status,created_at,updated_at) VALUES (?,'site_feedback','{}',?,?,?,?)");
  const seed = (ip: string, index: number, minutesAgo: number, status: string) => {
    const time = new Date(Date.now() - minutesAgo * 60_000).toISOString();
    insert.run(`${ip}:${index}`, hashClientIp(ip, env), status, time, time);
  };
  seed(a, 0, 20, "rejected");
  seed(a, 1, 22, "rejected");
  const challenge = await submit(feedback, 403, a);
  await submit({ ...feedback, ...answerChallenge(challenge.challenge) }, 201, a);
  for (let i = 0; i < 8; i++) seed(b, i, 60 + i, "approved");
  await submit(feedback, 429, b);
  for (let i = 0; i < 3; i++) seed(c, i, i + 1, "pending");
  await submit(feedback, 429, c);
  for (let i = 0; i < 8; i++) seed(d, i, 24 * 60 + i + 1, "rejected");
  await submit(feedback, 201, d);
});

it("counts merged reports from the same IP over 24 hours even when the short window clears", async () => {
  await submit(report);
  const ip = "192.0.2.95";
  const start = Date.now();
  const clock = spyOn(Date, "now");
  try {
    for (let i = 0; i < 8; i++) {
      clock.mockReturnValue(start + i * 11 * 60_000);
      expect((await submit(report, 200, ip)).reportCount).toBe(i + 2);
    }
    clock.mockReturnValue(start + 8 * 11 * 60_000);
    await submit(report, 429, ip);
    clock.mockReturnValue(start + 24 * 60 * 60_000 + 1);
    expect((await submit(report, 200, ip)).reportCount).toBe(10);
  } finally { clock.mockRestore(); }
});

it("marks recording and clip broken while preserving archive rows and auditing each decision", async () => {
  const first = await submit(report);
  const clipReport = await submit({ type: "report_broken", targetWorkId: "w", payload: { targetKind: "clip", bvid: clip } });
  const reviewed = await review(first.id, "approve");
  expect(reviewed).toMatchObject({ appliedSummary: expect.stringContaining(recording), item: { status: "approved" } });
  await review(clipReport.id, "approve");
  expect(one("SELECT availability FROM stream_videos WHERE id='v'")).toEqual({ availability: "broken" });
  expect(one("SELECT availability FROM clips WHERE id='c'")).toEqual({ availability: "broken" });
  expect(one("SELECT status FROM streams WHERE id='s'")).toEqual({ status: "published" });
  expect(one("SELECT title FROM works WHERE id='w'")).toEqual({ title: "映像作品" });
  await submit(report, 409);
  await review(first.id, "approve", {}, 409);
  await review("missing", "approve", {}, 404);
  const correction = await submit({ type: "correction", targetStreamId: "s", payload: { suggestedValue: "改名字" } });
  await review(correction.id, "reject", { reviewNote: "无需更正", addToContributors: true });
  await request("DELETE", `${admin}/${correction.id}`, 200);
  await request("DELETE", `${admin}/${correction.id}`, 404);
  const { items } = await request("GET", "/api/admin/audit-logs?targetType=suggestion", 200);
  expect(items).toHaveLength(4);
  expect(items.map((item: { action: string }) => item.action).sort())
    .toEqual(["suggestion.approve", "suggestion.approve", "suggestion.delete", "suggestion.reject"]);
  expect(items.every((item: { targetLabel: string }) => item.targetLabel.trim())).toBe(true);
  expect(resolveActionDisplay("suggestion.delete").label).toBe("删除反馈");
});

it("adds metadata-backed sources atomically and protects published records", async () => {
  mockMetadata();
  await submit({ type: "add_source", targetWorkId: "w", payload: { bvid: source } }, 400);
  await submit({ type: "add_source", targetStreamId: "s", payload: { bvid: recording } }, 409);
  await submit({ type: "add_source", targetWorkId: "w", payload: { targetKind: "clip", bvid: clip } }, 409);
  const beforeStream = one("SELECT * FROM streams WHERE id='s'");
  const beforeWorks = connection.sqlite.prepare("SELECT * FROM stream_works WHERE stream_id='s' ORDER BY work_id").all();
  const input = { type: "add_source", targetStreamId: "s", payload: { bvid: source } };
  const pending = await submit({ ...input, payload: { bvid: `https://www.bilibili.com/video/${source}?p=1` } });
  expect(await submit(input, 200)).toMatchObject({ merged: true, id: pending.id, reportCount: 2 });
  expect(one(`SELECT id FROM stream_videos WHERE bvid='${source}'`)).toBeNull();
  expect(await review(pending.id, "approve")).toMatchObject({ item: { payload: { bvid: source }, status: "approved" } });
  expect(one(`SELECT title, uploader_uid, uploader_name FROM stream_videos WHERE bvid='${source}'`))
    .toEqual({ title: "B 站稿件", uploader_uid: "98", uploader_name: "测试上传者" });
  expect(one("SELECT * FROM streams WHERE id='s'")).toEqual(beforeStream);
  expect(connection.sqlite.prepare("SELECT * FROM stream_works WHERE stream_id='s' ORDER BY work_id").all()).toEqual(beforeWorks);

  const addClip = { type: "add_source", targetWorkId: "w", payload: { targetKind: "clip", bvid: otherSource } };
  const clipPending = await submit(addClip);
  connection.sqlite.exec(`INSERT INTO blocklist(target_type,target_value,created_at) VALUES ('uid','98','t'),('bvid','${otherSource}','t')`);
  await submit(addClip, 409);
  await review(clipPending.id, "approve", {}, 409);
  connection.sqlite.exec("DELETE FROM blocklist WHERE target_type='bvid'");
  await review(clipPending.id, "approve", {}, 409);
  expect(one(`SELECT status FROM suggestions WHERE id='${clipPending.id}'`)).toEqual({ status: "pending" });
  expect(one(`SELECT id FROM clips WHERE bvid='${otherSource}'`)).toBeNull();
  connection.sqlite.exec("DELETE FROM blocklist WHERE target_type='uid'");
  await review(clipPending.id, "approve");
  expect(one(`SELECT work_id, stream_id, duration_sec, pub_date FROM clips WHERE bvid='${otherSource}'`))
    .toEqual({ work_id: "w", stream_id: null, duration_sec: 53, pub_date: "1970-01-01T00:01:00.000Z" });
});

it("applies progress and parsed chapter notes only to the correct domain and stream", async () => {
  const progress = (targetWorkId: string, payload: Record<string, unknown>, targetStreamId: string | null = "s") =>
    ({ type: "progress_update", targetWorkId, targetStreamId, payload: { mode: "progress", ...payload } });
  for (const bad of [
    progress("g", { episodeEnd: 3 }), progress("g", { currentEpisode: 3 }), progress("w", { progressSummary: "已通关" }),
    progress("w", { episodeEnd: 3 }, null), progress("g", { progressNote: "进度" }, "draft"), progress("w", {}),
  ]) await submit(bad, 400);
  const watch = await submit(progress("w", { episodeEnd: 4, currentEpisode: 5, progressNote: "更新集数" }));
  expect(await submit(progress("w", { currentEpisode: 5, episodeEnd: 4, progressNote: "更新集数", note: "其他说明" }), 200))
    .toMatchObject({ id: watch.id, reportCount: 2 });
  expect(await review(watch.id, "approve", {}, 409)).toMatchObject({
    code: "OVERWRITE_CONFIRM_REQUIRED", details: { episodeEnd: 2, progressNote: "已有进度", currentEpisode: 2 },
  });
  expect(one(`SELECT status FROM suggestions WHERE id='${watch.id}'`)).toEqual({ status: "pending" });
  await review(watch.id, "approve", { overwriteExisting: true });
  expect(one("SELECT current_episode,total_episodes,progress_summary FROM works WHERE id='w'"))
    .toEqual({ current_episode: 5, total_episodes: 12, progress_summary: null });
  expect(one("SELECT episode_end,progress_note FROM stream_works WHERE stream_id='s' AND work_id='w'"))
    .toEqual({ episode_end: 4, progress_note: "更新集数" });
  const game = await submit(progress("g", { progressSummary: "第一章通关", progressNote: "待二周目" }));
  await review(game.id, "approve");
  expect(one("SELECT current_episode,total_episodes,progress_summary FROM works WHERE id='g'"))
    .toEqual({ current_episode: null, total_episodes: null, progress_summary: "第一章通关" });
  expect(one("SELECT episode_end,progress_note FROM stream_works WHERE stream_id='s' AND work_id='g'"))
    .toEqual({ episode_end: null, progress_note: "待二周目" });
  const sameProgress = await submit(progress("g", { progressSummary: "第一章通关" }));
  await review(sameProgress.id, "approve");
  const gameChange = await submit(progress("g", { progressSummary: "第二章通关" }));
  expect(await review(gameChange.id, "approve", {}, 409)).toMatchObject({
    code: "OVERWRITE_CONFIRM_REQUIRED", details: { progressSummary: "第一章通关" },
  });
  const rollback = await submit(progress("w", { currentEpisode: 4 }));
  expect(await review(rollback.id, "approve", {}, 409)).toMatchObject({
    code: "OVERWRITE_CONFIRM_REQUIRED", details: { currentEpisode: 5 },
  });

  const notes = { type: "progress_update", targetStreamId: "s", payload: { mode: "chapter_notes", bvid: recording,
    timelineText: "01:01 开幕\n[P2]\n00:10 正片", submitter: { name: "同好", uid: "20" } } };
  await submit({ ...notes, targetStreamId: "draft" }, 400);
  await submit({ ...notes, payload: { ...notes.payload, timelineText: "无有效时间戳" } }, 400);
  const chapter = await submit(notes);
  expect(await submit({ ...notes, payload: { ...notes.payload, timelineText: "01:01 - 开幕\nP2\n00:10：正片" } }, 200))
    .toMatchObject({ id: chapter.id, reportCount: 2 });
  expect(await review(chapter.id, "approve", { addToContributors: true })).toMatchObject({
    contributor: { uid: "20", name: "同好", role: "课代表" }, appliedSummary: expect.stringContaining("2"),
  });
  const row = one("SELECT chapter_notes_json FROM stream_videos WHERE id='v'") as { chapter_notes_json: string };
  expect(JSON.parse(row.chapter_notes_json)).toEqual({
    authorName: "同好", authorUid: "20", items: [{ title: "开幕", page: 1, startSec: 61 }, { title: "正片", page: 2, startSec: 10 }],
  });
  const anonymous = await submit({ ...notes, payload: { mode: "chapter_notes", bvid: recording, timelineText: "00:01 开始" } });
  expect(await review(anonymous.id, "approve", {}, 409)).toEqual({
    ok: false, code: "OVERWRITE_CONFIRM_REQUIRED",
    error: "该录播已存在课代表目录，如需替换请勾选「确认覆盖已有内容」",
    details: { existingAuthor: "同好", existingCount: 2 },
  });
  expect(one("SELECT chapter_notes_json FROM stream_videos WHERE id='v'")).toEqual(row);
  await review(anonymous.id, "approve", { addToContributors: true, overwriteExisting: true });
  const updated = one("SELECT chapter_notes_json FROM stream_videos WHERE id='v'") as { chapter_notes_json: string };
  expect(JSON.parse(updated.chapter_notes_json)).toMatchObject({ authorName: "热心同好", authorUid: null });
});

it("supports manual review, contributor upserts, transactions on blocklist conflicts, and inbox queries", async () => {
  const at = "2026-01-01T00:00:00.000Z";
  connection.sqlite.exec(`INSERT INTO contributors(id,uid,name,role,contribution_note,created_at,updated_at) VALUES ('original','123','原署名','原角色','旧备注','${at}','${at}')`);
  const older = await submit({ ...report, payload: { ...report.payload, submitter: { uid: "123", name: "新署名" } } });
  const newer = await submit(feedback);
  await submit(report, 200);
  const pending = await request("GET", `${admin}?status=pending`, 200);
  expect(pending).toMatchObject({ total: 2, statusCounts: { pending: 2, approved: 0, rejected: 0 } });
  expect(pending.items.map((item: { id: string }) => item.id)).toEqual([older.id, newer.id]);
  const found = await request("GET", `${admin}?q=${encodeURIComponent("公开场次")}&type=report_broken`, 200);
  expect(found.items).toMatchObject([{ id: older.id, targetStreamTitle: "公开场次", targetStreamDate: "2026-01-01" }]);
  await request("GET", `${admin}?status=unknown`, 400);
  await request("POST", `${admin}/${older.id}/review`, 400, { decision: "bad" });
  connection.sqlite.exec("INSERT INTO blocklist(target_type,target_value,created_at) VALUES ('uid','123','t')");
  expect(await submit({ ...report, payload: { ...report.payload, submitter: { uid: "123" } } }, 409))
    .toMatchObject({ error: "该署名信息暂不可提交" });
  expect(one(`SELECT report_count FROM suggestions WHERE id='${older.id}'`)).toEqual({ report_count: 2 });
  await review(older.id, "approve", { addToContributors: true }, 409);
  expect(one("SELECT availability FROM stream_videos WHERE id='v'")).toEqual({ availability: "active" });
  expect(one("SELECT count(*) AS n FROM admin_audit_logs")).toEqual({ n: 0 });
  connection.sqlite.exec("DELETE FROM blocklist WHERE target_type='uid'");
  expect(await review(older.id, "approve", { addToContributors: true, applyAutomatically: false, contributorRole: "协助核对" })).toMatchObject({
    appliedSummary: null, contributor: { id: "original", uid: "123", name: "原署名", role: "原角色",
      contributionNote: expect.stringContaining(`旧备注\n粉丝反馈：失效上报（${older.id}）`) },
  });
  expect(one("SELECT availability FROM stream_videos WHERE id='v'")).toEqual({ availability: "active" });
  const independent = await submit(report);
  expect(independent.id).not.toBe(older.id);
  await review(newer.id, "reject", { reviewNote: "稍后处理" });
  const all = await request("GET", `${admin}?status=rejected`, 200);
  expect(all).toMatchObject({ total: 1, statusCounts: { pending: 1, approved: 1, rejected: 1 }, items: [{ id: newer.id }] });
  const anonymousApp = createServerApp({ ...connection });
  expect((await anonymousApp.request(admin)).status).toBe(401);
  expect((await anonymousApp.request(`${admin}/${newer.id}`, { method: "DELETE" })).status).toBe(401);
});

it("leaves a failed metadata lookup pending and rechecks pending status after the network call", async () => {
  const pending = await submit({ type: "add_source", targetStreamId: "s", payload: { bvid: source } });
  setBilibiliFetcherForTest((async () => Response.json({ code: -404 })) as typeof fetch);
  await review(pending.id, "approve", {}, 404);
  expect(one(`SELECT status FROM suggestions WHERE id='${pending.id}'`)).toEqual({ status: "pending" });
  expect(one("SELECT count(*) AS n FROM admin_audit_logs")).toEqual({ n: 0 });

  let notifyStarted!: () => void;
  let deliverMetadata!: () => void;
  const started = new Promise<void>(resolve => { notifyStarted = resolve; });
  const metadataReady = new Promise<void>(resolve => { deliverMetadata = resolve; });
  setBilibiliFetcherForTest((async () => {
    notifyStarted();
    await metadataReady;
    return Response.json({ code: 0, data: { title: "较晚的元数据", owner: { name: "测试", mid: 99 } } });
  }) as typeof fetch);
  const approving = review(pending.id, "approve", {}, 409);
  await started;
  try {
    await review(pending.id, "reject", { reviewNote: "管理员先驳回" });
  } finally {
    deliverMetadata();
    await approving;
  }
  expect(one(`SELECT id FROM stream_videos WHERE bvid='${source}'`)).toBeNull();
  expect(one("SELECT action FROM admin_audit_logs")).toEqual({ action: "suggestion.reject" });
});

it("requires Turnstile when arithmetic fallback is disabled, even with a valid math answer", async () => {
  const ip = "192.0.2.91";
  const math = answerChallenge(await request("GET", `${base}/challenge`, 200, undefined, ip));
  app = createServerApp({ ...connection, env: { ...env, SUGGESTION_ALLOW_MATH_FALLBACK: undefined } });
  const challenge = { turnstileSiteKey: "test-site-key", mathChallenge: null };
  expect(await request("GET", `${base}/challenge`, 200, undefined, ip)).toEqual(challenge);
  await submit(feedback, 201, ip);
  expect(await submit({ ...feedback, ...math }, 403, ip)).toMatchObject({ code: "CHALLENGE_REQUIRED", challenge });
  setSuggestionTurnstileVerifierForTest(async (token, secret, remoteIp) => {
    return token === "valid" && secret === env.TURNSTILE_SECRET_KEY && remoteIp === ip;
  });
  await submit({ ...feedback, ...math, turnstileToken: "wrong" }, 403, ip);
  await submit({ ...feedback, turnstileToken: "valid" }, 201, ip);
});

it("uses peer IP when proxy headers are unavailable or untrusted", async () => {
  async function send(peerIp: string, trustProxy: boolean, forwarded?: string) {
    return app.request(base, {
      method: "POST",
      headers: forwarded ? { "X-Forwarded-For": forwarded } : undefined,
      body: JSON.stringify(feedback),
    }, { peerIp, TRUST_PROXY: String(trustProxy) });
  }
  expect((await send("::ffff:192.0.2.1", false, "203.0.113.1")).status).toBe(201);
  expect((await send("192.0.2.1", false, "203.0.113.2")).status).toBe(403);
  expect((await send("192.0.2.2", true)).status).toBe(201);
  expect((await send("192.0.2.2", true, "203.0.113.2, 192.0.2.2")).status).toBe(201);
  expect(connection.sqlite.prepare("SELECT ip_hash FROM suggestions").all()).toEqual(
    expect.arrayContaining(["192.0.2.1", "192.0.2.2", "203.0.113.2"].map(ip => ({ ip_hash: hashClientIp(ip, env) }))),
  );
});

it("fails closed on all public routes when either production key is missing", async () => {
  const unavailable = { ok: false, error: "反馈服务密钥未配置，暂不可用" };
  for (const keys of [{ IP_HASH_SALT: env.IP_HASH_SALT }, { SUGGESTION_RECEIPT_SECRET: env.SUGGESTION_RECEIPT_SECRET }, { SESSION_SECRET: "too-short" }]) {
    app = createServerApp({ ...connection, env: { ...keys, NODE_ENV: "production" } });
    expect(await request("GET", `${base}/challenge`, 503)).toEqual(unavailable);
    expect(await submit(feedback, 503)).toEqual(unavailable);
    expect(await request("POST", `${base}/receipts`, 503, { items: [] })).toEqual(unavailable);
  }
  expect(one("SELECT count(*) AS n FROM suggestions")).toEqual({ n: 0 });
  app = createServerApp({ ...connection, env: { NODE_ENV: "production", SESSION_SECRET: "production-test-session-key" } });
  await request("GET", `${base}/challenge`, 200);
  const item = await submit(feedback);
  expect((await request("POST", `${base}/receipts`, 200, { items: [{ id: item.id, receiptToken: item.receiptToken }] })).items)
    .toMatchObject([{ id: item.id }]);
});

it("restricts public targets and source matching to published streams and redacts private receipts", async () => {
  connection.sqlite.exec(`
    INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_name,created_at,updated_at)
      VALUES ('draft-video','draft','${recording}','草稿录播','上传者','z','z');
    INSERT INTO clips(id,stream_id,work_id,bvid,title,uploader_name,created_at,updated_at)
      VALUES ('draft-clip','draft','w','${source}','草稿切片','上传者','z','z');
  `);
  const selected = await submit({ ...report, targetStreamId: undefined, targetWorkId: "w" });
  expect(await request("GET", admin, 200)).toMatchObject({ items: [{ id: selected.id, payload: { targetSourceId: "v" } }] });
  const withStream = await submit({ type: "correction", targetStreamId: "s", payload: { suggestedValue: "更正标题" } });
  for (const status of ["draft", "archived"]) {
    connection.sqlite.prepare("UPDATE streams SET status=?, title='不公开场次', stream_date='2026-02-02' WHERE id='s'").run(status);
    expect(await submit(report, 400)).toMatchObject({ error: "关联的场次不存在或未发布" });
    const { items } = await request("POST", `${base}/receipts`, 200, { items: [{ id: withStream.id, receiptToken: withStream.receiptToken }] });
    expect(items[0].contextLabel).toBe("关联场次（暂未公开）");
    expect(JSON.stringify(items)).not.toMatch(/不公开场次|2026-02-02/);
  }
  await submit({ ...report, targetStreamId: undefined, targetWorkId: "w" }, 400);
  await submit({ type: "report_broken", targetWorkId: "w", payload: { targetKind: "clip", bvid: source } }, 400);
  const pending = await submit({ type: "add_source", targetWorkId: "w", payload: { targetKind: "clip", bvid: source } });
  await review(pending.id, "approve", {}, 409);
});

it("locks broken reports to their source row and refuses to retarget after deletion", async () => {
  connection.sqlite.exec(`
    UPDATE streams SET status='published' WHERE id='draft';
    INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_name,created_at,updated_at)
      VALUES ('second-video','draft','${recording}','另一个录播','上传者','t','t');
  `);
  const first = await submit(report);
  const second = await submit({ ...report, targetStreamId: "draft" });
  expect(first.id).not.toBe(second.id);
  const clipReport = await submit({ type: "report_broken", targetStreamId: "s", targetWorkId: "w", payload: { targetKind: "clip", bvid: clip } });
  expect(one(`SELECT dedupe_key FROM suggestions WHERE id='${first.id}'`)).toEqual({ dedupe_key: "report_broken:stream_video:v" });
  connection.sqlite.exec("DELETE FROM streams WHERE id='s'");
  for (const item of [first, clipReport]) {
    expect(await review(item.id, "approve", {}, 409)).toMatchObject({ error: "原视频记录已不存在或已被标记失效" });
  }
  expect(one("SELECT availability FROM stream_videos WHERE id='second-video'")).toEqual({ availability: "active" });
  expect(one("SELECT availability FROM clips WHERE id='c'")).toEqual({ availability: "active" });
  await review(second.id, "approve");
  expect(one("SELECT availability FROM stream_videos WHERE id='second-video'")).toEqual({ availability: "broken" });
});

it("keeps legacy broken reports reviewable without guessing a source row", async () => {
  const item = await submit(report);
  connection.sqlite.prepare("UPDATE suggestions SET payload_json=? WHERE id=?").run(JSON.stringify(report.payload), item.id);
  expect(await review(item.id, "approve", {}, 409)).toMatchObject({ error: "原视频记录已不存在或已被标记失效" });
  await review(item.id, "approve", { applyAutomatically: false });
  expect(one("SELECT availability FROM stream_videos WHERE id='v'")).toEqual({ availability: "active" });
});

it("deduplicates new sources only for the same type and complete target", async () => {
  const input = { type: "add_source", targetStreamId: "s", targetWorkId: "w", payload: { bvid: source } };
  const first = await submit(input);
  const clipSource = await submit({ ...input, payload: { ...input.payload, targetKind: "clip" } });
  const gameSource = await submit({ ...input, targetWorkId: "g" });
  expect(new Set([first.id, clipSource.id, gameSource.id]).size).toBe(3);
  expect(await submit({ ...input, payload: { ...input.payload, targetKind: "stream_video" } }, 200)).toMatchObject({ id: first.id });
  expect(one(`SELECT dedupe_key FROM suggestions WHERE id='${first.id}'`)).toEqual({ dedupe_key: `add_source:stream_video:s:w:${source}` });
});

it("paginates the filtered inbox and returns independent authenticated counts", async () => {
  const first = await submit(report);
  await submit(report, 200);
  const second = await submit(feedback);
  const rejected = await submit({ ...feedback, payload: { ...feedback.payload, summary: "另一条反馈" } });
  await review(rejected.id, "reject");
  const counts = { pending: 2, rejected: 1, approved: 0 };
  expect(await request("GET", admin, 200)).toMatchObject({ page: 1, pageSize: 25, total: 3, statusCounts: counts });
  expect(await request("GET", `${admin}?status=pending&pageSize=1`, 200)).toMatchObject({
    page: 1, pageSize: 1, total: 2, statusCounts: counts, items: [{ id: first.id }],
  });
  expect(await request("GET", `${admin}?status=pending&pageSize=1&page=2`, 200)).toMatchObject({
    page: 2, pageSize: 1, total: 2, statusCounts: counts, items: [{ id: second.id }],
  });
  expect(await request("GET", `${admin}?type=site_feedback&status=rejected&page=2&pageSize=1`, 200)).toMatchObject({
    total: 1, statusCounts: { pending: 1, rejected: 1, approved: 0 }, items: [],
  });
  for (const query of ["page=0", "page=1.2", "pageSize=0", "pageSize=101"]) await request("GET", `${admin}?${query}`, 400);
  expect(await request("GET", `${admin}/counts?type=site_feedback&status=rejected`, 200)).toEqual({ ok: true, statusCounts: counts });
  expect((await createServerApp({ ...connection }).request(`${admin}/counts`)).status).toBe(401);
});
