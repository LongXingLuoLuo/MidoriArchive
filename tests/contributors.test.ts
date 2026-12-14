import { afterEach, expect, it } from "bun:test";
import { app } from "../src/server/index";
import { setBilibiliFetcherForTest } from "../src/server/services/bilibili";
import { createTestDb } from "./helpers/testDb";

afterEach(() => setBilibiliFetcherForTest());
it("manages contributors, profile sync, fallback, and public about", async () => {
  const database = createTestDb();
  try {
    let risk = false; let name = "昵称";
    setBilibiliFetcherForTest((async () => risk ? Response.json({ code: -352 }) :
      Response.json({ code: 0, data: { card: { name, face: "http://example.com/avatar.jpg" } } })) as typeof fetch);
    const env = { db: database.db, sqlite: database.sqlite, DEV_BYPASS_ACCESS: "true" };
    const request = async (method: string, path: string, data?: unknown) => {
      const response = await app.request(`/api/admin${path}`, { method, ...(data === undefined ? {} : {
        headers: { "content-type": "application/json" }, body: JSON.stringify(data),
      }) }, env); return { status: response.status, json: await response.json() as any };
    };
    const user = await request("POST", "/contributors", { uid: "123", role: "校对" });
    expect(user.status).toBe(201); expect(user.json.item).toMatchObject({ uid: "123", name: "昵称", avatarUrl: "https://example.com/avatar.jpg" });
    expect((await request("POST", "/contributors", { uid: "123", name: "duplicate" })).status).toBe(409);
    const manual = await request("POST", "/contributors", { name: "手动", contributionNote: "感谢" });
    expect(manual.status).toBe(201); expect(manual.json.item.uid).toBeNull();
    expect((await request("POST", `/contributors/${manual.json.item.id}/sync`)).status).toBe(400);
    expect((await request("POST", "/contributors", {})).status).toBe(400);
    risk = true; expect((await request("POST", "/contributors", { uid: "456" })).status).toBe(502);
    expect((await request("POST", "/contributors", { uid: "456", name: "兜底" })).status).toBe(201);
    risk = false; name = "新昵称";
    expect((await request("POST", `/contributors/${user.json.item.id}/sync`)).json.item.name).toBe("新昵称");
    expect((await request("GET", "/contributors?q=感谢")).json.items).toHaveLength(1);
    expect((await request("PATCH", `/contributors/${manual.json.item.id}`, { name: "" })).status).toBe(400);
    await request("POST", "/tracked-ups", { uid: "789", roles: ["archiver"] });
    await request("POST", "/tracked-ups", { uid: "790", roles: ["clipper"], showInThanks: false });
    const publicResponse = await app.request("/api/public/about", {}, { db: database.db, sqlite: database.sqlite });
    const about = await publicResponse.json() as any;
    expect(publicResponse.status).toBe(200); expect(about.site.purpose).toBeTruthy();
    expect(about.contributors).toHaveLength(3); expect(about.trackedUps).toHaveLength(1);
    expect(about.trackedUps[0]).toMatchObject({ uid: "789", avatarUrl: "https://example.com/avatar.jpg" });
    expect((await request("POST", "/blocklist", { targetType: "uid", targetValue: "789" })).status).toBe(200);
    expect((await (await app.request("/api/public/about", {}, { db: database.db, sqlite: database.sqlite })).json() as any).trackedUps).toEqual([]);
    expect((await (await app.request("/api/public/about", {}, {})).json() as any).contributors).toEqual([]);
    expect((await request("DELETE", `/contributors/${manual.json.item.id}`)).status).toBe(200);
  } finally { database.close(); }
});
