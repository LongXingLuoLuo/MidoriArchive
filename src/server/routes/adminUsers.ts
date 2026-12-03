import { Hono } from "hono";
import { z } from "zod";
import { getRequestDb, getRuntimeEnv, type AppEnv } from "../env";
import { requireOwner } from "../middleware/auth";
import { issueEditorLoginCode, revokeEditorLoginCodes } from "../services/adminLoginCodes";
import { AdminServiceError, createCollaborator, deleteAdminUserRecord, listAdminUsers, updateAdminUserRecord } from "../services/adminUsers";

export const adminUsersRoutes = new Hono<AppEnv>();
adminUsersRoutes.use("*", requireOwner);
adminUsersRoutes.onError((error, c) => { if (error instanceof AdminServiceError) return c.json({ ok: false, error: error.message }, error.status); throw error; });
const createSchema = z.object({ uid: z.string(), name: z.string().nullable().optional(), note: z.string().nullable().optional(), isActive: z.boolean().optional() }).strict();
const updateSchema = z.object({ name: z.string().trim().min(1).optional(), note: z.string().nullable().optional(), isActive: z.boolean().optional() }).strict();
const codeSchema = z.object({ ttlMinutes: z.number().int().min(1).max(1440).optional() }).strict();
adminUsersRoutes.get("/", async c => { const db = getRequestDb(c); if (!db) throw new AdminServiceError(500, "数据库不可用"); return c.json({ ok: true, items: await listAdminUsers(db, getRuntimeEnv(c)) }); });
adminUsersRoutes.post("/", async c => { const body = createSchema.safeParse(await c.req.json().catch(() => null)); if (!body.success) return c.json({ ok: false, error: "请求参数无效" }, 400); const db = getRequestDb(c); if (!db) throw new AdminServiceError(500, "数据库不可用"); return c.json({ ok: true, item: await createCollaborator(db, getRuntimeEnv(c), c.get("adminUser")!, body.data) }, 201); });
adminUsersRoutes.patch("/:uid", async c => { const body = updateSchema.safeParse(await c.req.json().catch(() => null)); if (!body.success) return c.json({ ok: false, error: "请求参数无效" }, 400); const db = getRequestDb(c); if (!db) throw new AdminServiceError(500, "数据库不可用"); return c.json({ ok: true, item: await updateAdminUserRecord(db, getRuntimeEnv(c), c.get("adminUser")!, c.req.param("uid"), body.data) }); });
adminUsersRoutes.delete("/:uid", c => { const db = getRequestDb(c); if (!db) throw new AdminServiceError(500, "数据库不可用"); const uid = c.req.param("uid"); deleteAdminUserRecord(db, getRuntimeEnv(c), c.get("adminUser")!, uid); return c.json({ ok: true, deletedUid: uid }); });
adminUsersRoutes.post("/:uid/login-code", async c => { const text = await c.req.text(); let raw: unknown = {}; try { if (text.trim()) raw = JSON.parse(text); } catch { return c.json({ ok: false, error: "请求参数无效" }, 400); } const body = codeSchema.safeParse(raw); if (!body.success) return c.json({ ok: false, error: "请求参数无效" }, 400); const db = getRequestDb(c); if (!db) throw new AdminServiceError(500, "数据库不可用"); return c.json({ ok: true, item: issueEditorLoginCode(db, getRuntimeEnv(c), c.get("adminUser")!, c.req.param("uid"), body.data.ttlMinutes) }, 201); });
adminUsersRoutes.delete("/:uid/login-code", c => { const db = getRequestDb(c); if (!db) throw new AdminServiceError(500, "数据库不可用"); return c.json({ ok: true, ...revokeEditorLoginCodes(db, c.get("adminUser")!, c.req.param("uid")) }); });
