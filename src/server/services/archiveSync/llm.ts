import { z } from "zod";
import { WORK_CATEGORY_VALUES, type VideoSourcePage, type WorkCategory } from "../../../shared/types";
import { DEFAULT_LLM_MAX_TOKENS_PER_RUN } from "./config";
import type { LlmUsageStats } from "./types";

export const CLIP_JUDGE_BATCH_SIZE = 8;

const category = z.enum(WORK_CATEGORY_VALUES);
const anchor = z.object({
  level: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  page: z.number().int().positive().optional(),
  startSec: z.number().nonnegative().optional(),
});
const analysis = z.object({
  quickTags: z.array(z.string()),
  matchedWorks: z.array(
    z.object({
      workId: z.string(),
      episodeEnd: z.number().int().positive().nullable(),
      progressNote: z.string().nullable(),
      confidence: z.number().min(0).max(1),
    }),
  ),
  newWorks: z.array(
    z.object({
      candidateTitle: z.string(),
      category,
      isCommentary: z.boolean().default(false),
      seasonHint: z.string().nullable(),
      episodeEnd: z.number().int().positive().nullable(),
      progressNote: z.string().nullable(),
      evidence: z.string(),
    }),
  ),
  videoAnchors: z.record(z.string(), z.record(z.string(), anchor)),
  summary: z.string(),
});
const judge = z.object({
  results: z.array(
    z.object({
      bvid: z.string(),
      isGenuineStreamClip: z.boolean(),
      rejectReason: z.string().nullable(),
      aiQualityScore: z.number(),
      workId: z.string().nullable(),
      streamId: z.string().nullable(),
      reason: z.string(),
    }),
  ),
});

export type StreamAnalysisResult = z.infer<typeof analysis>;
export type ClipBatchJudgeItem = z.infer<typeof judge>["results"][number];

export class LlmBudgetExceededError extends Error {
  constructor(detail?: string) {
    super(detail ? `LLM token budget exceeded: ${detail}` : "LLM token budget exceeded");
    this.name = "LlmBudgetExceededError";
  }
}

type StreamWorkContext = {
  id: string;
  title: string;
  category: WorkCategory;
  status: string;
  isCommentary: boolean;
  aliases: string[];
  currentEpisode: number | null;
};

type StreamInput = {
  session: {
    externalLiveId: string;
    streamDate: string;
    startTime: string;
    durationSec: number;
    title: string;
    titleHistory: Array<{ title: string; area: string | null; at: number }>;
  };
  videos: Array<{ bvid: string; title: string; desc: string; pages: VideoSourcePage[]; chapterNotesRaw?: string | null }>;
  works: StreamWorkContext[];
  quickTagVocab: string[];
  publishedAnchorsOnly?: { existingWorkIds: string[] };
};

type ClipInput = {
  streamerName: string;
  clips: Array<{
    bvid: string;
    title: string;
    desc: string;
    tags: string[];
    durationSec: number;
    pubDate: string;
    uploaderName: string;
    isTrackedClipper: boolean;
  }>;
  works: Array<{ id: string; title: string; aliases: string[]; category: WorkCategory; isCommentary?: boolean }>;
  recentStreams: Array<{ id: string; streamDate: string; title: string; startTime?: string }>;
};

export class OpenAiLlmClient {
  private usage: LlmUsageStats = { requests: 0, promptTokens: 0, completionTokens: 0 };
  private failures = 0;

  constructor(
    private readonly options: {
      baseUrl: string;
      apiKey: string;
      model: string;
      timeoutMs?: number;
      maxTokensPerRun?: number;
      fetchImpl?: typeof fetch;
    },
  ) {}

  isConfigured(): boolean {
    return Boolean(this.options.baseUrl && this.options.apiKey);
  }

  getUsage(): LlmUsageStats {
    return { ...this.usage };
  }

  isBudgetExceeded(): boolean {
    return this.usage.promptTokens + this.usage.completionTokens >= (this.options.maxTokensPerRun ?? DEFAULT_LLM_MAX_TOKENS_PER_RUN);
  }

  getConsecutiveFailures(): number {
    return this.failures;
  }

