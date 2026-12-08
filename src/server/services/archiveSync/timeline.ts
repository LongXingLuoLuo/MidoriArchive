import type { ChapterNotesRawPayload } from "./types";

export function countValidTimestamps(text: string): number {
  const clean = text.replace(/https?:\/\/\S+/gi, "");
  return [
    ...clean.matchAll(
      /(?:^|[\s【\[(（—\-~～、，,])(\d{1,2}[:：][0-5]\d(?:[:：][0-5]\d)?)(?=$|[\s】\])）—\-~～、，,.\u4e00-\u9fa5])/gm,
    ),
  ].length;
}

export function extractChapterNotesCandidate(
  text: string,
  author: { authorName: string; authorUid?: string },
  maxLength = 16000,
): ChapterNotesRawPayload | null {
  if (countValidTimestamps(text) < 2) return null;
  return {
    authorName: author.authorName,
    ...(author.authorUid ? { authorUid: author.authorUid } : {}),
    rawText: text.trim().slice(0, maxLength),
  };
}
