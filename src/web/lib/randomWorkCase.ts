import type { PublicWorkSummaryDto } from "@/shared/types";

export type CaseDomainFilter = "all" | "watch" | "game";

export interface CaseReelItem {
  slotIndex: number;
  work: PublicWorkSummaryDto;
  isWinner: boolean;
}

export interface CaseRollPlan {
  items: CaseReelItem[];
  winnerIndex: number;
  winner: PublicWorkSummaryDto;
  offsetRatio: number;
}

export interface CaseSoundEngine {
  unlock(): void;
  playTick(progress: number): void;
  playReveal(): void;
  dispose(): void;
}

export interface FilterCaseCandidatesOptions {
  domain: CaseDomainFilter;
  onlyActiveVideo?: boolean;
  excludeCommentary?: boolean;
}

export interface BuildCaseRollPlanOptions {
  totalSlots?: number;
  winnerIndex?: number;
  excludeWorkId?: string | null;
  rng?: () => number;
}

const MAX_OFFSET_RATIO = 0.34;
const SPIN_EASE_EXPONENT = 4.2;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function pickRandomIndex(length: number, rng: () => number): number {
  if (length <= 1) return 0;
  const raw = rng();
  const unit = clampUnit(raw);
  const safeUnit = unit >= 1 ? 1 - Number.EPSILON : unit;
  return Math.min(length - 1, Math.max(0, Math.floor(safeUnit * length)));
}

function pickRandomCandidate(
  pool: readonly PublicWorkSummaryDto[],
  rng: () => number,
): PublicWorkSummaryDto {
  return pool[pickRandomIndex(pool.length, rng)]!;
}

export function filterCaseCandidates(
  works: readonly PublicWorkSummaryDto[],
  options: FilterCaseCandidatesOptions,
): PublicWorkSummaryDto[] {
  const {
    domain,
    onlyActiveVideo = false,
    excludeCommentary = false,
  } = options;

  return works.filter((work) => {
    if (domain === "watch" && work.category === "game") {
      return false;
    }
    if (domain === "game" && work.category !== "game") {
      return false;
    }
    if (onlyActiveVideo && work.activeVideoStreamCount <= 0) {
      return false;
    }
    if (excludeCommentary && work.isCommentary) {
      return false;
    }
    return true;
  });
}

export function buildCaseRollPlan(
  candidates: readonly PublicWorkSummaryDto[],
  options: BuildCaseRollPlanOptions = {},
): CaseRollPlan | null {
  if (candidates.length === 0) {
    return null;
  }

  const {
    totalSlots = 46,
    winnerIndex = 38,
    excludeWorkId = null,
    rng = Math.random,
  } = options;

  const safeTotalSlots = Math.max(1, Math.floor(totalSlots));
  const safeWinnerIndex = Math.min(
    Math.max(0, Math.floor(winnerIndex)),
    safeTotalSlots - 1,
  );

  const winnerPool =
    candidates.length > 1 && excludeWorkId
      ? candidates.filter((work) => work.id !== excludeWorkId)
      : candidates;
  const effectiveWinnerPool = winnerPool.length > 0 ? winnerPool : candidates;
  const winner = pickRandomCandidate(effectiveWinnerPool, rng);

  const slots = new Array<PublicWorkSummaryDto>(safeTotalSlots);
  slots[safeWinnerIndex] = winner;

  const pickDifferentFrom = (neighborId: string): PublicWorkSummaryDto => {
    if (candidates.length <= 1) {
      return candidates[0]!;
    }
    const pool = candidates.filter((work) => work.id !== neighborId);
    return pickRandomCandidate(pool.length > 0 ? pool : candidates, rng);
  };

  for (let i = safeWinnerIndex + 1; i < safeTotalSlots; i += 1) {
    slots[i] = pickDifferentFrom(slots[i - 1]!.id);
  }

  for (let i = safeWinnerIndex - 1; i >= 0; i -= 1) {
    slots[i] = pickDifferentFrom(slots[i + 1]!.id);
  }

  const items: CaseReelItem[] = slots.map((work, slotIndex) => ({
    slotIndex,
    work,
    isWinner: slotIndex === safeWinnerIndex,
  }));

  const rawOffset = (clampUnit(rng()) * 2 - 1) * MAX_OFFSET_RATIO;
  const offsetRatio = Math.max(
    -MAX_OFFSET_RATIO,
    Math.min(MAX_OFFSET_RATIO, rawOffset),
  );

  return {
    items,
    winnerIndex: safeWinnerIndex,
    winner,
    offsetRatio,
  };
}

