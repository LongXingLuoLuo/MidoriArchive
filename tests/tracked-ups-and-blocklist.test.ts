import { afterEach, expect, it, mock } from "bun:test";
import { adminUsers } from "../src/server/db/schema";
import { createSessionCookieHeader } from "../src/server/middleware/auth";
import { app } from "../src/server/index";
import { setBilibiliFetcherForTest } from "../src/server/services/bilibili";
import { createTestDb } from "./helpers/testDb";

afterEach(() => setBilibiliFetcherForTest());
function setup() {
  const db = createTestDb();
  const req = async (method: string, path: string, body?: unknown, status = 200) => {
    const r = await app.request(`/api/admin${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }, { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" });
    const data = await r.json() as any; expect(r.status, JSON.stringify(data)).toBe(status); return data;
  };
  return { db, req };
}
it("creates, synchronizes, switches and deletes tracked UPs", async () => {
  const { db, req } = setup();
  try {
    let name = "First";
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { card: { name, face: "http://example.com/a.jpg" } } })) as typeof fetch);
    expect((await req("POST", "/tracked-ups", { uid: "123", roles: ["archiver"] }, 201)).item).toMatchObject({ name, avatarUrl: "https://example.com/a.jpg", isActive: true, showInThanks: true, sourcePriority: 1 });
    name = "Updated";
    expect((await req("POST", "/tracked-ups/123/sync")).item.name).toBe(name);
    expect((await req("PATCH", "/tracked-ups/123", { isActive: false })).item).toMatchObject({ isActive: false, showInThanks: true });
    expect((await req("PATCH", "/tracked-ups/123", { showInThanks: false, isActive: true })).item).toMatchObject({ isActive: true, showInThanks: false });
    expect((await req("GET", "/tracked-ups")).items).toHaveLength(1);
    await req("DELETE", "/tracked-ups/123");
    expect((await req("GET", "/tracked-ups")).items).toHaveLength(0);
  } finally { db.close(); }
});
it("creates and updates normalized roles and filters by each role", async () => {
  const { db, req } = setup();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { card: { name: "Up" } } })) as typeof fetch);
    const roles = ["archiver", "clipper"];
    await req("POST", "/tracked-ups", { uid: "123", roles: [] }, 400);
    expect((await req("POST", "/tracked-ups", { uid: "123", roles: ["clipper", ...roles] }, 201)).item.roles).toEqual(roles);
    await req("POST", "/tracked-ups", { uid: "124", roles: ["archiver"] }, 201);
    expect((await req("GET", "/tracked-ups?role=archiver")).items.map((item: { uid: string }) => item.uid).sort()).toEqual(["123", "124"]);
    expect((await req("GET", "/tracked-ups?role=clipper")).items.map((item: { uid: string }) => item.uid)).toEqual(["123"]);
    await req("PATCH", "/tracked-ups/123", { roles: [] }, 400);
    expect((await req("PATCH", "/tracked-ups/123", { roles: ["clipper"] })).item).toMatchObject({ roles: ["clipper"], sourcePriority: null });
    expect((await req("GET", "/tracked-ups?role=archiver")).items.map((item: { uid: string }) => item.uid)).toEqual(["124"]);
    expect((await req("PATCH", "/tracked-ups/123", { roles: ["clipper", "archiver", "archiver"] })).item).toMatchObject({ roles, sourcePriority: 3 });
    expect((await req("GET", "/tracked-ups?role=clipper")).items).toMatchObject([{ uid: "123", roles }]);
  } finally { db.close(); }
});
it("reorders archivers, preserves omitted order and rejects editors and invalid UIDs", async () => {
  const { db, req } = setup();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { card: { name: "Up" } } })) as typeof fetch);
    for (const uid of ["30", "20", "10"]) await req("POST", "/tracked-ups", { uid, roles: ["archiver"] }, 201);
    expect((await req("POST", "/tracked-ups", { uid: "5", roles: ["clipper"], isActive: false }, 201)).item.sourcePriority).toBeNull();
    const path = "/tracked-ups/priority";
    for (const uids of [["10", " 10 "], ["10", "5"], ["10", "404"]]) {
      await req("PUT", path, { uids }, 400);
    }
    const env = { db: db.db, sqlite: db.sqlite, ADMIN_OWNER_UIDS: "1", SESSION_SECRET: "0123456789abcdef0123456789abcdef" };
    db.db.insert(adminUsers).values({ uid: "2", name: "Editor", role: "editor", createdAt: "t", updatedAt: "t" }).run();
    const cookie = createSessionCookieHeader({ uid: "2", authMode: "bilibili-qr" }, env).split(";")[0];
    const forbidden = await app.request(`/api/admin${path}`, {
      method: "PUT", headers: { Cookie: cookie, "content-type": "application/json" }, body: JSON.stringify({ uids: ["20"] }),
    }, env);
    expect(forbidden.status).toBe(403);
    expect((await req("GET", "/tracked-ups?role=archiver&isActive=1")).items).toMatchObject([
      { uid: "30", sourcePriority: 1 }, { uid: "20", sourcePriority: 2 }, { uid: "10", sourcePriority: 3 },
    ]);
    const result = await req("PUT", path, { uids: [" 10 "] });
    expect(result.items).toMatchObject([
      { uid: "10", sourcePriority: 1 }, { uid: "30", sourcePriority: 2 },
      { uid: "20", sourcePriority: 3 }, { uid: "5", sourcePriority: null },
    ]);
    expect((await req("GET", "/tracked-ups")).items).toEqual(result.items);
    expect(db.sqlite.query("SELECT target_type, target_id, target_label, detail_json FROM admin_audit_logs WHERE action = 'tracked_up.reorder'").all())
      .toEqual([{ target_type: "tracked_up", target_id: "priority", target_label: "录播源优先级", detail_json: '{"uids":["10"]}' }]);
  } finally { db.close(); }
});

it("blocking a UID cleans linked content but preserves works and streams", async () => {
  const { db, req } = setup();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "V", pubdate: 1, owner: { name: "Up", mid: 123 }, card: { name: "Up" }, pages: [] } })) as typeof fetch);
    const w = (await req("POST", "/works", { title: "W", category: "game" }, 201)).item;
    const s = (await req("POST", "/streams", { title: "S", streamDate: "2026-01-01", works: [{ workId: w.id }] }, 201)).item;
    await req("POST", "/tracked-ups", { uid: "123", roles: ["archiver"] }, 201);
    await req("POST", "/contributors", { uid: "123" }, 201);
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567890" }, 201);
    db.sqlite.prepare("INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_uid,uploader_name,chapter_notes_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run("other", s.id, "BV1234567891", "V", "456", "Other", JSON.stringify({ authorName: "Up", authorUid: "123", items: [] }), "t", "t");
    db.sqlite.prepare("INSERT INTO clips(id,bvid,work_id,stream_id,title,uploader_uid,uploader_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run("c", "BV1234567892", w.id, s.id, "C", "123", "Up", "t", "t");
    const result = await req("POST", "/blocklist", { targetType: "uid", targetValue: "123" });
    expect(result.item.targetName).toBe("Up");
    expect(result.cleaned).toEqual({ trackedUpsDisabled: 1, contributorsRemoved: 1, videosRemoved: 1, clipsRemoved: 1, chapterNotesCleared: 1 });
    expect((await req("GET", "/tracked-ups")).items[0]).toMatchObject({ isActive: false, showInThanks: false });
    expect((await req("GET", "/contributors")).items).toEqual([]);
    const detail = (await req("GET", `/streams/${s.id}`)).item;
    expect(detail).toMatchObject({ id: s.id, works: [{ workId: w.id }], videos: [{ id: "other", chapterNotes: null }], clips: [] });
    expect((await req("GET", `/works/${w.id}`)).item.id).toBe(w.id);
    await req("POST", "/tracked-ups", { uid: "123", roles: ["archiver"] }, 409);
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567893" }, 409);
  } finally { db.close(); }
});
it("blocking and unblocking a BV removes videos and clips and controls re-addition", async () => {
  const { db, req } = setup();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "V", pubdate: 1, owner: { name: "Up", mid: 123 }, pages: [] } })) as typeof fetch);
    const s = (await req("POST", "/streams", { title: "S", streamDate: "2026-01-01" }, 201)).item;
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567890" }, 201);
    db.sqlite.exec("INSERT INTO clips(id,bvid,title,uploader_name,created_at,updated_at) VALUES ('c','BV1234567890','C','U','t','t')");
    const fetcher = mock(async () => { throw new Error("unexpected network"); });
    setBilibiliFetcherForTest(fetcher as typeof fetch);
    const blocked = await req("POST", "/blocklist", { targetType: "bvid", targetValue: "BV1234567890" });
    expect(blocked.item.targetName).toBe("V");
    expect(fetcher).not.toHaveBeenCalled();
    expect(blocked.cleaned).toMatchObject({ videosRemoved: 1, clipsRemoved: 1 });
    expect(db.sqlite.prepare("SELECT * FROM clips").all()).toEqual([]);
    expect((await req("GET", `/streams/${s.id}`)).item.videos).toEqual([]);
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567890" }, 409);
    await req("DELETE", "/blocklist/bvid/BV1234567890");
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "V", owner: { name: "Up", mid: 123 } } })) as typeof fetch);
    await req("POST", `/streams/${s.id}/videos`, { bvid: "BV1234567890" }, 201);
  } finally { db.close(); }
});
it("uses local UID names without fetching and preserves existing snapshots", async () => {
  const { db, req } = setup();
  try {
    const fetcher = mock(async () => { throw new Error("unexpected network"); });
    setBilibiliFetcherForTest(fetcher as typeof fetch);
    db.sqlite.exec("INSERT INTO tracked_ups(uid,name,roles_json,is_active,show_in_thanks,created_at,updated_at) VALUES ('123','Local',json_array('archiver'),1,1,'t','t')");
    expect((await req("POST", "/blocklist", { targetType: "uid", targetValue: "123" })).item.targetName).toBe("Local");
    db.sqlite.exec("DELETE FROM tracked_ups WHERE uid='123'");
    expect((await req("POST", "/blocklist", { targetType: "uid", targetValue: "123" })).item.targetName).toBe("Local");
    expect(fetcher).not.toHaveBeenCalled();
  } finally { db.close(); }
});
it("fetches missing names after cleanup and silently handles lookup failures", async () => {
  const { db, req } = setup();
  try {
    const fetcher = mock(async (url: string | URL | Request) => String(url).includes("/card?")
      ? Response.json({ code: 0, data: { card: { name: "Remote" } } })
      : Response.json({ code: 0, data: { title: "Video", owner: { name: "Uploader" } } }));
    setBilibiliFetcherForTest(fetcher as typeof fetch);
    expect((await req("POST", "/blocklist", { targetType: "uid", targetValue: "123" })).item.targetName).toBe("Remote");
    expect((await req("POST", "/blocklist", { targetType: "bvid", targetValue: "BV1234567890" })).item.targetName).toBe("Video");
    expect(fetcher).toHaveBeenCalledTimes(2);
    setBilibiliFetcherForTest((async () => new Response(null, { status: 502 })) as typeof fetch);
    const result = await req("POST", "/blocklist", { targetType: "uid", targetValue: "456" });
    expect(result.item.targetName).toBeNull();
    expect((await req("GET", "/blocklist")).items).toEqual(expect.arrayContaining([expect.objectContaining({ targetValue: "456" })]));
  } finally { db.close(); }
});
it("synchronizes UID and video names and reports lookup and validation errors", async () => {
  const { db, req } = setup();
  try {
    db.sqlite.exec("INSERT INTO blocklist(target_type,target_value,target_name,created_at) VALUES ('uid','123','old','t'),('bvid','BV1234567890','old','t')");
    setBilibiliFetcherForTest((async (url: string | URL | Request) => String(url).includes("/card?")
      ? Response.json({ code: 0, data: { card: { name: "New user" } } })
      : Response.json({ code: 0, data: { title: "New title", owner: { name: "Uploader" } } })) as typeof fetch);
    expect((await req("POST", "/blocklist/uid/123/sync")).item.targetName).toBe("New user");
    expect((await req("POST", "/blocklist/bvid/BV1234567890/sync")).item.targetName).toBe("New title");
    await req("POST", "/blocklist/uid/999/sync", undefined, 404);
    await req("POST", "/blocklist/other/123/sync", undefined, 400);
    await req("POST", "/blocklist/bvid/invalid/sync", undefined, 400);
    setBilibiliFetcherForTest((async () => Response.json({ code: -404 })) as typeof fetch);
    await req("POST", "/blocklist/uid/123/sync", undefined, 404);
    setBilibiliFetcherForTest((async () => new Response(null, { status: 502 })) as typeof fetch);
    await req("POST", "/blocklist/bvid/BV1234567890/sync", undefined, 502);
  } finally { db.close(); }
});
it("updates and clears blocklist reasons without repeating cleanup", async () => {
  const { db, req } = setup();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: -404 })) as typeof fetch);
    const entry = (await req("POST", "/blocklist", { targetType: "uid", targetValue: "123", reason: "old" })).item;
    const s = (await req("POST", "/streams", { title: "S", streamDate: "2026-01-01" }, 201)).item;
    db.sqlite.exec("INSERT INTO tracked_ups(uid,name,roles_json,is_active,show_in_thanks,created_at,updated_at) VALUES ('123','Up',json_array('archiver'),1,1,'t','t')");
    db.sqlite.exec("INSERT INTO contributors(id,uid,name,role,created_at,updated_at) VALUES ('p','123','Up','author','t','t')");
    db.sqlite.prepare("INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_uid,uploader_name,chapter_notes_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run("v", s.id, "BV1234567890", "V", "123", "Up", JSON.stringify({ authorName: "Up", authorUid: "123", items: [] }), "t", "t");
    db.sqlite.exec("INSERT INTO clips(id,bvid,title,uploader_uid,uploader_name,created_at,updated_at) VALUES ('c','BV1234567890','C','123','Up','t','t')");
    const tables = ["tracked_ups", "contributors", "stream_videos", "clips"];
    const snapshot = () => tables.map(table => db.sqlite.prepare(`SELECT * FROM ${table}`).all());
    const before = snapshot();
    expect((await req("PATCH", "/blocklist/uid/123", { reason: "  updated  " })).item).toEqual({ ...entry, reason: "updated" });
    expect(snapshot()).toEqual(before);
    expect((await req("PATCH", "/blocklist/uid/123", { reason: null })).item).toEqual({ ...entry, reason: null });
    expect((await req("PATCH", "/blocklist/uid/123", { reason: "   " })).item).toEqual({ ...entry, reason: null });
    expect(snapshot()).toEqual(before);
    await req("PATCH", "/blocklist/uid/999", { reason: "x" }, 404);
    await req("PATCH", "/blocklist/other/123", { reason: "x" }, 400);
    await req("PATCH", "/blocklist/uid/not-a-uid", { reason: "x" }, 400);
    await req("PATCH", "/blocklist/bvid/invalid", { reason: "x" }, 400);
    await req("PATCH", "/blocklist/uid/123", { reason: "x", extra: true }, 400);
  } finally { db.close(); }
});
it("lists blocklist entries newest first", async () => {
  const { db, req } = setup();
  try {
    db.sqlite.exec("INSERT INTO blocklist(target_type,target_value,reason,created_at) VALUES ('uid','1',NULL,'2026-01-01T00:00:00.000Z'),('bvid','BV1234567890',NULL,'2026-03-01T00:00:00.000Z'),('uid','2',NULL,'2026-02-01T00:00:00.000Z')");
    expect((await req("GET", "/blocklist")).items.map((item: { targetValue: string }) => item.targetValue)).toEqual(["BV1234567890", "2", "1"]);
    expect((await req("GET", "/blocklist?targetType=uid")).items.map((item: { targetValue: string }) => item.targetValue)).toEqual(["2", "1"]);
  } finally { db.close(); }
});
