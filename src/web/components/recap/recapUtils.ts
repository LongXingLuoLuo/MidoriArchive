import type { WorkCategory } from "@/shared/types";
import { siteConfig } from "@/config/site.config";

export const RECAP_MONTH_LABELS = [
  "1 月",
  "2 月",
  "3 月",
  "4 月",
  "5 月",
  "6 月",
  "7 月",
  "8 月",
  "9 月",
  "10 月",
  "11 月",
  "12 月",
] as const;

export const RECAP_MONTH_SHORT = [
  "1月",
  "2月",
  "3月",
  "4月",
  "5月",
  "6月",
  "7月",
  "8月",
  "9月",
  "10月",
  "11月",
  "12月",
] as const;

export const RECAP_MONTH_EN = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

/**
 * 将后端下发的 colorSlot (-1 或 0..7) 映射为 CSS 语义色槽变量。
 * 绝不在 TSX 中硬编码十六进制颜色。
 */
export function resolveSlotColorVar(colorSlot: number | null | undefined): string {
  if (typeof colorSlot !== "number" || !Number.isInteger(colorSlot) || colorSlot < 0) {
    return "var(--recap-slot-other)";
  }
  const slot = colorSlot % 8;
  return `var(--recap-slot-${slot})`;
}

/** 将秒数格式化为可读中文时长，如 `142 小时 30 分` 或 `58 分钟` */
export function formatRecapDuration(durationSec: number | null | undefined): string {
  if (typeof durationSec !== "number" || !Number.isFinite(durationSec) || durationSec <= 0) {
    return "0 分钟";
  }
  const totalMinutes = Math.round(durationSec / 60);
  if (totalMinutes < 1) return "不足 1 分钟";
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} 分钟`;
  if (minutes === 0) return `${hours} 小时`;
  return `${hours} 小时 ${minutes} 分`;
}

/** 紧凑小时格式，如 `18.5h` 或 `42m`，用于图表/紧凑卡片 */
export function formatCompactHours(durationSec: number | null | undefined): string {
  if (typeof durationSec !== "number" || !Number.isFinite(durationSec) || durationSec <= 0) {
    return "0h";
  }
  const hours = durationSec / 3600;
  if (hours < 1) {
    return `${Math.max(1, Math.round(durationSec / 60))}m`;
  }
  if (hours >= 100) {
    return `${Math.round(hours)}h`;
  }
  return `${hours.toFixed(1).replace(/\.0$/, "")}h`;
}

/** 格式化百分比（保留最多 1 位小数） */
export function formatPct(pct: number | null | undefined): string {
  if (typeof pct !== "number" || !Number.isFinite(pct) || pct <= 0) return "0%";
  if (pct < 0.1) return "<0.1%";
  return `${pct.toFixed(1).replace(/\.0$/, "")}%`;
}

/** 格式化 YYYY-MM-DD 为 M 月 D 日 */
export function formatShortCnDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!match) return dateStr;
  return `${Number(match[2])} 月 ${Number(match[3])} 日`;
}

/** 格式化时间段 YYYY-MM-DD ~ YYYY-MM-DD */
export function formatDateSpan(startDate: string, endDate: string): string {
  if (startDate === endDate) return formatShortCnDate(startDate);
  return `${formatShortCnDate(startDate)} — ${formatShortCnDate(endDate)}`;
}

/** 获取作品分类中文标签 */
export function getCategoryLabel(category: WorkCategory | null | undefined): string {
  if (!category) return "作品";
  return siteConfig.workCategories[category]?.label ?? "作品";
}

/** 格式化小时为 24 小时制时段标签，如 20 -> `20:00` */
export function formatHourLabel(hour: number): string {
  const normalized = ((Math.floor(hour) % 24) + 24) % 24;
  return `${String(normalized).padStart(2, "0")}:00`;
}

/** 判断某月分段是否为“其他 / 杂谈”聚合块 */
export function isOtherSegment(workId: string, colorSlot: number): boolean {
  return workId === "__other__" || colorSlot < 0;
}

/**
 * 清洗展示层直播场次标题：
 * - 去掉常见录播前缀（如 `【直播回放】`、`【明前奶绿】`、`【录播】` 等）
 * - 去掉尾部时间戳后缀（如 `2026年01月18日18点场`、`2026-01-18` 等）
 * - 若清洗后为空则安全回退原标题
 */
export function cleanStreamDisplayTitle(title: string): string {
  const original = title.trim();
  if (!original) return title;

  let cleaned = original;

  // 循环剥离常见录播 / 主播前缀标签
  const prefixPattern =
    /^\s*(?:[【\[（(]\s*(?:直播回放|直播录播|录播回放|明前奶绿(?:直播回放|直播录播|录播)?|录播|回放)\s*[】\]）)]|直播回放|直播录播)[\s\-—·|｜:：]*/;
  let prev = "";
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(prefixPattern, "");
  }

  // 剥离尾部日期 / 场次时间后缀，如 `2026年01月18日18点场`、`（2026-01-18 20:00）`
  const suffixPattern =
    /[\s\-—·|｜]*[【\[（(]?\s*\d{4}\s*[年./-]\s*\d{1,2}\s*[月./-]\s*\d{1,2}\s*日?(?:\s*\d{1,2}\s*(?:[:：]\s*\d{1,2}|[点时](?:\s*\d{1,2}\s*分?)?)\s*场?)?\s*[】\]）)]?\s*$/;
  cleaned = cleaned.replace(suffixPattern, "");

  // 清理首尾多余分隔符与空白
  cleaned = cleaned.replace(/^[\s\-—·|｜:：]+|[\s\-—·|｜]+$/g, "").trim();

  return cleaned || original;
}
