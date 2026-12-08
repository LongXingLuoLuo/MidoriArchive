import type { VideoSourcePage } from "../../../shared/types";
import type { liveSessions } from "../../db/schema";
import type { UnmatchedArchiveRecord } from "./types";

export type LiveSessionRecord = typeof liveSessions.$inferSelect;

export function formatShanghaiDate(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

export function parseTitleHistory(raw: string | null | undefined): Array<{ title: string; area: string | null; at: number }> {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      .map(item => ({
        title: typeof item.title === "string" ? item.title : "",
        area: typeof item.area === "string" ? item.area : null,
        at: typeof item.at === "number" && Number.isFinite(item.at) ? item.at : 0,
      }))
      .filter(item => item.title.length > 0);
  } catch {
    return [];
  }
}

export function selectEligibleSessions(
  rows: LiveSessionRecord[],
  options: { nowMs: number; liveSettleDelayMs: number; minDurationSec?: number },
): LiveSessionRecord[] {
  return rows.filter(
    r =>
      r.isFinish === 1 &&
      r.stopMs !== null &&
      (r.durationSec ?? Math.round((r.stopMs - r.startMs) / 1000)) >= (options.minDurationSec ?? 300) &&
      options.nowMs - r.stopMs >= options.liveSettleDelayMs,
  );
}

function validDate(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  return y >= 2020 && y <= 2099 && date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
    ? date.toISOString().slice(0, 10)
    : null;
}

export function extractArchiveClues(
  title: string,
  desc = "",
  pubdateSec?: number,
): { explicitDate: string | null; periodHint: { label: string; approxHour: number } | null; partIndex: number; partLabel: string } {
  const text = `${title}\n${desc.split(/\r?\n/).slice(0, 2).join("\n")}`;
  let explicitDate: string | null = null;
  const full = text.match(/(?<!\d)(20\d{2})(?:年(\d{1,2})月(\d{1,2})日?|[.\-/](\d{1,2})[.\-/](\d{1,2})|(\d{2})(\d{2}))(?!\d)/);
  if (full) explicitDate = validDate(+full[1]!, +(full[2] ?? full[4] ?? full[6])!, +(full[3] ?? full[5] ?? full[7])!);
  if (!full && pubdateSec !== undefined && Number.isFinite(pubdateSec)) {
    const short = text.match(/(?<![\d./-])(\d{1,2})(?:月(\d{1,2})日?|[.](\d{1,2}))(?!\d)/);
    if (short) {
      const pub = formatShanghaiDate(pubdateSec * 1000);
      let year = +pub.slice(0, 4);
      const month = +short[1]!;
      const day = +(short[2] ?? short[3])!;
      if (+pub.slice(5, 7) === 1 && month === 12) year--;
      explicitDate = validDate(year, month, day);
    }
  }
  const period = text.match(/(\d{1,2})点场|凌晨场|深夜场|下午场|早场|午场|晚场|夜场/);
  const hours: Record<string, number> = { 早场: 9, 午场: 12, 下午场: 15, 晚场: 20, 夜场: 20, 凌晨场: 1, 深夜场: 1 };
  const hour = period ? (period[1] ? +period[1] : (hours[period[0]] ?? -1)) : -1;
  const periodHint = period && hour >= 0 && hour <= 23 ? { label: period[0], approxHour: hour } : null;
  const part = text.match(
    /(?:第\s*(\d{1,2})\s*段|(?<![a-z0-9])(?:part|p)\s*(\d{1,2})(?!\d)|[（(]\s*([一二三\d]{1,2})\s*[）)]|[【\[(（\s]([上中下])(?:[】\])）\s]|$)|([上中下])(?:篇|集|部|段|卷))/i,
  );
  const label = part?.[4] ?? part?.[5] ?? part?.[0] ?? "";
  const raw = part?.[1] ?? part?.[2] ?? part?.[3] ?? part?.[4] ?? part?.[5];
  const index = raw ? ({ 上: 1, 中: 2, 下: 3, 一: 1, 二: 2, 三: 3 }[raw] ?? Number(raw)) : 1;
  return {
    explicitDate,
    periodHint,
    partIndex: index >= 1 && index <= 99 ? index : 1,
    partLabel: index >= 1 && index <= 99 ? label.trim() : "",
  };
}

