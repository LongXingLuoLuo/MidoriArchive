import { describe, expect, it } from "bun:test";
import type { StreamVideoDto } from "../src/shared/types";
import {
  buildWorkVideoSourceGroups,
  formatMissingPartsSummary,
  formatVideoPartLabel,
  groupStreamVideos,
  selectPrimaryWorkVideo,
} from "../src/shared/videoSources";
import { extractBvidsFromText } from "../src/web/pages/admin/adminUtils";

const workId = "work-1";
const makeVideo = (partIndex: number | null, overrides: Partial<StreamVideoDto> = {}): StreamVideoDto => ({
  id: `video-${partIndex ?? "full"}`,
  streamId: "stream-1",
  bvid: "BV1xx411c7mD",
  title: "录播",
  uploaderUid: "42",
  uploaderName: "录播员",
  coverUrl: null,
  partIndex,
  partLabel: null,
  availability: "active",
  pages: [],
  workAnchors: {},
  chapterNotes: null,
  lastCheckedAt: null,
  createdAt: "2026-01-02",
  updatedAt: "2026-01-02",
  ...overrides,
});
const videoSlot = (video: StreamVideoDto) => ({ kind: "video", partIndex: video.partIndex, video });

describe("groupStreamVideos", () => {
  it("keeps full and multipart sources separate, with full then gap-free sources first", () => {
    const full = makeVideo(null, { createdAt: "2026-01-03" });
    const parts = [makeVideo(1), makeVideo(2), makeVideo(3)];
    const gapped = makeVideo(2, { id: "gapped-2", uploaderUid: "99", createdAt: "2026-01-01" });
    const groups = groupStreamVideos([gapped, parts[2], parts[0], full, parts[1]]);
    expect(groups.map(({ kind, videos, hasGaps }) => ({ kind, videos, hasGaps }))).toEqual([
      { kind: "single", videos: [full], hasGaps: false },
      { kind: "multipart", videos: parts, hasGaps: false },
      { kind: "multipart", videos: [gapped], hasGaps: true },
    ]);
    expect(groups[1].slots).toEqual(parts.map(videoSlot));
  });

  it("inserts a missing middle part in its original position", () => {
    const first = makeVideo(1);
    const third = makeVideo(3);
    expect(groupStreamVideos([third, first])).toMatchObject([{
      missingPartIndexes: [2],
      slots: [videoSlot(first), { kind: "missing", partIndex: 2 }, videoSlot(third)],
    }]);
  });

  it("reports a leading missing part when the upload starts at part two", () => {
    const second = makeVideo(2);
    const third = makeVideo(3);
    expect(groupStreamVideos([third, second])).toMatchObject([{
      missingPartIndexes: [1],
      slots: [{ kind: "missing", partIndex: 1 }, videoSlot(second), videoSlot(third)],
    }]);
  });

  it("collapses 21 consecutive missing parts but keeps 20 individual slots", () => {
    const first = makeVideo(1);
    const last = makeVideo(23);
    expect(groupStreamVideos([last, first])[0].slots).toEqual([
      videoSlot(first), { kind: "missing-range", fromPart: 2, toPart: 22 }, videoSlot(last),
    ]);
    expect(groupStreamVideos([makeVideo(22), first])[0].slots.slice(1, -1)).toEqual(
      Array.from({ length: 20 }, (_, i) => ({ kind: "missing", partIndex: i + 2 })),
    );
  });

  it("keeps a broken middle part in the playable group, but marks an all-broken group inactive", () => {
    const first = makeVideo(1);
    const second = makeVideo(2, { availability: "broken" });
    const third = makeVideo(3);
    expect(groupStreamVideos([third, second, first])).toMatchObject([{
      hasActive: true,
      activeVideos: [first, third],
      brokenVideos: [second],
      missingPartIndexes: [],
      slots: [first, second, third].map(videoSlot),
    }]);
    expect(groupStreamVideos([second, { ...first, availability: "broken" }])).toMatchObject([{
      hasActive: false, activeVideos: [], missingPartIndexes: [],
    }]);
  });
});

