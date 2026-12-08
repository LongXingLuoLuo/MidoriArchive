import { randomUUID } from "node:crypto";
import { and, count, desc, eq, gte, lte, or, sql } from "drizzle-orm";
import type { AdminAuditLogListResponse, AdminAuditTargetType, AdminUser } from "../../shared/types";
import type { DbClient, DbTransaction } from "../db";
import { adminAuditLogs } from "../db/schema";

const secretKey = /(^|_|-)(code|pass|password|secret|token|cookie|sessdata|csrf|passphrase|apikey|api_key)($|_|-)|^(code|pass|password|secret|token|cookie|sessdata|csrf|apikey|apiKey|gatewayToken|llmApiKey|adminApiToken|publicApiKey|biliGatewayToken|accessToken|authToken)$/i;
function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([key]) => !secretKey.test(key)).map(([key, item]) => [key, sanitize(item)]));
  return value;
}
export function recordAdminAudit(db: DbClient | DbTransaction, input: { actor: AdminUser; action: string; targetType: AdminAuditTargetType; targetId?: string | null; targetLabel: string; detail?: Record<string, unknown> | null }): void {
  db.insert(adminAuditLogs).values({ id: randomUUID(), actorUid: input.actor.uid, actorName: input.actor.name, actorRole: input.actor.role, actorAuthMode: input.actor.authMode, action: input.action, targetType: input.targetType, targetId: input.targetId ?? null, targetLabel: input.targetLabel, detailJson: input.detail ? JSON.stringify(sanitize(input.detail)) : null, createdAt: new Date().toISOString() }).run();
}
export async function listAdminAuditLogs(db: DbClient, params: { actorUid?: string; targetType?: AdminAuditTargetType; action?: string; from?: string; to?: string; q?: string; page?: number; pageSize?: number }): Promise<AdminAuditLogListResponse> {
  const page = Math.max(1, Math.trunc(params.page ?? 1) || 1), pageSize = Math.min(100, Math.max(1, Math.trunc(params.pageSize ?? 30) || 30));
  const date = (s: string, end: boolean) => /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T${end ? "23:59:59.999" : "00:00:00.000"}Z` : s;
  const q = params.q?.toLowerCase();
  const where = and(params.actorUid ? eq(adminAuditLogs.actorUid, params.actorUid) : undefined, params.targetType ? eq(adminAuditLogs.targetType, params.targetType) : undefined, params.action ? eq(adminAuditLogs.action, params.action) : undefined, params.from ? gte(adminAuditLogs.createdAt, date(params.from, false)) : undefined, params.to ? lte(adminAuditLogs.createdAt, date(params.to, true)) : undefined, q ? or(sql`instr(lower(${adminAuditLogs.actorName}), ${q}) > 0`, sql`instr(lower(${adminAuditLogs.targetLabel}), ${q}) > 0`, sql`instr(lower(${adminAuditLogs.targetId}), ${q}) > 0`) : undefined);
  const rows = db.select().from(adminAuditLogs).where(where).orderBy(desc(adminAuditLogs.createdAt), desc(adminAuditLogs.id)).limit(pageSize).offset((page - 1) * pageSize).all();
  const total = db.select({ value: count() }).from(adminAuditLogs).where(where).get()?.value ?? 0;
  return { items: rows.map(row => { let detailJson: Record<string, unknown> | null = null; try { const v: unknown = JSON.parse(row.detailJson ?? "null"); if (v && typeof v === "object" && !Array.isArray(v)) detailJson = v as Record<string, unknown>; } catch { /* malformed historical data */ } return { ...row, actorRole: row.actorRole as AdminUser["role"], actorAuthMode: row.actorAuthMode as AdminUser["authMode"], targetType: row.targetType as AdminAuditTargetType, detailJson }; }), total, page, pageSize };
}
