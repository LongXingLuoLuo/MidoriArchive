import { afterEach, beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import type { AppBindings } from "../src/server/env";
import { adminUsers, adminLoginCodes, adminAuditLogs } from "../src/server/db/schema";
import { app } from "../src/server/index";
import { createSessionCookieHeader } from "../src/server/middleware/auth";
import { resetAuthRateLimitersForTest, setBilibiliAuthFetcherForTest } from "../src/server/services/bilibiliAuth";
import { setBilibiliFetcherForTest } from "../src/server/services/bilibili";
import { createTestDb } from "./helpers/testDb";

let connection: ReturnType<typeof createTestDb>;
let env: AppBindings;
beforeEach(() => {
  connection = createTestDb();
  env = { db: connection.db, sqlite: connection.sqlite, ADMIN_OWNER_UIDS: "1", SESSION_SECRET: "0123456789abcdef0123456789abcdef" };
  resetAuthRateLimitersForTest();
  setBilibiliFetcherForTest((async () => Response.json({ code: -404 })) as typeof fetch);
});
afterEach(() => { connection.close(); resetAuthRateLimitersForTest(); setBilibiliFetcherForTest(); setBilibiliAuthFetcherForTest(); });
const cookie = (uid: string, authMode: "bilibili-qr" | "one-time-code" = "bilibili-qr") => createSessionCookieHeader({ uid, authMode }, env).split(";")[0];
async function request(method: string, path: string, value?: unknown, session?: string) {
  const response = await app.request(path, { method, headers: { ...(session ? { Cookie: session } : {}), ...(value === undefined ? {} : { "Content-Type": "application/json" }) }, ...(value === undefined ? {} : { body: JSON.stringify(value) }) }, env);
  return { status: response.status, data: await response.json() as any, cookie: response.headers.get("set-cookie") };
}
function seed(uid: string, role = "editor", isActive = 1) {
  const now = new Date().toISOString();
  connection.db.insert(adminUsers).values({ uid, name: `User ${uid}`, role, isActive, createdAt: now, updatedAt: now }).run();
}
const owner = () => cookie("1");
async function issue(uid = "2") { return request("POST", `/api/admin/users/${uid}/login-code`, {}, owner()); }
async function redeem(code: string) { return request("POST", "/api/auth/one-time-login", { code }); }

it("enforces authentication and production bypass rules", async () => {
  expect((await request("GET", "/api/admin/me")).status).toBe(401);
  env.DEV_BYPASS_ACCESS = "true";
  expect((await request("GET", "/api/admin/me")).data.user).toMatchObject({ role: "owner", authMode: "dev-bypass" });
  env.NODE_ENV = "production";
  expect((await request("GET", "/api/admin/me")).status).toBe(401);
});

it("handles QR states and always destroys Bilibili credentials", async () => {
  let state = 86101, uid = 1, navFails = false; const exits: RequestInit[] = [];
  setBilibiliAuthFetcherForTest((async (input, init) => {
    const url = String(input);
    if (url.includes("/generate")) return Response.json({ code: 0, data: { url: "https://example.test/qr", qrcode_key: "key" } });
    if (url.includes("/poll")) return Response.json({ code: 0, data: { code: state, url: "https://example.test/?SESSDATA=temporary&bili_jct=csrfvalue" } });
    if (url.includes("/nav")) return navFails ? new Response("", { status: 500 }) : Response.json({ code: 0, data: { mid: uid, uname: "Owner", face: "http://example.test/a" } });
    if (url.includes("/exit/v2")) { exits.push(init!); return Response.json({ code: 0 }); }
    throw new Error(url);
  }) as typeof fetch);
  expect((await request("POST", "/api/auth/bilibili/qr")).data).toMatchObject({ ok: true, url: "https://example.test/qr", qrcodeKey: "key" });
  for (const [code, status] of [[86101, "pending"], [86090, "scanned"], [86038, "expired"]] as const) {
    state = code; expect((await request("GET", "/api/auth/bilibili/poll?qrcodeKey=key")).data.status).toBe(status);
  }
  state = 0;
  const login = await request("GET", "/api/auth/bilibili/poll?qrcodeKey=key");
  expect(login.status).toBe(200); expect(login.cookie).toContain("HttpOnly");
  expect((await request("GET", "/api/admin/me", undefined, login.cookie!)).data.user).toMatchObject({ role: "owner", authMode: "bilibili-qr" });
  expect(connection.db.select().from(adminUsers).where(eq(adminUsers.uid, "1")).get()?.role).toBe("owner");
  expect(connection.db.select().from(adminAuditLogs).all().some(x => x.action === "auth.bilibili_login")).toBe(true);
  uid = 9;
  const denied = await request("GET", "/api/auth/bilibili/poll?qrcodeKey=key");
  expect(denied.status).toBe(403); expect(denied.data.error).toContain("9");
  navFails = true; expect((await request("GET", "/api/auth/bilibili/poll?qrcodeKey=key")).status).toBe(502);
  expect(exits).toHaveLength(3);
  for (const exit of exits) { expect(exit.method).toBe("POST"); expect(exit.body).toBe("biliCSRF=csrfvalue"); }
});

it("manages collaborators and immediately revokes sessions", async () => {
  expect((await request("POST", "/api/admin/users", { uid: "2", name: "Editor" }, owner())).status).toBe(201);
  expect((await request("PATCH", "/api/admin/users/2", { note: "helper" }, owner())).data.item.note).toBe("helper");
  const login = await redeem((await issue()).data.item.code);
  expect(login.status).toBe(200);
  expect((await request("PATCH", "/api/admin/users/2", { isActive: false }, owner())).status).toBe(200);
  expect((await request("GET", "/api/admin/me", undefined, login.cookie!)).status).toBe(401);
  for (const method of ["PATCH", "DELETE"]) expect((await request(method, "/api/admin/users/1", method === "PATCH" ? { isActive: false } : undefined, owner())).status).toBe(403);
  expect((await request("DELETE", "/api/admin/users/2", undefined, owner())).status).toBe(200);
});

it("prohibits owner codes, hashes codes, revokes previous and prevents concurrent replay", async () => {
  seed("2"); seed("3", "owner");
  expect((await issue("1")).status).toBe(403);
  expect((await issue("3")).status).toBe(403);
  const dbOwner = cookie("3");
  expect((await request("POST", "/api/admin/users/3/login-code", {}, dbOwner)).status).toBe(403);
  const first = await issue(), second = await issue();
  expect(first.status).toBe(201); expect(second.data.item.code).toStartWith("MIDORI-");
  const raw = second.data.item.code as string;
  expect(JSON.stringify(connection.db.select().from(adminLoginCodes).all())).not.toContain(raw);
  const list = await request("GET", "/api/admin/users", undefined, owner());
  expect(list.data.items.find((x: any) => x.uid === "2").activeLoginCodeExpiresAt).toBeTruthy();
  expect(JSON.stringify(list.data)).not.toContain(raw);
  expect((await redeem(first.data.item.code)).status).toBe(401);
  const attempts = await Promise.all([redeem(raw), redeem(raw)]);
  expect(attempts.map(x => x.status).sort()).toEqual([200, 401]);
  expect((await redeem(raw)).status).toBe(401);
  expect(JSON.stringify(connection.db.select().from(adminAuditLogs).all())).not.toContain(raw);
});

it("rejects expired, revoked and disabled editor codes and throttles failures", async () => {
  seed("2");
  let code = (await issue()).data.item.code;
  connection.db.update(adminLoginCodes).set({ expiresAt: "2000-01-01T00:00:00.000Z" }).run();
  expect((await redeem(code)).status).toBe(401);
  code = (await issue()).data.item.code;
  await request("DELETE", "/api/admin/users/2/login-code", undefined, owner());
  expect((await redeem(code)).status).toBe(401);
  code = (await issue()).data.item.code;
  await request("PATCH", "/api/admin/users/2", { isActive: false }, owner());
  expect((await redeem(code)).status).toBe(403);
  resetAuthRateLimitersForTest();
  for (let i = 0; i < 5; i++) expect((await redeem("invalid")).status).toBe(401);
  expect((await redeem("invalid")).status).toBe(429);
});

it("supports rate-limited emergency login and logout without logging secrets", async () => {
  expect((await request("POST", "/api/auth/emergency-login", { password: "x" })).status).toBe(503);
  env.ADMIN_FALLBACK_PASSWORD = "emergency-secret";
  for (let i = 0; i < 5; i++) expect((await request("POST", "/api/auth/emergency-login", { password: "wrong" })).status).toBe(401);
  expect((await request("POST", "/api/auth/emergency-login", { password: env.ADMIN_FALLBACK_PASSWORD })).status).toBe(429);
  resetAuthRateLimitersForTest();
  const login = await request("POST", "/api/auth/emergency-login", { password: env.ADMIN_FALLBACK_PASSWORD });
  expect(login.data.user).toMatchObject({ role: "owner", authMode: "emergency-password" });
  expect((await request("GET", "/api/admin/me", undefined, login.cookie!)).status).toBe(200);
  const logout = await request("POST", "/api/auth/logout");
  expect(logout.cookie).toContain("Max-Age=0");
  const logs = JSON.stringify(connection.db.select().from(adminAuditLogs).all());
  expect(logs).toContain("auth.emergency_login"); expect(logs).not.toContain(env.ADMIN_FALLBACK_PASSWORD); expect(logs).not.toContain(login.cookie!);
});

it("enforces owner-only settings, users and logs while auditing editor catalog writes", async () => {
  seed("2"); const editor = cookie("2");
  for (const path of ["/settings/work-lookup", "/settings/stream-quick-tags", "/settings/clip-filter"]) for (const method of ["GET", "PUT", "DELETE"]) {
    expect((await request(method, `/api/admin${path}`, method === "PUT" ? {} : undefined, editor)).status).toBe(403);
    if (method === "GET") expect((await request(method, `/api/admin${path}`, undefined, owner())).status).toBe(200);
  }
  for (const path of ["/api/admin/users", "/api/admin/users/2/login-code", "/api/admin/audit-logs"]) expect((await request("GET", path, undefined, editor)).status).toBe(403);
  expect((await request("GET", "/api/admin/works", undefined, editor)).status).toBe(200);
  const work = await request("POST", "/api/admin/works", { title: "Audit Work", category: "anime" }, editor);
  expect(work.status).toBe(201);
  const logs = await request("GET", "/api/admin/audit-logs?targetType=work&actorUid=2&action=work.create&q=Audit&page=1&pageSize=5", undefined, owner());
  expect(logs.data).toMatchObject({ total: 1, page: 1, pageSize: 5, items: [{ actorRole: "editor", action: "work.create", targetId: work.data.item.id }] });
});

it("records only successfully created works in batch audit snapshots", async () => {
  const first = await request("POST", "/api/admin/works", { title: "已有作品", category: "anime", externalRef: "bangumi:123" }, owner());
  expect(first.status).toBe(201);
  const batch = await request("POST", "/api/admin/works/batch", { items: [
    { title: "已有作品", category: "anime", externalRef: "bangumi:123" },
    { title: "新作品甲", category: "anime" },
    { title: "新作品乙", category: "game" },
  ] }, owner());
  expect(batch.status).toBe(201);
  const logs = await request("GET", "/api/admin/audit-logs?action=work.batch_create", undefined, owner());
  expect(logs.data.items).toHaveLength(1);
  expect(logs.data.items[0]).toMatchObject({
    targetLabel: "新作品甲、新作品乙",
    detailJson: {
      createdIds: batch.data.created.map((item: { id: string }) => item.id),
      createdWorks: batch.data.created.map((item: { id: string; title: string }) => ({ id: item.id, title: item.title })),
      existingCount: 1,
    },
  });
  const existingOnly = await request("POST", "/api/admin/works/batch", { items: [
    { title: "已有作品", category: "anime", externalRef: "bangumi:123" },
  ] }, owner());
  expect(existingOnly.status).toBe(201);
  const allLogs = await request("GET", "/api/admin/audit-logs?action=work.batch_create", undefined, owner());
  expect(allLogs.data.items.some((log: { targetLabel: string; detailJson: unknown }) =>
    log.targetLabel === "未创建作品" && JSON.stringify(log.detailJson) === JSON.stringify({ createdIds: [], createdWorks: [], existingCount: 1 }),
  )).toBe(true);
});
