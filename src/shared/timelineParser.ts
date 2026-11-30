import type { ParsedTimelineSegment, SegmentType, TimelineParseResult } from "./types";

const timePattern = "\\d+[:：]\\d{2}(?:[:：]\\d{2})?";
const timelinePattern = new RegExp(`^(${timePattern})(?:\\s*[-~～]\\s*(${timePattern}))?(?=$|[\\s\\-:：|])`);
const pagePattern = /^(?:\[\s*P\s*(\d+)\s*\]|【\s*P\s*(\d+)\s*】|第\s*(\d+)\s*P|分\s*P\s*(\d+)|P\s*(\d+))(?=$|[\s:：|])/i;

function parseTime(value: string): number | null {
  const numbers = value.split(/[:：]/).map(Number);
  if (numbers.some((n) => !Number.isSafeInteger(n)) || numbers[numbers.length - 1] >= 60 ||
      (numbers.length === 3 && numbers[1] >= 60)) return null;
  return numbers.length === 3 ? numbers[0] * 3600 + numbers[1] * 60 + numbers[2] : numbers[0] * 60 + numbers[1];
}

function inferType(title: string, fallback?: SegmentType | null): SegmentType | null {
  if (/开场|暖场|片头|打招呼|\bop\b/i.test(title)) return "opening";
  if (/读\s*sc|\bsc\b|醒目留言|棉花糖|提问箱|舰长|答谢|抽奖|互动/i.test(title)) return "interaction";
  if (/休息|中场|外卖|吃饭|上厕所|炸麦|修设备|插曲/i.test(title)) return "break";
  if (/联动|连麦/.test(title)) return "collab";
  if (/下播|收尾|道别|拜拜|晚安|预告|\bed\b/i.test(title)) return "ending";
  if (/杂谈|闲聊|聊天|吐槽/i.test(title)) return "chat";
  if (/正片|游戏|打游戏|通关|电影|观影|番剧|追番|特摄|一起看|看视频|梦境之花|歌回|电台/i.test(title)) return "main";
  return fallback ?? null;
}

export function parseTimelineText(rawText: string, options?: {
  defaultPageNum?: number; defaultSegmentType?: SegmentType | null;
}): TimelineParseResult {
  const segments: ParsedTimelineSegment[] = [];
  const warnings: TimelineParseResult["warnings"] = [];
  let currentPage = options?.defaultPageNum && options.defaultPageNum > 0 ? options.defaultPageNum : 1;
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
    let endSec: number | null = null;
    if (match[2]) {
      endSec = parseTime(match[2]);
      if (endSec === null || endSec <= startSec) {
        warnings.push({ line: index + 1, raw, reason: "结束时间无效或不晚于起始时间" });
        endSec = null;
      }
    }
    const title = line.slice(match[0].length).replace(/^[\s\-:：|]+/, "").trim();
    if (!title) { warnings.push({ line: index + 1, raw, reason: "缺少标题" }); return; }
    segments.push({ title, pageNum: currentPage, startSec, endSec,
      segmentType: inferType(title, options?.defaultSegmentType) });
  });
  segments.sort((a, b) => a.pageNum - b.pageNum || a.startSec - b.startSec);
  return { segments, warnings };
}
