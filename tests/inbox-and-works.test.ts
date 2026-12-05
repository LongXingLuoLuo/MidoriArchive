import { afterEach, expect, it } from "bun:test";
import { app } from "../src/server/index";
import { setBilibiliFetcherForTest } from "../src/server/services/bilibili";
import { createTestDb } from "./helpers/testDb";

afterEach(() => setBilibiliFetcherForTest());
it("filters and paginates inbox streams and assembles batched details", async () => {
  const db = createTestDb();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "Video", pubdate: 1, owner: { name: "Up", mid: 1 }, pages: [] } })) as typeof fetch);
    const req = async (method: string, path: string, body?: unknown, expected = 200) => {
      const response = await app.request(`/api/admin${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }, { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" });
      const result = await response.json() as any; expect(response.status, JSON.stringify(result)).toBe(expected); return result;
    };
    const game = (await req("POST", "/works", { title: "Game", category: "game" }, 201)).item;
    const watch = (await req("POST", "/works", { title: "Watch", category: "anime" }, 201)).item;
    const first = (await req("POST", "/streams", { title: "First", streamDate: "2026-01-01", status: "draft" }, 201)).item;
    const second = (await req("POST", "/streams", { title: "Second", streamDate: "2026-01-02", status: "published" }, 201)).item;
    await req("POST", "/streams", { title: "Third", streamDate: "2026-01-03", status: "archived" }, 201);
    await req("PUT", `/streams/${first.id}/works/${game.id}`, {});
    await req("PUT", `/streams/${first.id}/works/${watch.id}`, { episodeEnd: 4 });
    await req("PUT", `/streams/${second.id}/works/${game.id}`, {});
    db.sqlite.prepare("UPDATE stream_works SET episode_end=7 WHERE stream_id=? AND work_id=?").run(first.id, game.id);
    await req("POST", `/streams/${first.id}/videos`, { bvid: "BV1234567890" }, 201);
    db.sqlite.prepare("INSERT INTO clips(id,bvid,stream_id,title,uploader_name,availability,pub_date,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").run("c1", "BV1234567891", first.id, "C", "U", "broken", "2026-01-03", "t", "t");
    db.sqlite.prepare("INSERT INTO clips(id,bvid,stream_id,title,uploader_name,availability,pub_date,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").run("c2", "BV1234567892", first.id, "C", "U", "active", "2026-01-01", "t", "t");
    const result = await req("GET", "/streams?dateFrom=2026-01-01&dateTo=2026-01-02&includeDetail=1");
    expect(result.total).toBe(2);
    expect(result.statusCounts).toEqual({ draft: 1, published: 1, archived: 1 });
    expect(result.items.map((item: any) => item.id)).toEqual([second.id, first.id]);
    expect(result.items[1]).toEqual((await req("GET", `/streams/${first.id}`)).item);
    expect(result.items[1].works.find((link: any) => link.workId === game.id)).toMatchObject({ episodeEnd: null, work: { streamCount: 2, activeVideoStreamCount: 1 } });
    expect(result.items[1].videos).toHaveLength(1);
    expect(result.items[1].clips.map((clip: any) => clip.id)).toEqual(["c2", "c1"]);
    expect((await req("GET", "/streams?dateFrom=2026-01-02")).total).toBe(2);
    expect((await req("GET", "/streams?dateTo=2026-01-02")).total).toBe(2);
    for (const query of ["dateFrom=2026-02-30", "dateTo=bad", "dateFrom=2026-01-03&dateTo=2026-01-02", "page=0", "page=-1", "page=1.5", "page=", "pageSize=0", "pageSize=101", "pageSize=abc"]) await req("GET", `/streams?${query}`, undefined, 400);
    const page = await req("GET", "/streams?page=2&pageSize=1&includeDetail=1");
    expect(page).toMatchObject({ total: 3, page: 2, pageSize: 1, items: [{ id: second.id }], statusCounts: { draft: 1, published: 1, archived: 1 } });
    expect(await req("GET", "/streams?page=99&pageSize=2")).toMatchObject({ total: 3, page: 2, pageSize: 2, items: [{ id: first.id }] });
    expect(await req("GET", "/streams?page=1")).toMatchObject({ page: 1, pageSize: 25 });
    expect(await req("GET", "/streams?pageSize=2")).toMatchObject({ page: 1, pageSize: 2 });
    expect(await req("GET", "/streams?status=missing&page=9")).toMatchObject({ total: 0, page: 1, items: [] });
    await req("POST", "/streams", { title: "Older", streamDate: "2024-05-01", status: "archived" }, 201);
    for (const query of ["", "?status=draft", "?dateFrom=2026-01-01&dateTo=2026-01-02", "?status=missing&page=9"]) {
      expect((await req("GET", `/streams${query}`)).availableYears).toEqual([2024, 2026]);
    }
  } finally { db.close(); }
});
it("clears linked episode progress permanently when changing category to game", async () => {
  const db = createTestDb();
  try {
    const req = async (method: string, path: string, body?: unknown, status = 200) => {
      const response = await app.request(`/api/admin${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }, { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" });
      const result = await response.json() as any; expect(response.status, JSON.stringify(result)).toBe(status); return result;
    };
    const work = (await req("POST", "/works", { title: "Round trip", category: "anime" }, 201)).item;
    const stream = (await req("POST", "/streams", { title: "Stream", streamDate: "2026-01-01", status: "published" }, 201)).item;
    await req("PUT", `/streams/${stream.id}/works/${work.id}`, { episodeEnd: 5 });
    const publicWork = async () => (await (await app.request(`/api/public/works/${work.slug}`, {}, { db: db.db, sqlite: db.sqlite })).json() as any).item;
    expect((await publicWork()).streams[0].episodeEnd).toBe(5);
    await req("PATCH", `/works/${work.id}`, { category: "game", status: "paused" });
    expect(db.sqlite.prepare("SELECT episode_end FROM stream_works WHERE work_id=?").get(work.id)?.episode_end).toBeNull();
    expect((await publicWork()).streams[0].episodeEnd).toBeNull();
    await req("PATCH", `/works/${work.id}`, { category: "anime", status: "completed" });
    expect((await publicWork()).streams[0].episodeEnd).toBeNull();
  } finally { db.close(); }
});
it("enforces domain status and progress rules", async () => {
  const db = createTestDb();
  try {
    const req = async (method: string, path: string, body?: unknown, expected = 200) => {
      const r = await app.request(`/api/admin${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }, { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" });
      const result = await r.json() as any; expect(r.status, JSON.stringify(result)).toBe(expected); return result;
    };
    const game = (await req("POST", "/works", { title: "Game", category: "game", currentEpisode: 9, totalEpisodes: 10, progressSummary: "  第三章  " }, 201)).item;
    expect(game).toMatchObject({ currentEpisode: null, totalEpisodes: null, progressSummary: "第三章" });
    const watch = (await req("POST", "/works", { title: "Watch", category: "anime", progressSummary: "ignored" }, 201)).item;
    expect(watch.progressSummary).toBeNull();
    for (const status of ["in_progress", "completed", "recurring", "paused"]) await req("PATCH", `/works/${game.id}`, { status });
    for (const status of ["in_progress", "completed", "paused"]) await req("PATCH", `/works/${watch.id}`, { status });
    for (const status of ["recurring", "tried", "dropped", "completed_offline"]) {
      await req("PATCH", `/works/${watch.id}`, { status }, 400);
      await req("POST", "/works", { title: "Bad", category: "anime", status }, 400);
      await req("POST", "/works/batch", { items: [{ title: "Bad", category: "movie", status }] }, 400);
    }
    await req("PATCH", `/works/${game.id}`, { status: "recurring" });
    await req("PATCH", `/works/${game.id}`, { category: "movie" }, 400);
    const stream = (await req("POST", "/streams", { title: "S", streamDate: "2026-01-01" }, 201)).item;
    await req("PUT", `/streams/${stream.id}/works/${game.id}`, { episodeEnd: 5, progressNote: "note" });
    expect((await req("GET", `/streams/${stream.id}`)).item.works[0]).toMatchObject({ episodeEnd: null, progressNote: "note" });
    expect((await req("GET", `/works/${game.id}`)).item).toMatchObject({ currentEpisode: null, progressSummary: "第三章" });
    expect((await req("GET", "/works?group=watch")).items).toHaveLength(1);
    expect((await req("GET", "/works?group=game")).items).toHaveLength(1);
    expect((await req("PATCH", `/works/${game.id}`, { category: "movie", status: "completed" })).item.progressSummary).toBeNull();
  } finally { db.close(); }
});
it("manages five work categories, statuses, independent progress and active stream counts", async () => {
  const db = createTestDb();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "Video", pubdate: 1, owner: { name: "Up", mid: 1 }, pages: [] } })) as typeof fetch);
    const req = async (method: string, path: string, body?: unknown) => {
      const r = await app.request(`/api/admin${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }, { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" });
      const data = await r.json() as any; expect(r.status, JSON.stringify(data)).toBe(method === "POST" ? 201 : 200); return data;
    };
    const works = [];
    for (const category of ["game", "movie", "series", "anime", "other"]) works.push((await req("POST", "/works", { title: category, category })).item);
    for (const status of ["completed", "paused", "in_progress"]) expect((await req("PATCH", `/works/${works[1].id}`, { status, currentEpisode: 3 })).item).toMatchObject({ status, currentEpisode: 3 });
    const s = (await req("POST", "/streams", { title: "S", streamDate: "2026-01-01", works: [{ workId: works[0].id }] })).item;
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567890" });
    expect((await req("GET", `/works/${works[0].id}`)).item).toMatchObject({ currentEpisode: null, streamCount: 1, activeVideoStreamCount: 1 });
    expect((await req("GET", "/works?hasActiveVideo=1")).items.map((x: any) => x.id)).toEqual([works[0].id]);
    await req("DELETE", `/works/${works[1].id}`);
    expect((await req("GET", "/works")).items).toHaveLength(4);
  } finally { db.close(); }
});

it("creates draft inbox details, links progress, edits four anchor levels and publishes", async () => {
  const db = createTestDb();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "Video", pubdate: 1, owner: { name: "Up", mid: 1 }, pages: [] } })) as typeof fetch);
    const req = async (method: string, path: string, body?: unknown, status = 200) => {
      const r = await app.request(`/api/admin${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }, { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" });
      const data = await r.json() as any; expect(r.status, JSON.stringify(data)).toBe(status); return data;
    };
    const w = (await req("POST", "/works", { title: "Work", category: "series" }, 201)).item;
    const s = (await req("POST", "/streams", { bvid: "BV1234567890" }, 201)).item;
    expect(s).toMatchObject({ status: "draft", videos: [{ bvid: "BV1234567890" }] });
    await req("PUT", `/streams/${s.id}/works/${w.id}`, {});
    expect((await req("GET", `/works/${w.id}`)).item.currentEpisode).toBeNull();
    await req("PUT", `/streams/${s.id}/works/${w.id}`, { episodeEnd: 4 });
    expect((await req("GET", `/works/${w.id}`)).item.currentEpisode).toBe(4);
    const anchors = Object.fromEntries([1, 2, 3, 4].map(level => [`work${level}`, { level, page: level, startSec: level * 10 }]));
    const chapterNotes = { authorName: "Editor", authorUid: "2", items: [{ page: 1, startSec: 12, title: "Part" }] };
    const video = (await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567891", workAnchors: anchors, chapterNotes }, 201)).item;
    expect(video).toMatchObject({ workAnchors: anchors, chapterNotes });
    expect((await req("PATCH", `/streams/${s.id}/videos/${video.id}`, { chapterNotes: null })).item.chapterNotes).toBeNull();
    db.sqlite.exec(`INSERT INTO clips(id,bvid,stream_id,title,uploader_name,created_at,updated_at) VALUES ('c','BV1234567892','${s.id}','C','U','t','t')`);
    const draftList = await req("GET", "/streams?status=draft&includeDetail=1");
    expect(draftList.items[0]).toMatchObject({ works: [{ workId: w.id }], videos: expect.any(Array), clips: [{ id: "c" }] });
    expect(draftList.statusCounts).toEqual({ draft: 1, published: 0, archived: 0 });
    await req("PATCH", `/streams/${s.id}/status`, { status: "published" });
    const s2 = (await req("POST", "/streams", { title: "S2", streamDate: "2026-01-01" }, 201)).item;
    await req("POST", "/streams/batch-status", { ids: [s2.id], status: "published" });
    await req("POST", "/streams", { title: "Archived", streamDate: "2026-01-02", status: "archived" }, 201);
    await req("POST", "/streams", { title: "Draft", streamDate: "2026-01-03" }, 201);
    const publishedList = await req("GET", "/streams?status=published&q=S2&quickTag=missing");
    expect(publishedList.items).toHaveLength(0);
    expect(publishedList.statusCounts).toEqual({ draft: 1, published: 2, archived: 1 });
    expect((await req("GET", "/streams?status=published")).items).toHaveLength(2);
  } finally { db.close(); }
});

it("creates and updates recording parts and persists explicit work exclusions", async () => {
  const db = createTestDb();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "Video", pubdate: 1, owner: { name: "Up", mid: 1 }, pages: [] } })) as typeof fetch);
    const req = async (method: string, path: string, status: number, body?: unknown) => {
      const r = await app.request(`/api/admin${path}`, {
        method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      }, { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" });
      const data = await r.json() as any;
      expect(r.status, JSON.stringify(data)).toBe(status);
      return data;
    };
    const work = (await req("POST", "/works", 201, { title: "Work", category: "series" })).item;
    const stream = (await req("POST", "/streams", 201, {
      title: "Multipart stream", streamDate: "2026-01-01", works: [{ workId: work.id }],
    })).item;
    const collection = `/streams/${stream.id}/videos`;
    const workAnchors = { [work.id]: { level: 0 } };
    const bvid = "BV1234567890";
    const firstPart = { partIndex: 1, partLabel: "开场", workAnchors };
    const video = (await req("POST", collection, 201, { bvid, ...firstPart })).item;
    expect(video).toMatchObject({ bvid, ...firstPart });

    const path = `${collection}/${video.id}`;
    const getVideo = async () => (await req("GET", `/streams/${stream.id}`, 200)).item.videos;
    expect(await getVideo()).toMatchObject([{ id: video.id, ...firstPart }]);
    await req("PATCH", path, 200, { workAnchors: { [work.id]: { level: 3, page: 1, startSec: 20 } } });
    const thirdPart = { partIndex: 3, partLabel: "结尾", workAnchors };
    expect((await req("PATCH", path, 200, thirdPart)).item).toMatchObject(thirdPart);
    expect(await getVideo()).toMatchObject([{ id: video.id, ...thirdPart }]);

    for (const partIndex of [0, -1, 100]) {
      for (const [method, target, body] of [
        ["POST", collection, { bvid: "BV1234567891", partIndex }],
        ["PATCH", path, { partIndex }],
      ] as const) {
        const result = await req(method, target, 400, body);
        expect(result).toMatchObject({ ok: false });
        expect(result.details).toContainEqual(expect.objectContaining({ path: ["partIndex"] }));
      }
    }
    expect(await getVideo()).toMatchObject([{ id: video.id, ...thirdPart }]);

    const full = { partIndex: null, partLabel: null };
    expect((await req("PATCH", path, 200, full)).item).toMatchObject({ ...full, workAnchors });
    expect(await getVideo()).toMatchObject([{ id: video.id, ...full, workAnchors }]);
  } finally { db.close(); }
});

it("manages commentary and video_series works with watch-domain validation and game mutual exclusion", async () => {
  const db = createTestDb();
  try {
    const req = async (method: string, path: string, body?: unknown, expected = 200) => {
      const r = await app.request(`/api/admin${path}`, {
        method,
        ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      }, { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" });
      const data = await r.json() as any;
      expect(r.status, JSON.stringify(data)).toBe(expected);
      return data;
    };

    const commentary = (await req("POST", "/works", {
      title: "解说合集",
      category: "other",
      isCommentary: true,
      totalEpisodes: 12,
      currentEpisode: 3,
      progressSummary: "should be cleared",
    }, 201)).item;
    expect(commentary).toMatchObject({
      category: "other",
      isCommentary: true,
      status: "in_progress",
      currentEpisode: 3,
      totalEpisodes: 12,
      progressSummary: null,
    });

    const videoSeries = (await req("POST", "/works", {
      title: "视频企划",
      category: "video_series",
      totalEpisodes: 8,
      progressSummary: "ignored",
    }, 201)).item;
    expect(videoSeries).toMatchObject({
      category: "video_series",
      status: "in_progress",
      currentEpisode: null,
      totalEpisodes: 8,
      progressSummary: null,
    });

    // Persistence and filtering
    expect((await req("GET", `/works/${commentary.id}`)).item).toMatchObject({ id: commentary.id, category: "other", isCommentary: true, currentEpisode: 3 });
    expect((await req("GET", "/works?category=other")).items.map((x: any) => x.id)).toEqual([commentary.id]);
    expect((await req("GET", "/works?category=video_series")).items.map((x: any) => x.id)).toEqual([videoSeries.id]);
    expect((await req("GET", "/works?group=watch")).items.map((x: any) => x.id).sort()).toEqual([commentary.id, videoSeries.id].sort());
    expect((await req("GET", "/works?group=game")).items).toHaveLength(0);

    // Watch-domain status validation (rejects recurring on POST, PATCH, batch)
    for (const category of ["other", "video_series"] as const) {
      await req("POST", "/works", { title: `Bad ${category}`, category, status: "recurring" }, 400);
      await req("POST", "/works/batch", { items: [{ title: `Bad batch ${category}`, category, status: "recurring" }] }, 400);
    }
    for (const workItem of [commentary, videoSeries]) {
      for (const validStatus of ["in_progress", "completed", "paused"] as const) {
        expect((await req("PATCH", `/works/${workItem.id}`, { status: validStatus })).item.status).toBe(validStatus);
      }
      await req("PATCH", `/works/${workItem.id}`, { status: "recurring" }, 400);
    }

    // Editing and persistence across re-reads
    await req("PATCH", `/works/${videoSeries.id}`, {
      title: "视频企划·改",
      status: "paused",
      currentEpisode: 5,
      totalEpisodes: 10,
      progressSummary: "still ignored",
    });
    expect((await req("GET", `/works/${videoSeries.id}`)).item).toMatchObject({
      title: "视频企划·改",
      category: "video_series",
      status: "paused",
      currentEpisode: 5,
      totalEpisodes: 10,
      progressSummary: null,
    });

    expect((await req("PATCH", `/works/${commentary.id}`, { isCommentary: false })).item.isCommentary).toBe(false);
    expect((await req("PATCH", `/works/${commentary.id}`, { isCommentary: true })).item.isCommentary).toBe(true);
    const newGame = (await req("POST", "/works", { title: "Game", category: "game", isCommentary: true }, 201)).item;
    expect(newGame.isCommentary).toBe(false);

    // Reclassifying a commentary work as a game clears commentary and episode fields.
    const stream = (await req("POST", "/streams", { title: "Stream", streamDate: "2026-05-02", status: "published" }, 201)).item;
    await req("PUT", `/streams/${stream.id}/works/${commentary.id}`, { episodeEnd: 6 });
    expect((await req("GET", `/works/${commentary.id}`)).item.currentEpisode).toBe(6);

    const asGame = (await req("PATCH", `/works/${commentary.id}`, {
      category: "game",
      status: "recurring",
      isCommentary: true,
      progressSummary: "  二周目  ",
    })).item;
    expect(asGame).toMatchObject({
      category: "game",
      status: "recurring",
      currentEpisode: null,
      totalEpisodes: null,
      isCommentary: false,
      progressSummary: "二周目",
    });
    expect((await req("PATCH", `/works/${commentary.id}`, { isCommentary: true })).item.isCommentary).toBe(false);
    const readFlag = db.sqlite.query("SELECT is_commentary FROM works WHERE id = ?");
    expect(readFlag.get(newGame.id)).toEqual({ is_commentary: 0 });
    expect(readFlag.get(commentary.id)).toEqual({ is_commentary: 0 });
    expect(db.sqlite.prepare("SELECT episode_end FROM stream_works WHERE work_id=?").get(commentary.id)?.episode_end).toBeNull();
    expect((await req("GET", `/streams/${stream.id}`)).item.works[0].episodeEnd).toBeNull();

    // Reclassifying game -> video_series rejects recurring, and clears progressSummary with valid watch status
    await req("PATCH", `/works/${commentary.id}`, { category: "video_series" }, 400);
    const backToWatch = (await req("PATCH", `/works/${commentary.id}`, {
      category: "video_series",
      status: "in_progress",
      totalEpisodes: 15,
    })).item;
    expect(backToWatch).toMatchObject({
      category: "video_series",
      status: "in_progress",
      progressSummary: null,
      isCommentary: false,
      totalEpisodes: 15,
    });
    expect((await req("GET", "/works?category=video_series")).items.map((x: any) => x.id).sort()).toEqual([commentary.id, videoSeries.id].sort());
  } finally { db.close(); }
});