describe("work video sources", () => {
  const exclude = { [workId]: { level: 0 } } as const;

  it("uses only part two when parts one and three are explicitly unrelated", () => {
    const anchor = { level: 3, page: 2, startSec: 87 } as const;
    const second = makeVideo(2, { workAnchors: { [workId]: anchor } });
    const videos = [makeVideo(1, { workAnchors: exclude }), second, makeVideo(3, { workAnchors: exclude })];
    expect(buildWorkVideoSourceGroups(videos, workId)).toMatchObject([{
      videos: [second], slots: [videoSlot(second)], missingPartIndexes: [], hasGaps: false,
    }]);
    expect(selectPrimaryWorkVideo(videos, workId)).toMatchObject({ primaryVideo: second, primaryAnchor: anchor });
  });

  it("keeps a missing slot between two relevant parts and starts with the first part", () => {
    const first = makeVideo(1, { workAnchors: { [workId]: { level: 2, page: 2 } } });
    const third = makeVideo(3, { workAnchors: { [workId]: { level: 3, startSec: 45 } } });
    const videos = [third, first];
    expect(buildWorkVideoSourceGroups(videos, workId)).toMatchObject([{
      missingPartIndexes: [2],
      slots: [videoSlot(first), { kind: "missing", partIndex: 2 }, videoSlot(third)],
    }]);
    expect(selectPrimaryWorkVideo(videos, workId)).toMatchObject({
      primaryVideo: first, primaryAnchor: { level: 2, page: 2 },
    });
  });

  it("keeps a leading gap if no parts were explicitly excluded for the work", () => {
    const second = makeVideo(2);
    const third = makeVideo(3);
    const videos = [third, second];
    expect(buildWorkVideoSourceGroups(videos, workId)).toMatchObject([{
      missingPartIndexes: [1],
      slots: [{ kind: "missing", partIndex: 1 }, videoSlot(second), videoSlot(third)],
    }]);
    expect(selectPrimaryWorkVideo(videos, workId)).toMatchObject({ primaryVideo: second, primaryAnchor: { level: 4 } });
  });

  it("provides no main video or anchor when every source is excluded", () => {
    const videos = [null, 1, 2].map(part => makeVideo(part, { workAnchors: exclude }));
    expect(selectPrimaryWorkVideo(videos, workId)).toEqual({
      primaryVideo: null, primaryAnchor: null, groups: [],
    });
  });

  it.each([1, 2, 3] as const)("prefers a source with a level-%i anchor to a full level-4 fallback", level => {
    const full = makeVideo(null, { workAnchors: { [workId]: { level: 4 } } });
    const anchor = { level, ...(level >= 2 ? { page: 2 } : {}), ...(level === 3 ? { startSec: 30 } : {}) };
    const precise = makeVideo(1, { workAnchors: { [workId]: anchor } });
    const result = selectPrimaryWorkVideo([full, precise], workId);
    expect(result.groups.map(group => group.hasPreciseAnchor)).toEqual([true, false]);
    expect(result.primaryVideo).toEqual(precise);
    expect(result.primaryAnchor).toEqual(anchor);
  });
});

describe("video source labels and input", () => {
  it.each([
    [[], null],
    [[2], "缺第 2 段"],
    [[3, 2], "缺第 2、3 段"],
    [[9, 4, 2, 3, 3, 8], "缺第 2–4、8、9 段"],
  ] as const)("formats missing indexes %j as %s", (parts, label) => {
    expect(formatMissingPartsSummary(parts)).toBe(label);
  });

  it.each([
    [null, null, null],
    [null, "   ", null],
    [null, " 完整版 ", "完整版"],
    [2, null, "第 2 段"],
    [2, " 下半场 ", "第 2 段 · 下半场"],
  ] as const)("formats part %s with custom label %s", (partIndex, partLabel, label) => {
    expect(formatVideoPartLabel({ partIndex, partLabel })).toBe(label);
  });

  it("extracts bare IDs and Bilibili links across separators, ignoring invalid and duplicate tokens", () => {
    expect(extractBvidsFromText(
      "  bv0000000003 https://www.bilibili.com/video/BV0000000001/?p=2,\n" +
      "BV0000000003，BV0000000002\tBV0000000001\ninvalid https://example.com/video/BV0000000004 ",
    )).toEqual(["BV0000000003", "BV0000000001", "BV0000000002"]);
    expect(extractBvidsFromText(" \n，, ")).toEqual([]);
  });
});
