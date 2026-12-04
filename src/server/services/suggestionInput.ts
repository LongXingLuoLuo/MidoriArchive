import { z } from "zod";
import { normalizeBvid } from "../../shared/bilibili";
import { SUGGESTION_TOPIC_VALUES, SUGGESTION_TYPE_VALUES } from "../../shared/types";

const biliHosts = new Set(["bilibili.com", "www.bilibili.com", "b23.tv", "space.bilibili.com"]);
const linkPattern = /[a-z][a-z\d+.-]*:\/\/[^\s<>"'()，。！？、）】]+|(?<![\w/])\/\/[^\s<>"'()，。！？、）】]+|(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,63}\b/gi;
function safeFreeText(value: string): boolean {
  const text = value.normalize("NFKC");
  if (/(.)\1{9,}/su.test(text) || /\b(?:javascript|data|mailto|tel):/i.test(text)) return false;
  return (text.match(linkPattern) ?? []).every(link => {
    try {
      const url = new URL(link.includes("://") ? link : link.startsWith("//") ? `https:${link}` : `https://${link}`);
      return (url.protocol === "https:" || url.protocol === "http:") &&
        !url.username && !url.password && !url.port && biliHosts.has(url.hostname);
    } catch { return false; }
  });
}

const text = (max: number, min = 1) => z.string().trim().min(min).max(max).refine(safeFreeText);
const id = z.string().trim().min(1).max(128);
const bvid = z.string().max(2048).transform(value => normalizeBvid(value)).pipe(z.string());
const targetKind = z.enum(["stream_video", "clip"]);
const commonPayload = {
  submitter: z.object({
    name: text(80).nullable().optional(),
    uid: z.string().trim().regex(/^\d{1,20}$/).nullable().optional(),
  }).strict().optional(),
  pageUrl: z.string().trim().min(1).max(2048).refine(value => {
    if (/[\u0000-\u001f\\]/.test(value)) return false;
    if (/^\/(?!\/)/.test(value)) return true;
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
    } catch { return false; }
  }).optional(),
  note: text(500).optional(),
};
const commonInput = {
  targetWorkId: id.nullable().optional(),
  targetStreamId: id.nullable().optional(),
  _hp: z.string().max(0).optional(),
  elapsedMs: z.number().min(1200).optional(),
  turnstileToken: z.string().max(2048).optional(),
  challengeToken: z.string().max(512).optional(),
  challengeAnswer: z.union([z.string().max(16), z.number()]).optional(),
};

export const suggestionSubmitSchema = z.discriminatedUnion("type", [
  z.object({ ...commonInput, type: z.literal("report_broken"),
    payload: z.object({ ...commonPayload, bvid, targetKind }).strict() }).strict(),
  z.object({ ...commonInput, type: z.literal("add_source"),
    payload: z.object({ ...commonPayload, bvid, targetKind: targetKind.optional() }).strict() }).strict(),
  z.object({ ...commonInput, type: z.literal("progress_update"), payload: z.discriminatedUnion("mode", [
    z.object({
      ...commonPayload, mode: z.literal("progress"),
      episodeEnd: z.number().int().positive().optional(), currentEpisode: z.number().int().nonnegative().optional(),
      progressSummary: text(120).optional(), progressNote: text(500).optional(),
    }).strict(),
    z.object({ ...commonPayload, mode: z.literal("chapter_notes"), bvid, timelineText: text(8000) }).strict(),
  ]) }).strict(),
  z.object({ ...commonInput, type: z.literal("correction"),
    payload: z.object({ ...commonPayload, field: text(80).optional(), suggestedValue: text(200), reason: text(500).optional() }).strict() }).strict(),
  z.object({ ...commonInput, type: z.literal("site_feedback"),
    payload: z.object({ ...commonPayload, topic: z.enum(SUGGESTION_TOPIC_VALUES), streamDate: z.iso.date().optional(),
      summary: text(200, 5) }).strict() }).strict(),
]);

export const suggestionReceiptSchema = z.object({
  items: z.array(z.object({ id, receiptToken: z.string().max(256) }).strict()).max(50),
}).strict();

export const adminSuggestionQuerySchema = z.object({
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  type: z.enum(SUGGESTION_TYPE_VALUES).optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const adminSuggestionReviewSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  reviewNote: z.string().trim().max(500).nullable().optional(),
  applyAutomatically: z.boolean().optional(),
  overwriteExisting: z.boolean().optional(),
  addToContributors: z.boolean().optional(),
  contributorRole: z.string().trim().max(80).nullable().optional(),
}).strict();
