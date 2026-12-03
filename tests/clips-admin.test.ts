import { afterEach, expect, it } from "bun:test";
import { app } from "../src/server/index";
import { setBilibiliFetcherForTest } from "../src/server/services/bilibili";
import { createTestDb } from "./helpers/testDb";

afterEach(() => setBilibiliFetcherForTest());

it("creates, merges, lists, updates and deletes admin clips", async () => {
  const db = createTestDb();
  try {
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: {
      title: "Clip", pubdate: 1, owner: { name: "Up", mid: 42 },
      pages: [{ page: 1, part: "One", duration: 12 }, { page: 2, part: "Two", duration: 8 }],
    } })) as typeof fetch);
    const req = async (method: string, path: string, body?: unknown, status = 200) => {
      const response = await app.request(`/api/admin${path}`, { method, ...(body === undefined ? {} : {
        headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      }) }, { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" });
      const data = await response.json() as any;
      expect(response.status, JSON.stringify(data)).toBe(status);
      return data;
    };
    const work = (await req("POST", "/works", { title: "Work", category: "series" }, 201)).item;
    const other = (await req("POST", "/works", { title: "Other", category: "series" }, 201)).item;
    const stream = (await req("POST", "/streams", { title: "Stream", streamDate: "2026-01-01" }, 201)).item;
    const created = await req("POST", "/clips", { bvid: "https://www.bilibili.com/video/BV1234567890?x=1", workId: work.id }, 201);
    expect(created).toMatchObject({ merged: false, item: { bvid: "BV1234567890", workId: work.id, durationSec: 20 } });
    expect((await req("GET", `/clips?workId=${work.id}`)).items).toMatchObject([{ id: created.item.id }]);
    const publicResponse = await app.request(`/api/public/works/${work.slug}`, {}, { db: db.db, sqlite: db.sqlite });
    expect(publicResponse.status).toBe(200);
    expect((await publicResponse.json() as any).item.clips).toMatchObject([{ id: created.item.id }]);
    const merged = await req("POST", "/clips", { bvid: "BV1234567890", streamId: stream.id, title: "Manual", uploaderName: "Up" });
    expect(merged).toMatchObject({ merged: true, item: { id: created.item.id, workId: work.id, streamId: stream.id } });
    expect((await req("GET", `/clips?streamId=${stream.id}`)).items).toHaveLength(1);
    expect((await req("PATCH", `/clips/${created.item.id}`, { availability: "broken", workId: other.id })).item)
      .toMatchObject({ availability: "broken", workId: other.id });
    await req("PATCH", `/clips/${created.item.id}`, { workId: "missing" }, 400);
    await req("DELETE", `/clips/${created.item.id}`);
    await req("DELETE", `/clips/${created.item.id}`, undefined, 404);
  } finally { db.close(); }
});

it("validates associations and blocks both BVID and uploader UID", async () => {
  const db = createTestDb();
  try {
    const req = async (body: unknown, status: number) => {
      const response = await app.request("/api/admin/clips", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, { db: db.db, sqlite: db.sqlite, DEV_BYPASS_ACCESS: "true" });
      const data = await response.json() as any;
      expect(response.status, JSON.stringify(data)).toBe(status);
      return data;
    };
    const noLinks = await req({ bvid: "BV1234567890", workId: null, streamId: null }, 400);
    expect(noLinks.error).toBe("请至少关联一部作品或一场直播");
    await req({ bvid: "bad", workId: "w" }, 400);
    await req({ bvid: "BV1234567890", workId: "missing" }, 400);
    db.sqlite.exec("INSERT INTO works(id,slug,category,title,created_at,updated_at) VALUES ('w','w','series','Work','t','t')");
    db.sqlite.exec("INSERT INTO blocklist(target_type,target_value,created_at) VALUES ('bvid','BV1234567890','t'),('uid','42','t')");
    await req({ bvid: "BV1234567890", workId: "w", title: "Clip", uploaderName: "Up" }, 409);
    await req({ bvid: "BV1234567891", workId: "w", title: "Clip", uploaderName: "Up", uploaderUid: "42" }, 409);
    setBilibiliFetcherForTest((async () => Response.json({ code: 0, data: { title: "Clip", owner: { name: "Up", mid: 42 }, pages: [] } })) as typeof fetch);
    await req({ bvid: "BV1234567891", workId: "w" }, 409);
  } finally { db.close(); }
});
