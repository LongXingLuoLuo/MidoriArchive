import type { ChapterNoteItem, TimelineParseResult } from "./types";

const timePattern = "\\d+[:：]\\d{2}(?:[:：]\\d{2})?";
const timelinePattern = new RegExp(`^(${timePattern})(?:\\s*[-~～]\\s*(${timePattern}))?(?=$|[\\s\\-:：|])`);
const pagePattern = /^(?:\[\s*P\s*(\d+)\s*\]|【\s*P\s*(\d+)\s*】|第\s*(\d+)\s*P|分\s*P\s*(\d+)|P\s*(\d+))(?=$|[\s:：|])/i;

function parseTime(value: string): number | null {
  const numbers = value.split(/[:：]/).map(Number);
  if (numbers.some((n) => !Number.isSafeInteger(n)) || numbers[numbers.length - 1] >= 60 ||
      (numbers.length === 3 && numbers[1] >= 60)) return null;
  const seconds = numbers.length === 3 ? numbers[0] * 3600 + numbers[1] * 60 + numbers[2] : numbers[0] * 60 + numbers[1];
  return Number.isSafeInteger(seconds) ? seconds : null;
}

export function parseTimelineText(rawText: string, options?: { defaultPageNum?: number }): TimelineParseResult {
  const items: ChapterNoteItem[] = [];
  const warnings: TimelineParseResult["warnings"] = [];
  let currentPage = options?.defaultPageNum && Number.isSafeInteger(options.defaultPageNum) && options.defaultPageNum > 0 ? options.defaultPageNum : 1;
  rawText.split(/\r?\n/).forEach((raw, index) => {
    let line = raw.trim().replace(/^(?:(?:[-*•]\s*|\d+[.、]\s*))+/, "").trim();
    if (!raw.trim() || /^[-=—_~～\s]+$/.test(raw.trim())) return;
    const page = line.match(pagePattern);
    if (page) {
      const pageNum = Number(page.slice(1).find(Boolean));
      if (!Number.isSafeInteger(pageNum) || pageNum < 1) {
        warnings.push({ line: index + 1, raw, reason: "无效的分 P 编号" }); return;
      }
      currentPage = pageNum;
      line = line.slice(page[0].length).trim().replace(/^[:：|]\s*/, "");
      if (!line || !new RegExp(`^${timePattern}`).test(line)) return;
    }
    const match = line.match(timelinePattern);
    if (!match) { warnings.push({ line: index + 1, raw, reason: "无法识别时间戳" }); return; }
    const startSec = parseTime(match[1]);
    if (startSec === null) { warnings.push({ line: index + 1, raw, reason: "起始时间无效" }); return; }
    if (match[2]) {
      const endSec = parseTime(match[2]);
      if (endSec === null || endSec <= startSec) {
        warnings.push({ line: index + 1, raw, reason: "结束时间无效或不晚于起始时间" });
      }
    }
    const title = line.slice(match[0].length).replace(/^[\s\-:：|]+/, "").trim();
    if (!title) { warnings.push({ line: index + 1, raw, reason: "缺少标题" }); return; }
    items.push({ title, page: currentPage, startSec });
  });
  items.sort((a, b) => a.page - b.page || a.startSec - b.startSec);
  return { items, warnings };
}
