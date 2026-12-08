import type { StreamVideoDto, VideoSourcePriorityItem, WorkAnchor } from "./types";

interface VideoSourceOptions { priorityOrder?: readonly VideoSourcePriorityItem[] }

export type VideoSourceSlot =
  | { kind: "video"; partIndex: number | null; video: StreamVideoDto }
  | { kind: "missing"; partIndex: number }
  | { kind: "missing-range"; fromPart: number; toPart: number };

export interface VideoSourceGroup {
  id: string;
  kind: "single" | "multipart";
  uploaderUid: string | null;
  uploaderName: string;
  videos: StreamVideoDto[];
  slots: VideoSourceSlot[];
  activeVideos: StreamVideoDto[];
  brokenVideos: StreamVideoDto[];
  missingPartIndexes: number[];
  hasActive: boolean;
  hasGaps: boolean;
  isIncomplete: boolean;
  incompleteNotes: string[];
  manualSortOrder: number | null;
  declaredPartCount: number;
}
export interface WorkVideoSourceGroup extends VideoSourceGroup {
  primaryVideo: StreamVideoDto | null;
  hasPreciseAnchor: boolean;
}

export function formatVideoPartLabel(video: Pick<StreamVideoDto, "partIndex" | "partLabel">): string | null {
  const label = video.partLabel?.trim();
  return video.partIndex == null ? label || null : `第 ${video.partIndex} 段${label ? ` · ${label}` : ""}`;
}
export function getVideoUploaderGroupKey(video: Pick<StreamVideoDto, "uploaderUid" | "uploaderName">): string {
  return video.uploaderUid?.trim() ? `uid:${video.uploaderUid.trim()}` : `name:${video.uploaderName.trim().toLowerCase()}`;
}
const activeFirst = (a: StreamVideoDto, b: StreamVideoDto) => Number(a.availability !== "active") - Number(b.availability !== "active");
const chronological = (a: StreamVideoDto, b: StreamVideoDto) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
const partOrder = (a: StreamVideoDto, b: StreamVideoDto) =>
  (a.partIndex ?? 0) - (b.partIndex ?? 0) || activeFirst(a, b) || chronological(a, b);
export function compareStreamVideos(a: StreamVideoDto, b: StreamVideoDto): number {
  return activeFirst(a, b) || (a.partIndex != null && b.partIndex != null ? a.partIndex - b.partIndex : 0) || chronological(a, b);
}

function makeSlots(videos: StreamVideoDto[], missing: number[]): VideoSourceSlot[] {
  const slots: VideoSourceSlot[] = [];
  const ordered = [...videos].sort(partOrder);
  let i = 0, j = 0;
  while (i < ordered.length || j < missing.length) {
    if (j < missing.length && (i === ordered.length || missing[j] < (ordered[i].partIndex ?? 0))) {
      const start = missing[j++];
      let end = start;
      while (j < missing.length && missing[j] === end + 1) end = missing[j++];
      if (end - start + 1 > 20) slots.push({ kind: "missing-range", fromPart: start, toPart: end });
      else for (let n = start; n <= end; n++) slots.push({ kind: "missing", partIndex: n });
    } else {
      const video = ordered[i++];
      slots.push({ kind: "video", partIndex: video.partIndex, video });
    }
  }
  return slots;
}
function makeGroup(id: string, kind: VideoSourceGroup["kind"], videos: StreamVideoDto[], missing: number[], count: number): VideoSourceGroup {
  const sorted = [...videos].sort(partOrder);
  const activeVideos = sorted.filter(v => v.availability === "active");
  const brokenVideos = sorted.filter(v => v.availability === "broken");
  const hasGaps = missing.length > 0 || brokenVideos.length > 0;
  const manualOrders = sorted.flatMap(v => v.sortOrder == null ? [] : [v.sortOrder]);
  return { id, kind, uploaderUid: sorted[0].uploaderUid, uploaderName: sorted[0].uploaderName,
    videos: sorted, slots: makeSlots(sorted, missing), activeVideos, brokenVideos, missingPartIndexes: missing,
    hasActive: activeVideos.length > 0, hasGaps, declaredPartCount: count,
    isIncomplete: hasGaps || (activeVideos.length ? activeVideos : sorted).some(v => v.isIncomplete),
    incompleteNotes: [...new Set(sorted.map(v => v.incompleteNote?.trim()).filter((note): note is string => !!note))],
    manualSortOrder: manualOrders.length ? Math.min(...manualOrders) : null };
}
const earliest = (group: VideoSourceGroup) => group.videos.reduce((min, v) => v.createdAt < min ? v.createdAt : min, group.videos[0].createdAt);
export function getUploaderPriorityRank(
  group: Pick<VideoSourceGroup, "uploaderUid" | "uploaderName">,
  priorityOrder: readonly VideoSourcePriorityItem[] = [],
): number {
  const uid = group.uploaderUid?.trim();
  const name = group.uploaderName.trim().toLowerCase();
  if (uid) {
    const uidRank = priorityOrder.findIndex(item => item.uid?.trim() === uid);
    if (uidRank >= 0) return uidRank;
  }
  if (name) {
    const nameRank = priorityOrder.findIndex(item => {
      const itemUid = item.uid?.trim();
      const itemName = item.name.trim().toLowerCase();
      return (!itemUid || !uid) && !!itemName && itemName === name;
    });
    if (nameRank >= 0) return nameRank;
  }
  return Number.MAX_SAFE_INTEGER;
}
const groupAvailabilityOrder = (a: VideoSourceGroup, b: VideoSourceGroup) =>
  Number(b.hasActive) - Number(a.hasActive) ||
  Number(a.manualSortOrder == null) - Number(b.manualSortOrder == null) ||
  (a.manualSortOrder ?? 0) - (b.manualSortOrder ?? 0) ||
  Number(a.isIncomplete) - Number(b.isIncomplete);
