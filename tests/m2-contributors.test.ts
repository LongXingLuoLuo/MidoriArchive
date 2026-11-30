import { afterEach, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { setBilibiliFetcherForTest } from "../src/worker/services/bilibili";
import { createTestD1 } from "./helpers/d1Mock";

afterEach(() => setBilibiliFetcherForTest());
it("manages contributors, profile sync, fallback, and public about", async () => {
  const database = createTestD1();
  try {
    let risk = false; let name = "昵称";
    setBilibiliFetcherForTest((async () => risk ? Response.json({ code: -352 }) :
      Response.json({ code: 0, data: { card: { name, face: "http://example.com/avatar.jpg" } } })) as typeof fetch);
    const env = { DB: database.d1, DEV_BYPASS_ACCESS: "true" };
    const request = async (method: string, path: string, data?: unknown) => {
      const response = await app.request(`/api/admin${path}`, { method, ...(data === undefined ? {} : {
        headers: { "content-type": "application/json" }, body: JSON.stringify(data),
      }) }, env); return { status: response.status, json: await response.json() as any };
    };
    const user = await request("POST", "/contributors", { uid: "https://space.bilibili.com/123", role: "校对" });
    expect(user.status).toBe(201); expect(user.json.item).toMatchObject({ uid: "123", name: "昵称", avatarUrl: "https://example.com/avatar.jpg" });
    expect((await request("POST", "/contributors", { uid: "123", name: "duplicate" })).status).toBe(409);
    const manual = await request("POST", "/contributors", { name: "手动", contributionNote: "感谢" });
    expect(manual.status).toBe(201); expect(manual.json.item.uid).toBeNull();
    expect((await request("POST", `/contributors/${manual.json.item.id}/sync`)).status).toBe(400);
    expect((await request("POST", "/contributors", {})).json.error).toBe("请至少填写 B 站 UID 或贡献者名称");
    expect((await request("POST", "/contributors", { name: "bad", linkUrl: "javascript:alert(1)" })).status).toBe(400);
    risk = true; expect((await request("POST", "/contributors", { uid: "456" })).status).toBe(502);
    expect((await request("POST", "/contributors", { uid: "456", name: "兜底" })).status).toBe(201);
    risk = false; name = "新昵称";
    expect((await request("POST", `/contributors/${user.json.item.id}/sync`)).json.item.name).toBe("新昵称");
    expect((await request("GET", "/contributors?q=感谢")).json.items).toHaveLength(1);
    expect((await request("PATCH", `/contributors/${manual.json.item.id}`, { name: "" })).status).toBe(400);
    await request("POST", "/uploaders", { uid: "789" });
    const publicResponse = await app.request("/api/public/about", {}, { DB: database.d1 });
    const about = await publicResponse.json() as any;
    expect(publicResponse.status).toBe(200); expect(about.site.purpose).toBeTruthy();
    expect(about.contributors).toHaveLength(3); expect(about.uploaders[0].avatarUrl).toBe("https://example.com/avatar.jpg");
    expect(about.uploaders[0]).not.toHaveProperty("isTracked");
    expect((await (await app.request("/api/public/about", {}, {})).json() as any).contributors).toEqual([]);
    expect((await request("DELETE", `/contributors/${manual.json.item.id}`)).status).toBe(200);
  } finally { database.sqlite.close(); }
});
