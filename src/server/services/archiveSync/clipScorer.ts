import { CLIP_SCORING_DEFAULTS, type ClipFilterConfig, type ClipScoringConfig } from "../../../shared/types";
import { extractArchiveClues } from "./matcher";
import type { ClipScoreBreakdown } from "./types";

export interface ResolvedClipFilterConfig {
  minDurationSec: number;
  maxDurationSec: number;
  minViews: number | null;
  maxPerWork: number;
  maxPerStream: number;
  excludeKeywords: string[];
  scoring: Required<ClipScoringConfig>;
}

export const DEFAULT_CLIP_FILTER_CONFIG: ResolvedClipFilterConfig = {
  minDurationSec: 20,
  maxDurationSec: 2700,
  minViews: null,
  maxPerWork: 12,
  maxPerStream: 8,
  excludeKeywords: ["MMD", "手书", "AI翻唱", "鬼畜", "描改", "模型展示", "生贺企划", "切片征集", "二创混剪"],
  scoring: { ...CLIP_SCORING_DEFAULTS },
};

export function mergeClipFilterConfig(remote?: ClipFilterConfig | null): ResolvedClipFilterConfig {
  return {
    minDurationSec: remote?.minDurationSec ?? DEFAULT_CLIP_FILTER_CONFIG.minDurationSec,
    maxDurationSec: remote?.maxDurationSec ?? DEFAULT_CLIP_FILTER_CONFIG.maxDurationSec,
    minViews: remote?.minViews ?? DEFAULT_CLIP_FILTER_CONFIG.minViews,
    maxPerWork: remote?.maxPerWork ?? DEFAULT_CLIP_FILTER_CONFIG.maxPerWork,
    maxPerStream: remote?.maxPerStream ?? DEFAULT_CLIP_FILTER_CONFIG.maxPerStream,
    excludeKeywords: [...(remote?.excludeKeywords ?? DEFAULT_CLIP_FILTER_CONFIG.excludeKeywords)],
    scoring: {
      minRuleScoreForAi: remote?.scoring?.minRuleScoreForAi ?? CLIP_SCORING_DEFAULTS.minRuleScoreForAi,
      autoPublishMinScore: remote?.scoring?.autoPublishMinScore ?? CLIP_SCORING_DEFAULTS.autoPublishMinScore,
      officialCredit: remote?.scoring?.officialCredit ?? CLIP_SCORING_DEFAULTS.officialCredit,
      trackedClipperCredit: remote?.scoring?.trackedClipperCredit ?? CLIP_SCORING_DEFAULTS.trackedClipperCredit,
      repeatUploaderCredit: remote?.scoring?.repeatUploaderCredit ?? CLIP_SCORING_DEFAULTS.repeatUploaderCredit,
      repeatUploaderMinClips: remote?.scoring?.repeatUploaderMinClips ?? CLIP_SCORING_DEFAULTS.repeatUploaderMinClips,
    },
  };
}

export interface ClipCandidateInput {
  bvid: string;
  title: string;
  desc: string;
  tags: string[];
  durationSec: number;
  pubdate: number;
  uploaderUid: string;
  uploaderName: string;
  views: number;
  like: number;
  coin: number;
  favorite: number;
  isOfficial?: boolean;
  isTrackedClipper?: boolean;
}

export function hardFilterClip(
  clip: ClipCandidateInput,
  ctx: {
    streamerName: string;
    streamerAliases?: string[];
    blocklist: { uids: Set<string>; bvids: Set<string> };
    existingClipBvids: Set<string>;
    config: ResolvedClipFilterConfig;
  },
): { pass: boolean; reason?: string } {
  if (ctx.blocklist.uids.has(clip.uploaderUid) || ctx.blocklist.bvids.has(clip.bvid)) return { pass: false, reason: "blocklist" };
  if (ctx.existingClipBvids.has(clip.bvid)) return { pass: false, reason: "existing" };
  if (!Number.isFinite(clip.durationSec) || clip.durationSec <= 0 || clip.durationSec < ctx.config.minDurationSec || clip.durationSec > ctx.config.maxDurationSec) {
    return { pass: false, reason: "duration" };
  }
  if (ctx.config.minViews !== null && clip.views < ctx.config.minViews) return { pass: false, reason: "views" };
  const content = [clip.title, ...clip.tags].join(" ").toLowerCase();
  if (ctx.config.excludeKeywords.some(k => k && content.includes(k.toLowerCase()))) return { pass: false, reason: "keyword" };
  const names = [ctx.streamerName, ...(ctx.streamerAliases ?? [])].filter(Boolean).map(n => n.toLowerCase());
  const brackets = [...clip.title.matchAll(/【([^】]+)】/g)].map(m => m[1]!.toLowerCase());
  const subject = names.some(
    n => clip.title.trimStart().toLowerCase().startsWith(`【${n}】`) || clip.title.trimStart().toLowerCase().startsWith(n),
  );
  const others = brackets.filter(b => !names.some(n => b.includes(n)));
  const vupTags = clip.tags
    .slice(0, 10)
    .filter(t => /(?:vup|虚拟主播|虚拟up主)/i.test(t) && !names.some(n => t.toLowerCase().includes(n)));
  if (!subject && (others.length >= 3 || vupTags.length >= 3)) return { pass: false, reason: "overtagging" };
  return { pass: true };
}

export interface ClipRuleBreakdown {
  uploaderCredit: number;
  popularityScore: number;
  metadataScore: number;
  ruleScore: number;
  qualifiesForAi: boolean;
  matchedWorkIds: string[];
}

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));

