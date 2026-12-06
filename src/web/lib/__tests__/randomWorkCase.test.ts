import { describe, expect, it } from "bun:test";
import type { PublicWorkSummaryDto, WorkCategory } from "@/shared/types";
import {
  buildCaseRollPlan,
  createCaseSoundEngine,
  easeOutCaseSpin,
  filterCaseCandidates,
} from "@/web/lib/randomWorkCase";

function makeWork(
  id: string,
  category: WorkCategory = "anime",
  activeVideoStreamCount = 1,
  isCommentary = false,
): PublicWorkSummaryDto {
  return {
    id,
    slug: `work-${id}`,
    category,
    isCommentary,
    title: `Work ${id}`,
    aliases: [],
    status: "in_progress",
    currentEpisode: category === "game" ? null : 1,
    totalEpisodes: category === "game" ? null : 12,
    progressSummary: category === "game" ? "主线推进中" : null,
    externalRef: null,
    coverUrl: null,
    posterUrl: null,
    streamCount: Math.max(1, activeVideoStreamCount),
    activeVideoStreamCount,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    firstStreamDate: "2026-01-01",
    latestStreamDate: "2026-01-02",
    clipCount: 0,
  };
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("filterCaseCandidates", () => {
  const works: PublicWorkSummaryDto[] = [
    makeWork("anime-active", "anime", 2),
    makeWork("movie-commentary", "movie", 1, true),
    makeWork("movie-inactive", "movie", 0),
    makeWork("series-active", "series", 1),
    makeWork("game-active", "game", 3),
    makeWork("game-inactive", "game", 0),
  ];

  it("按域过滤 all / watch / game", () => {
    expect(
      filterCaseCandidates(works, { domain: "all" }).map((w) => w.id),
    ).toEqual([
      "anime-active",
      "movie-commentary",
      "movie-inactive",
      "series-active",
      "game-active",
      "game-inactive",
    ]);

    expect(
      filterCaseCandidates(works, { domain: "watch" }).map((w) => w.id),
    ).toEqual([
      "anime-active",
      "movie-commentary",
      "movie-inactive",
      "series-active",
    ]);

    expect(
      filterCaseCandidates(works, { domain: "game" }).map((w) => w.id),
    ).toEqual(["game-active", "game-inactive"]);
  });

  it("启用 onlyActiveVideo 时仅保留 activeVideoStreamCount > 0 的作品", () => {
    expect(
      filterCaseCandidates(works, {
        domain: "all",
        onlyActiveVideo: true,
      }).map((w) => w.id),
    ).toEqual([
      "anime-active",
      "movie-commentary",
      "series-active",
      "game-active",
    ]);

    expect(
      filterCaseCandidates(works, {
        domain: "watch",
        onlyActiveVideo: true,
      }).map((w) => w.id),
    ).toEqual(["anime-active", "movie-commentary", "series-active"]);

    expect(
      filterCaseCandidates(works, {
        domain: "game",
        onlyActiveVideo: true,
      }).map((w) => w.id),
    ).toEqual(["game-active"]);
  });

  it("启用 excludeCommentary 时过滤掉解说作品", () => {
    expect(
      filterCaseCandidates(works, {
        domain: "all",
        excludeCommentary: true,
      }).map((w) => w.id),
    ).toEqual([
      "anime-active",
      "movie-inactive",
      "series-active",
      "game-active",
      "game-inactive",
    ]);

    expect(
      filterCaseCandidates(works, {
        domain: "watch",
        onlyActiveVideo: true,
        excludeCommentary: true,
      }).map((w) => w.id),
    ).toEqual(["anime-active", "series-active"]);
  });
});

describe("buildCaseRollPlan", () => {
  it("候选为空时返回 null", () => {
    expect(buildCaseRollPlan([])).toBeNull();
  });

  it("单元素候选时正常生成完整轨道并将该元素置于 winnerIndex", () => {
    const only = makeWork("solo");
    const plan = buildCaseRollPlan([only], {
      totalSlots: 20,
      winnerIndex: 14,
      excludeWorkId: "solo",
      rng: () => 0.5,
    });

    expect(plan).not.toBeNull();
    expect(plan!.items).toHaveLength(20);
    expect(plan!.winnerIndex).toBe(14);
    expect(plan!.winner.id).toBe("solo");
    expect(plan!.items[14]!.work.id).toBe("solo");
    expect(plan!.items[14]!.isWinner).toBe(true);
    expect(plan!.items.filter((item) => item.isWinner)).toHaveLength(1);
    expect(plan!.offsetRatio).toBeGreaterThanOrEqual(-0.34);
    expect(plan!.offsetRatio).toBeLessThanOrEqual(0.34);
  });

  it("多元素候选时避免相邻重复（含两元素边界）并正确标记中奖槽位", () => {
    const twoWorks = [makeWork("a"), makeWork("b")];
    const twoPlan = buildCaseRollPlan(twoWorks, {
      totalSlots: 46,
      winnerIndex: 38,
      rng: createSeededRng(42),
    });

    expect(twoPlan).not.toBeNull();
    expect(twoPlan!.items).toHaveLength(46);
    expect(twoPlan!.items[38]!.isWinner).toBe(true);
    expect(twoPlan!.items[38]!.work.id).toBe(twoPlan!.winner.id);

    for (let i = 1; i < twoPlan!.items.length; i += 1) {
      expect(twoPlan!.items[i]!.work.id).not.toBe(
        twoPlan!.items[i - 1]!.work.id,
      );
    }

    const manyWorks = [
      makeWork("w1"),
      makeWork("w2"),
      makeWork("w3"),
      makeWork("w4"),
      makeWork("w5"),
    ];
    const manyPlan = buildCaseRollPlan(manyWorks, {
      rng: createSeededRng(1337),
    });

    expect(manyPlan).not.toBeNull();
    expect(manyPlan!.items).toHaveLength(46);
    expect(manyPlan!.winnerIndex).toBe(38);
    expect(manyPlan!.items[38]!.work.id).toBe(manyPlan!.winner.id);
    for (let i = 1; i < manyPlan!.items.length; i += 1) {
      expect(manyPlan!.items[i]!.work.id).not.toBe(
        manyPlan!.items[i - 1]!.work.id,
      );
    }
  });

  it("候选 > 1 时避免连续抽中 excludeWorkId", () => {
    const candidates = [makeWork("w1"), makeWork("w2"), makeWork("w3")];
    for (let seed = 1; seed <= 25; seed += 1) {
      const plan = buildCaseRollPlan(candidates, {
        excludeWorkId: "w2",
        rng: createSeededRng(seed),
      });
      expect(plan).not.toBeNull();
      expect(plan!.winner.id).not.toBe("w2");
      expect(plan!.items[plan!.winnerIndex]!.work.id).toBe(plan!.winner.id);
    }
  });

  it("offsetRatio 始终保持在 [-0.34, 0.34] 之间", () => {
    const candidates = [makeWork("w1"), makeWork("w2")];

    const minPlan = buildCaseRollPlan(candidates, { rng: () => 0 });
    const maxPlan = buildCaseRollPlan(candidates, { rng: () => 1 });
    const midPlan = buildCaseRollPlan(candidates, { rng: () => 0.5 });

    expect(minPlan!.offsetRatio).toBeCloseTo(-0.34, 6);
    expect(maxPlan!.offsetRatio).toBeCloseTo(0.34, 6);
    expect(midPlan!.offsetRatio).toBeCloseTo(0, 6);

    const rng = createSeededRng(2026);
    for (let i = 0; i < 30; i += 1) {
      const plan = buildCaseRollPlan(candidates, { rng });
      expect(plan!.offsetRatio).toBeGreaterThanOrEqual(-0.34);
      expect(plan!.offsetRatio).toBeLessThanOrEqual(0.34);
    }
  });
});

describe("easeOutCaseSpin", () => {
  it("边界值正确收敛到 [0, 1]", () => {
    expect(easeOutCaseSpin(-0.5)).toBe(0);
    expect(easeOutCaseSpin(0)).toBe(0);
    expect(easeOutCaseSpin(1)).toBe(1);
    expect(easeOutCaseSpin(1.5)).toBe(1);
    expect(easeOutCaseSpin(Number.NaN)).toBe(0);
  });

  it("在 [0, 1] 上严格单调递增且呈前快后慢特征", () => {
    const samples = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map(easeOutCaseSpin);
    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i]!).toBeGreaterThan(samples[i - 1]!);
    }
    // ease-out 曲线在 t=0.5 时应显著大于 0.5
    expect(easeOutCaseSpin(0.5)).toBeGreaterThan(0.9);
  });
});

describe("createCaseSoundEngine", () => {
  it("在无 AudioContext 的运行环境中静默降级不抛错", () => {
    const engine = createCaseSoundEngine();
    expect(() => engine.unlock()).not.toThrow();
    expect(() => engine.playTick(0.25)).not.toThrow();
    expect(() => engine.playReveal()).not.toThrow();
    expect(() => engine.dispose()).not.toThrow();
  });
});
