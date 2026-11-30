import { afterEach, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { setBilibiliFetcherForTest } from "../src/worker/services/bilibili";
import { createTestD1 } from "./helpers/d1Mock";

afterEach(() => setBilibiliFetcherForTest());
function setup() {
  const db = createTestD1();
  const req = async (method: string, path: string, body?: unknown, status = 200) => {
    const r = await app.request(`/api/admin${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }, { DB: db.d1, DEV_BYPASS_ACCESS: "true" });
    const data = await r.json() as any; expect(r.status, JSON.stringify(data)).toBe(status); return data;
  };
  return { db, req };
}
it("creates, synchronizes, switches and deletes tracked UPs", async () => {
  const { db, req } = setup();
  try {
    let name = "First";
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { card: { name, face: "http://example.com/a.jpg" } } })) as typeof fetch);
    expect((await req("POST", "/tracked-ups", { uid: "123", role: "archiver" }, 201)).item).toMatchObject({ name, avatarUrl: "https://example.com/a.jpg", isActive: true, showInThanks: true });
    name = "Updated";
    expect((await req("POST", "/tracked-ups/123/sync")).item.name).toBe(name);
    expect((await req("PATCH", "/tracked-ups/123", { isActive: false })).item).toMatchObject({ isActive: false, showInThanks: true });
    expect((await req("PATCH", "/tracked-ups/123", { showInThanks: false, isActive: true })).item).toMatchObject({ isActive: true, showInThanks: false });
    expect((await req("GET", "/tracked-ups")).items).toHaveLength(1);
    await req("DELETE", "/tracked-ups/123");
    expect((await req("GET", "/tracked-ups")).items).toHaveLength(0);
  } finally { db.sqlite.close(); }
});
it("blocking a UID cleans linked content but preserves works and streams", async () => {
  const { db, req } = setup();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "V", pubdate: 1, owner: { name: "Up", mid: 123 }, card: { name: "Up" }, pages: [] } })) as typeof fetch);
    const w = (await req("POST", "/works", { title: "W", category: "game" }, 201)).item;
    const s = (await req("POST", "/streams", { title: "S", streamDate: "2026-01-01", works: [{ workId: w.id }] }, 201)).item;
    await req("POST", "/tracked-ups", { uid: "123", role: "archiver" }, 201);
    await req("POST", "/contributors", { uid: "123" }, 201);
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567890" }, 201);
    db.sqlite.prepare("INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_uid,uploader_name,chapter_notes_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run("other", s.id, "BV1234567891", "V", "456", "Other", JSON.stringify({ authorName: "Up", authorUid: "123", items: [] }), "t", "t");
    db.sqlite.prepare("INSERT INTO clips(id,bvid,work_id,stream_id,title,uploader_uid,uploader_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run("c", "BV1234567892", w.id, s.id, "C", "123", "Up", "t", "t");
    const result = await req("POST", "/blocklist", { targetType: "uid", targetValue: "123" });
    expect(result.cleaned).toEqual({ trackedUpsDisabled: 1, contributorsRemoved: 1, videosRemoved: 1, clipsRemoved: 1, chapterNotesCleared: 1 });
    expect((await req("GET", "/tracked-ups")).items[0]).toMatchObject({ isActive: false, showInThanks: false });
    expect((await req("GET", "/contributors")).items).toEqual([]);
    const detail = (await req("GET", `/streams/${s.id}`)).item;
    expect(detail).toMatchObject({ id: s.id, works: [{ workId: w.id }], videos: [{ id: "other", chapterNotes: null }], clips: [] });
    expect((await req("GET", `/works/${w.id}`)).item.id).toBe(w.id);
    await req("POST", "/tracked-ups", { uid: "123", role: "archiver" }, 409);
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567893" }, 409);
  } finally { db.sqlite.close(); }
});
it("blocking and unblocking a BV removes videos and clips and controls re-addition", async () => {
  const { db, req } = setup();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "V", pubdate: 1, owner: { name: "Up", mid: 123 }, pages: [] } })) as typeof fetch);
    const s = (await req("POST", "/streams", { title: "S", streamDate: "2026-01-01" }, 201)).item;
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567890" }, 201);
    db.sqlite.exec("INSERT INTO clips(id,bvid,title,uploader_name,created_at,updated_at) VALUES ('c','BV1234567890','C','U','t','t')");
    expect((await req("POST", "/blocklist", { targetType: "bvid", targetValue: "BV1234567890" })).cleaned).toMatchObject({ videosRemoved: 1, clipsRemoved: 1 });
    expect(db.sqlite.prepare("SELECT * FROM clips").all()).toEqual([]);
    expect((await req("GET", `/streams/${s.id}`)).item.videos).toEqual([]);
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567890" }, 409);
    await req("DELETE", "/blocklist/bvid/BV1234567890");
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567890" }, 201);
  } finally { db.sqlite.close(); }
});
