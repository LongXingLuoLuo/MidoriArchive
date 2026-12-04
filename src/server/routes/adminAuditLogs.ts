import { Hono } from "hono";
import { z } from "zod";
import { getRequestDb, type AppEnv } from "../env";
import { requireOwner } from "../middleware/auth";
import { listAdminAuditLogs } from "../services/adminAudit";

export const adminAuditLogsRoutes = new Hono<AppEnv>();
adminAuditLogsRoutes.use("*", requireOwner);
const date = z.string().refine(s => /^\d{4}-\d{2}-\d{2}$/.test(s) ? !Number.isNaN(Date.parse(`${s}T00:00:00.000Z`)) && new Date(`${s}T00:00:00.000Z`).toISOString().startsWith(s) : !Number.isNaN(Date.parse(s)));
const params = z.object({ actorUid: z.string().min(1).optional(), targetType: z.enum(["stream", "work", "video", "clip", "tracked_up", "contributor", "suggestion", "blocklist", "admin_user", "settings", "auth"]).optional(), action: z.string().min(1).optional(), from: date.optional(), to: date.optional(), q: z.string().optional(), page: z.coerce.number().int().min(1).optional(), pageSize: z.coerce.number().int().min(1).max(100).optional() });
adminAuditLogsRoutes.get("/", async c => { const parsed = params.safeParse(c.req.query()); if (!parsed.success) return c.json({ ok: false, error: "查询参数无效" }, 400); const db = getRequestDb(c); if (!db) return c.json({ ok: false, error: "数据库不可用" }, 500); return c.json({ ok: true, ...await listAdminAuditLogs(db, parsed.data) }); });
