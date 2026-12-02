import { afterEach, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { setBilibiliFetcherForTest } from "../src/worker/services/bilibili";
import { createTestD1 } from "./helpers/d1Mock";

afterEach(() => setBilibiliFetcherForTest());
it("manages five work categories, statuses, independent progress and active stream counts", async () => {
  const db = createTestD1();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "Video", pubdate: 1, owner: { name: "Up", mid: 1 }, pages: [] } })) as typeof fetch);
    const req = async (method: string, path: string, body?: unknown) => {
      const r = await app.request(`/api/admin${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }, { DB: db.d1, DEV_BYPASS_ACCESS: "true" });
      const data = await r.json() as any; expect(r.status, JSON.stringify(data)).toBe(method === "POST" ? 201 : 200); return data;
    };
    const works = [];
    for (const category of ["game", "movie", "series", "anime", "other"]) works.push((await req("POST", "/works", { title: category, category })).item);
    for (const status of ["completed", "paused", "in_progress"]) expect((await req("PATCH", `/works/${works[0].id}`, { status, currentEpisode: 3 })).item).toMatchObject({ status, currentEpisode: 3 });
    const s = (await req("POST", "/streams", { title: "S", streamDate: "2026-01-01", works: [{ workId: works[0].id }] })).item;
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567890" });
    expect((await req("GET", `/works/${works[0].id}`)).item).toMatchObject({ currentEpisode: 3, streamCount: 1, activeVideoStreamCount: 1 });
    expect((await req("GET", "/works?hasActiveVideo=1")).items.map((x: any) => x.id)).toEqual([works[0].id]);
    await req("DELETE", `/works/${works[1].id}`);
    expect((await req("GET", "/works")).items).toHaveLength(4);
  } finally { db.sqlite.close(); }
});

it("creates draft inbox details, links progress, edits four anchor levels and publishes", async () => {
  const db = createTestD1();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "Video", pubdate: 1, owner: { name: "Up", mid: 1 }, pages: [] } })) as typeof fetch);
    const req = async (method: string, path: string, body?: unknown, status = 200) => {
      const r = await app.request(`/api/admin${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }, { DB: db.d1, DEV_BYPASS_ACCESS: "true" });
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
    expect((await req("GET", "/streams?status=draft&includeDetail=1")).items[0]).toMatchObject({ works: [{ workId: w.id }], videos: expect.any(Array), clips: [{ id: "c" }] });
    await req("PATCH", `/streams/${s.id}/status`, { status: "published" });
    const s2 = (await req("POST", "/streams", { title: "S2", streamDate: "2026-01-01" }, 201)).item;
    await req("POST", "/streams/batch-status", { ids: [s2.id], status: "published" });
    expect((await req("GET", "/streams?status=published")).items).toHaveLength(2);
  } finally { db.sqlite.close(); }
});

it("creates and updates recording parts and persists explicit work exclusions", async () => {
  const db = createTestD1();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "Video", pubdate: 1, owner: { name: "Up", mid: 1 }, pages: [] } })) as typeof fetch);
    const req = async (method: string, path: string, status: number, body?: unknown) => {
      const r = await app.request(`/api/admin${path}`, {
        method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      }, { DB: db.d1, DEV_BYPASS_ACCESS: "true" });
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
  } finally { db.sqlite.close(); }
});
