import type { PublicRecapResponse } from "@/shared/types";
import { formatRecapDuration } from "./recapUtils";

export type RecapShareTheme = "light" | "dark";

export interface RecapShareContext {
  data: PublicRecapResponse;
  siteName: string;
  streamerName: string;
  shareUrl: string;
}

export function buildRecapShareUrl(year: number, origin?: string): string {
  const path = `/recap/${year}`;
  const base = origin ?? (typeof window === "undefined" ? undefined : window.location.origin);
  return base && base !== "null" ? new URL(path, base).href : path;
}

export function buildRecapShareText(ctx: RecapShareContext): string {
  const { year, overview } = ctx.data;
  const { totalStreams, activeDays, totalDurationSec, uniqueGamesCount, uniqueWatchCount } = overview;
  const works = [
    uniqueGamesCount > 0 ? `${uniqueGamesCount} 部游戏` : "",
    uniqueWatchCount > 0 ? `${uniqueWatchCount} 部观影作品` : "",
  ].filter(Boolean);
  const workSummary = works.length ? `涉及${works.join("、")}。` : "";

  return [
    `${ctx.streamerName} · ${year} 年度回顾`,
    "",
    `这一年，档案里记下了 ${totalStreams} 场直播，分布在 ${activeDays} 天，累计 ${formatRecapDuration(totalDurationSec)}。${workSummary}`,
    "",
    `来自「${ctx.siteName}」，基于本站公开收录的已发布直播场次统计。`,
    ctx.shareUrl,
  ].join("\n");
}

export function buildRecapPosterFilename(year: number, theme: RecapShareTheme): string {
  return `midori-archive-${year}-recap-${theme}.png`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Try the legacy path if the browser denies clipboard access.
  }

  if (typeof document === "undefined" || !document.body || !document.execCommand) {
    return false;
  }

  const previousFocus = document.activeElement;
  const selection = document.getSelection();
  const ranges = selection
    ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index))
    : [];
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";

  try {
    // Keep focus inside a modal when the share controls are in one.
    (previousFocus?.closest("dialog[open]") ?? document.body).append(field);
    field.select();
    field.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
    if (selection && ranges.length) {
      selection.removeAllRanges();
      for (const range of ranges) selection.addRange(range);
    }
  }
}