  private async request<T>(prompt: string, schema: z.ZodType<T>): Promise<T> {
    let truncationMessage: string | undefined;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (this.isBudgetExceeded()) throw new LlmBudgetExceededError(truncationMessage);
        const requestPrompt = prompt + (attempt ? "\n上次输出无效，请修正并严格按要求输出 JSON。" : "");
        const remaining = (this.options.maxTokensPerRun ?? DEFAULT_LLM_MAX_TOKENS_PER_RUN) - this.usage.promptTokens - this.usage.completionTokens;
        this.usage.requests++;
        const response = await (this.options.fetchImpl ?? fetch)(`${this.options.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.options.apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            model: this.options.model,
            response_format: { type: "json_object" },
            temperature: 0.1,
            ...(Number.isFinite(remaining) ? { max_tokens: Math.max(256, Math.min(8192, remaining)) } : {}),
            messages: [{ role: "user", content: requestPrompt }],
          }),
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 45_000),
        });
        if (!response.ok) throw new Error(`LLM HTTP ${response.status}: ${(await response.text()).slice(0, 500)}`);
        const data = (await response.json()) as {
          usage?: { prompt_tokens?: number; completion_tokens?: number };
          choices?: Array<{ message?: { content?: string }; finish_reason?: string | null }>;
        };
        const choice = data.choices?.[0];
        const content = choice?.message?.content;
        this.usage.promptTokens += data.usage?.prompt_tokens ?? Math.ceil(requestPrompt.length / 3);
        this.usage.completionTokens += data.usage?.completion_tokens ?? Math.ceil((typeof content === "string" ? content.length : 0) / 3);
        try {
          if (typeof content !== "string") throw new Error("Missing LLM content");
          const result = schema.parse(
            JSON.parse(content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")),
          );
          this.failures = 0;
          return result;
        } catch (error) {
          if (choice?.finish_reason === "length" && (error instanceof SyntaxError || typeof content !== "string")) {
            truncationMessage = "LLM response truncated (finish_reason=length)";
          }
          if (attempt === 1) throw error;
        }
      }
      throw new Error("LLM response invalid");
    } catch (error) {
      if (error instanceof LlmBudgetExceededError) throw error;
      this.failures++;
      if (truncationMessage) throw new Error(`${truncationMessage}: ${String(error)}`, { cause: error });
      throw error;
    }
  }

  async analyzeStream(input: StreamInput): Promise<StreamAnalysisResult> {
    const payload = {
      ...input,
      works: input.works.map(w => ({
        id: w.id,
        title: w.title,
        category: w.category,
        status: w.status,
        isCommentary: w.isCommentary,
        ...(w.aliases.length ? { aliases: w.aliases } : {}),
        ...(w.currentEpisode != null ? { currentEpisode: w.currentEpisode } : {}),
      })),
      videos: input.videos.map(v => ({
        ...v,
        desc: v.desc.slice(0, 600),
        chapterNotesRaw: v.chapterNotesRaw?.slice(0, 4000) ?? v.chapterNotesRaw,
      })),
    };
    const prompt = `分析直播并返回 JSON：{quickTags:string[],matchedWorks:[{workId,episodeEnd:number|null,progressNote:string|null,confidence:number}],newWorks:[{candidateTitle,category,isCommentary:boolean,seasonHint:string|null,episodeEnd:number|null,progressNote:string|null,evidence}],videoAnchors:{BV:{workId:{level:0|1|2|3|4,page?:number,startSec?:number}}},summary:string}。影音域（anime/movie/series/video_series/other）status 仅允许 in_progress（正在看）、completed（已看完）、paused（已搁置）；游戏域（game）status 仅允许 in_progress（游玩中）、completed（已通关）、recurring（常驻）、paused（已搁置）。严禁生成或传递废弃状态 completed_offline、tried、dropped，以及非游戏域的 recurring；私下补完/通关统一归 completed，试玩/弃坑统一归 paused；newWorks 新建作品默认写入 in_progress。video_series 用于连载或系列视频，例如 UP 主的系列视频。isCommentary 与分类独立：直播观看影视或动画的解说、速看、导览类视频时设为 true，观看原片及其他情况设为 false，游戏恒为 false。复用已有作品时须匹配 isCommentary，分别记录原片与解说。若库内已有同系列且 isCommentary 相同且 status === 'in_progress' 的影音作品，除非标题/分P/课代表明确写明新季数或剧场版，否则必须复用已有 workId，禁止新建。${input.publishedAnchorsOnly ? "只针对 existingWorkIds 计算 videoAnchors，newWorks 恒为空。" : ""}\n输入：${JSON.stringify(payload)}`;
    const result = await this.request(prompt, analysis);
    result.quickTags = result.quickTags.filter(tag => input.quickTagVocab.includes(tag));
    const games = new Set(input.works.filter(w => w.category === "game").map(w => w.id));
    for (const work of result.matchedWorks) if (games.has(work.workId)) work.episodeEnd = null;
    for (const work of result.newWorks) {
      if (work.category !== "game") continue;
      work.episodeEnd = null;
      work.isCommentary = false;
    }
    if (input.publishedAnchorsOnly) {
      result.newWorks = [];
      const allowed = new Set(input.publishedAnchorsOnly.existingWorkIds);
      for (const anchors of Object.values(result.videoAnchors)) {
        for (const id of Object.keys(anchors)) if (!allowed.has(id)) delete anchors[id];
      }
    }
    return result;
  }

  async judgeClipsBatch(input: ClipInput): Promise<ClipBatchJudgeItem[]> {
    const results: ClipBatchJudgeItem[] = [];
    const works = input.works.map(w => ({
      id: w.id,
      title: w.title,
      category: w.category,
      ...(w.isCommentary ? { isCommentary: true } : {}),
      ...(w.aliases.length ? { aliases: w.aliases } : {}),
    }));
    const recentStreams = [...input.recentStreams]
      .sort((a, b) => b.streamDate.localeCompare(a.streamDate) || (b.startTime ?? "").localeCompare(a.startTime ?? ""))
      .slice(0, 30)
      .map(({ id, streamDate, title }) => ({ id, streamDate, title }));
    const workIds = new Set(input.works.map(w => w.id));
    const streamIds = new Set(input.recentStreams.map(s => s.id));
    for (let i = 0; i < input.clips.length; i += CLIP_JUDGE_BATCH_SIZE) {
      const batch = {
        streamerName: input.streamerName,
        works,
        recentStreams,
        clips: input.clips.slice(i, i + CLIP_JUDGE_BATCH_SIZE).map(c => ({ ...c, desc: c.desc.slice(0, 200) })),
      };
      const data = await this.request(
        `判断是否真实直播切片，返回 JSON {results:[{bvid,isGenuineStreamClip:boolean,rejectReason:string|null,aiQualityScore:number,workId:string|null,streamId:string|null,reason:string}]}，评分 0 到 25，仅使用已有作品及场次 ID。输入：${JSON.stringify(batch)}`,
        judge,
      );
      results.push(
        ...data.results.map(item => ({
          ...item,
          aiQualityScore: Math.max(0, Math.min(25, item.aiQualityScore)),
          workId: item.workId && workIds.has(item.workId) ? item.workId : null,
          streamId: item.streamId && streamIds.has(item.streamId) ? item.streamId : null,
        })),
      );
    }
    return results;
  }
}