const groupTieBreaker = (a: VideoSourceGroup, b: VideoSourceGroup) =>
  Number(a.kind !== "single") - Number(b.kind !== "single") ||
  Number(a.hasGaps) - Number(b.hasGaps) ||
  earliest(a).localeCompare(earliest(b)) || a.id.localeCompare(b.id);
const groupOrder = (a: VideoSourceGroup, b: VideoSourceGroup, priorityOrder?: readonly VideoSourcePriorityItem[]) =>
  getUploaderPriorityRank(a, priorityOrder) - getUploaderPriorityRank(b, priorityOrder) ||
  groupTieBreaker(a, b);

export function groupStreamVideos(videos: readonly StreamVideoDto[], options?: VideoSourceOptions): VideoSourceGroup[] {
  const groups: VideoSourceGroup[] = [];
  const multipart = new Map<string, StreamVideoDto[]>();
  for (const video of videos) {
    if (video.partIndex == null) groups.push(makeGroup(`single:${video.id}`, "single", [video], [], 1));
    else {
      const key = getVideoUploaderGroupKey(video);
      const items = multipart.get(key) ?? [];
      items.push(video); multipart.set(key, items);
    }
  }
  for (const [key, items] of multipart) {
    const present = new Set(items.map(v => v.partIndex!));
    const max = Math.max(...present);
    const missing: number[] = [];
    for (let n = 1; n <= max; n++) if (!present.has(n)) missing.push(n);
    groups.push(makeGroup(`multi:${key}`, "multipart", items, missing, max));
  }
  return groups.sort((a, b) => groupAvailabilityOrder(a, b) || groupOrder(a, b, options?.priorityOrder));
}
export const isVideoIncludedForWork = (video: StreamVideoDto, workId: string): boolean => video.workAnchors[workId]?.level !== 0;
export function buildWorkVideoSourceGroups(videos: readonly StreamVideoDto[], workId: string, options?: VideoSourceOptions): WorkVideoSourceGroup[] {
  const groups: WorkVideoSourceGroup[] = [];
  for (const group of groupStreamVideos(videos)) {
    const relevant = group.videos.filter(v => isVideoIncludedForWork(v, workId));
    if (!relevant.length) continue;
    let missing: number[] = [];
    if (group.kind === "multipart") {
      const excluded = group.videos.some(v => !isVideoIncludedForWork(v, workId));
      const parts = relevant.map(v => v.partIndex!);
      const min = Math.min(...parts), max = Math.max(...parts);
      missing = group.missingPartIndexes.filter(n => n < max && (n > min || !excluded));
    }
    const filtered = makeGroup(group.id, group.kind, relevant, missing, group.declaredPartCount);
    const hasPreciseAnchor = filtered.activeVideos.some(v => {
      const level = v.workAnchors[workId]?.level;
      return level === 1 || level === 2 || level === 3;
    });
    groups.push({
      ...filtered,
      manualSortOrder: group.manualSortOrder,
      primaryVideo: filtered.activeVideos[0] ?? null,
      hasPreciseAnchor,
    });
  }
  return groups.sort((a, b) => groupAvailabilityOrder(a, b) ||
    getUploaderPriorityRank(a, options?.priorityOrder) - getUploaderPriorityRank(b, options?.priorityOrder) ||
    Number(b.hasPreciseAnchor) - Number(a.hasPreciseAnchor) ||
    groupTieBreaker(a, b));
}
export function selectPrimaryWorkVideo(videos: readonly StreamVideoDto[], workId: string, options?: VideoSourceOptions): {
  primaryVideo: StreamVideoDto | null; primaryAnchor: WorkAnchor | null; groups: WorkVideoSourceGroup[];
} {
  const groups = buildWorkVideoSourceGroups(videos, workId, options);
  const primaryVideo = groups.find(g => g.hasActive)?.primaryVideo ?? null;
  return { primaryVideo, primaryAnchor: primaryVideo ? primaryVideo.workAnchors[workId] ?? { level: 4 } : null, groups };
}
export function formatMissingPartsSummary(missingPartIndexes: readonly number[]): string | null {
  const values = [...new Set(missingPartIndexes)].sort((a, b) => a - b);
  if (!values.length) return null;
  const ranges: string[] = [];
  for (let i = 0; i < values.length; i++) {
    const start = values[i];
    while (i + 1 < values.length && values[i + 1] === values[i] + 1) i++;
    const end = values[i];
    if (end - start >= 2) ranges.push(`${start}–${end}`);
    else if (end !== start) ranges.push(String(start), String(end));
    else ranges.push(String(start));
  }
  return `缺第 ${ranges.join("、")} 段`;
}