function tokens(text: string): Set<string> {
  const result = new Set<string>();
  for (const word of text.toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fff]+/g) ?? []) {
    if (/^[\u4e00-\u9fff]+$/.test(word)) {
      for (let i = 0; i < word.length - 1; i++) result.add(word.slice(i, i + 2));
    } else if (word.length > 1) {
      result.add(word);
    }
  }
  return result;
}

export function matchArchiveToSessions(
  candidate: { bvid: string; title: string; desc?: string; uploaderName: string; pubdate: number; durationSec: number; pages?: VideoSourcePage[] },
  sessions: LiveSessionRecord[],
): { matched: { session: LiveSessionRecord; partIndex: number; partLabel: string; rule: string } | null; unmatched?: UnmatchedArchiveRecord } {
  const clues = extractArchiveClues(candidate.title, candidate.desc, candidate.pubdate);
  let found: LiveSessionRecord[];
  let rule: string;
  if (clues.explicitDate) {
    const date = clues.explicitDate;
    const same = sessions.filter(s => s.streamDate === date);
    const periodMatches = clues.periodHint
      ? same.filter(s => {
          const [h, m] = s.startTime.split(":").map(Number);
          const diff = Math.abs((h ?? 0) + (m ?? 0) / 60 - clues.periodHint!.approxHour);
          return Math.min(diff, 24 - diff) <= 2;
        })
      : [];
    if (periodMatches.length) {
      found = periodMatches;
      rule = "explicit_date_period";
    } else if (same.length && clues.periodHint) {
      return {
        matched: null,
        unmatched: {
          bvid: candidate.bvid,
          title: candidate.title,
          uploaderName: candidate.uploaderName,
          reason: "period_mismatch",
          candidateLiveIds: same.map(s => s.liveId),
        },
      };
    } else if (same.length) {
      found = same;
      rule = "explicit_date";
    } else {
      const previous = new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      found = sessions.filter(
        s => s.streamDate === previous && s.startTime >= "21:00" && s.stopMs !== null && formatShanghaiDate(s.stopMs) === date,
      );
      rule = "cross_midnight";
    }
  } else {
    const estimated = candidate.pubdate * 1000 - candidate.durationSec * 1000;
    found = sessions.filter(
      s =>
        s.stopMs !== null &&
        estimated >= s.startMs - 7_200_000 &&
        estimated <= s.stopMs + 14_400_000 &&
        candidate.durationSec <= ((s.durationSec ?? (s.stopMs - s.startMs) / 1000) || 1) * 1.15,
    );
    rule = "estimated_start";
  }
  found = found.filter(s => candidate.pubdate * 1000 >= s.startMs - 600_000);
  if (found.length > 1) {
    const query = tokens([candidate.title, ...(candidate.pages ?? []).map(p => p.part)].join(" "));
    const scores = found
      .map(session => {
        const history = parseTitleHistory(session.titleHistoryJson)
          .map(x => x.title)
          .join(" ");
        const other = tokens(`${session.title} ${history}`);
        let overlap = 0;
        for (const token of query) if (other.has(token)) overlap++;
        return { session, score: other.size ? overlap / Math.sqrt(other.size * Math.max(query.size, 1)) : 0 };
      })
      .sort((a, b) => b.score - a.score);
    if (scores[0]!.score >= 0.1 && scores[0]!.score - scores[1]!.score >= 0.1) {
      found = [scores[0]!.session];
      rule += "_title";
    }
  }
  if (found.length === 1) {
    return { matched: { session: found[0]!, partIndex: clues.partIndex, partLabel: clues.partLabel, rule } };
  }
  return {
    matched: null,
    unmatched: {
      bvid: candidate.bvid,
      title: candidate.title,
      uploaderName: candidate.uploaderName,
      reason: found.length ? "ambiguous" : "no_match",
      candidateLiveIds: found.map(s => s.liveId),
    },
  };
}