export function easeOutCaseSpin(t: number): number {
  const clamped = clampUnit(t);
  return 1 - Math.pow(1 - clamped, SPIN_EASE_EXPONENT);
}

type AudioContextConstructor = new () => AudioContext;

function resolveAudioContextCtor(): AudioContextConstructor | null {
  try {
    const scope = globalThis as unknown as {
      AudioContext?: AudioContextConstructor;
      webkitAudioContext?: AudioContextConstructor;
    };
    return scope.AudioContext ?? scope.webkitAudioContext ?? null;
  } catch {
    return null;
  }
}

export function createCaseSoundEngine(): CaseSoundEngine {
  let ctx: AudioContext | null = null;
  let disposed = false;

  const ensureContext = (): AudioContext | null => {
    if (disposed) return null;
    if (ctx) return ctx;
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      return ctx;
    } catch {
      ctx = null;
      return null;
    }
  };

  const unlock = (): void => {
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    try {
      if (audioCtx.state === "suspended") {
        void audioCtx.resume().catch(() => {});
      }
    } catch {
      // 静默降级
    }
  };

  const playTick = (progress: number): void => {
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    try {
      if (audioCtx.state === "suspended") {
        void audioCtx.resume().catch(() => {});
      }
      const p = clampUnit(progress);
      const now = audioCtx.currentTime;

      const osc = audioCtx.createOscillator();
      const filter = audioCtx.createBiquadFilter();
      const gain = audioCtx.createGain();

      // 机械拨片：前段清脆轻快，临近停稳时音高略沉更有顿挫感
      const startFreq = 1280 - p * 360;
      const endFreq = 340 - p * 90;
      const peakGain = 0.055 + p * 0.03;

      osc.type = "triangle";
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.022);

      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1450 - p * 350, now);
      filter.Q.setValueAtTime(1.6, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peakGain, now + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(audioCtx.destination);

      osc.start(now);
      osc.stop(now + 0.03);
    } catch {
      // 静默降级
    }
  };

  const playReveal = (): void => {
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    try {
      if (audioCtx.state === "suspended") {
        void audioCtx.resume().catch(() => {});
      }
      const now = audioCtx.currentTime;
      const notes = [
        { freq: 523.25, delay: 0, duration: 0.24, peak: 0.065 },
        { freq: 659.25, delay: 0.065, duration: 0.3, peak: 0.07 },
      ] as const;

      for (const note of notes) {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const startAt = now + note.delay;

        osc.type = "sine";
        osc.frequency.setValueAtTime(note.freq, startAt);

        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.linearRampToValueAtTime(note.peak, startAt + 0.015);
        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          startAt + note.duration,
        );

        osc.connect(gain);
        gain.connect(audioCtx.destination);

        osc.start(startAt);
        osc.stop(startAt + note.duration + 0.02);
      }
    } catch {
      // 静默降级
    }
  };

  const dispose = (): void => {
    disposed = true;
    if (!ctx) return;
    const current = ctx;
    ctx = null;
    try {
      if (current.state !== "closed") {
        void current.close().catch(() => {});
      }
    } catch {
      // 静默降级
    }
  };

  return {
    unlock,
    playTick,
    playReveal,
    dispose,
  };
}