export function scoreClipRules(
  clip: ClipCandidateInput,
  ctx: {
    nowMs: number;
    streamerName: string;
    streamerAliases?: string[];
    works: Array<{ id: string; title: string; aliases: string[] }>;
    clipperHistoryCounts: Record<string, number>;
    config: ResolvedClipFilterConfig;
  },
): ClipRuleBreakdown {
  const cfg = ctx.config.scoring;
  const uploaderCredit = Math.max(
    0,
    clip.isOfficial ? cfg.officialCredit : 0,
    clip.isTrackedClipper ? cfg.trackedClipperCredit : 0,
    (ctx.clipperHistoryCounts[clip.uploaderUid] ?? 0) >= cfg.repeatUploaderMinClips ? cfg.repeatUploaderCredit : 0,
  );
  const age = Math.max(1, (ctx.nowMs - clip.pubdate * 1000) / 3_600_000);
  const views =
    age < 24
      ? clamp((Math.log10(Math.max(clip.views / age, 0.5)) / Math.log10(80)) * 15, 15)
      : clamp(((Math.log10(Math.max(clip.views, 1)) - 1.5) / 2.5) * 15, 15);
  const engagement = clip.views >= 50 ? clamp(((clip.like + clip.coin * 2 + clip.favorite * 2) / clip.views / 0.25) * 10, 10) : 0;
  const popularityScore = Math.round((views + engagement) * 10) / 10;
  const text = [clip.title, clip.desc, ...clip.tags].join(" ").toLowerCase();
  const matchedWorkIds = ctx.works
    .filter(w => [w.title, ...w.aliases.filter(a => a.length >= 2)].some(s => s && text.includes(s.toLowerCase())))
    .map(w => w.id);
  const prefix = [ctx.streamerName, ...(ctx.streamerAliases ?? [])].some(
    n => n && clip.title.trimStart().toLowerCase().startsWith(`【${n.toLowerCase()}】`),
  );
  const metadataScore =
    (clip.durationSec >= 45 && clip.durationSec <= 900 ? 5 : 0) +
    (prefix || extractArchiveClues(clip.title, "", clip.pubdate).explicitDate ? 5 : 0) +
    (matchedWorkIds.length ? 5 : 0);
  const ruleScore = Math.round((uploaderCredit + popularityScore + metadataScore) * 10) / 10;
  return {
    uploaderCredit,
    popularityScore,
    metadataScore,
    ruleScore,
    qualifiesForAi: ruleScore >= cfg.minRuleScoreForAi,
    matchedWorkIds,
  };
}

export interface ClipSelectionCandidate {
  clip: ClipCandidateInput;
  ruleBreakdown: ClipRuleBreakdown;
  aiResult: { isGenuineStreamClip: boolean; aiQualityScore: number; workId: string | null; streamId: string | null; reason: string };
}

export type ScoredClipSelection = ClipSelectionCandidate & { scoreBreakdown: ClipScoreBreakdown };

export function selectClipsToPublish(
  candidates: ClipSelectionCandidate[],
  config: ResolvedClipFilterConfig,
  counts: { workClipCounts?: Map<string, number>; streamClipCounts?: Map<string, number> } = {},
): { accepted: ScoredClipSelection[]; rejected: ScoredClipSelection[] } {
  const workCounts = new Map(counts.workClipCounts);
  const streamCounts = new Map(counts.streamClipCounts);
  const selectedByUploader = new Map<string, number>();
  const accepted: ScoredClipSelection[] = [];
  const rejected: ScoredClipSelection[] = [];
  const pending = candidates.map(c => {
    const { uploaderCredit, popularityScore, metadataScore, ruleScore } = c.ruleBreakdown;
    const aiQualityScore = c.aiResult.aiQualityScore;
    return {
      ...c,
      scoreBreakdown: {
        uploaderCredit,
        popularityScore,
        metadataScore,
        ruleScore,
        aiQualityScore,
        totalScore: Math.round((ruleScore + aiQualityScore) * 10) / 10,
      },
    };
  });
  const key = (kind: string, id: string, uid: string) => JSON.stringify([kind, id, uid]);
  while (pending.length) {
    const penalty = (c: ScoredClipSelection) =>
      Math.max(
        c.aiResult.workId ? (selectedByUploader.get(key("work", c.aiResult.workId, c.clip.uploaderUid)) ?? 0) : 0,
        c.aiResult.streamId ? (selectedByUploader.get(key("stream", c.aiResult.streamId, c.clip.uploaderUid)) ?? 0) : 0,
      );
    pending.sort((a, b) => b.scoreBreakdown.totalScore - penalty(b) * 2 - (a.scoreBreakdown.totalScore - penalty(a) * 2));
    const c = pending.shift()!;
    const { workId, streamId } = c.aiResult;
    if (
      !c.aiResult.isGenuineStreamClip ||
      c.scoreBreakdown.totalScore < config.scoring.autoPublishMinScore ||
      !(workId || streamId) ||
      (workId && (workCounts.get(workId) ?? 0) >= config.maxPerWork) ||
      (streamId && (streamCounts.get(streamId) ?? 0) >= config.maxPerStream)
    ) {
      rejected.push(c);
      continue;
    }
    accepted.push(c);
    for (const [kind, id, map] of [
      ["work", workId, workCounts],
      ["stream", streamId, streamCounts],
    ] as const) {
      if (id) {
        map.set(id, (map.get(id) ?? 0) + 1);
        const k = key(kind, id, c.clip.uploaderUid);
        selectedByUploader.set(k, (selectedByUploader.get(k) ?? 0) + 1);
      }
    }
  }
  return { accepted, rejected };
}
