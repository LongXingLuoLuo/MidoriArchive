import { createHmac, randomUUID } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { AdminLoginCodeIssueDto, AdminUser } from "../../shared/types";
import type { DbClient } from "../db";
import { adminLoginCodes, adminUsers } from "../db/schema";
import type { AppBindings } from "../env";
import { getSessionSecret } from "../middleware/auth";
import { recordAdminAudit } from "./adminAudit";
import { AdminServiceError, parseOwnerUids } from "./adminUsers";

const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
function generateCode(): string {
  let chars = "";
  while (chars.length < 28) { const bytes = crypto.getRandomValues(new Uint8Array(32)); for (const byte of bytes) { if (byte < 248) chars += CODE_ALPHABET[byte % 31]; if (chars.length === 28) break; } }
  return `MIDORI-${chars.match(/.{4}/g)!.join("-")}`;
}
export function normalizeLoginCode(raw: string): string { return raw.trim().toUpperCase().replace(/[\s-]+/g, ""); }
export function hashLoginCode(normalized: string, secret: string): string { return createHmac("sha256", secret).update(normalized).digest("hex"); }
function secretFor(env: AppBindings): string { const secret = getSessionSecret(env); if (!secret) throw new AdminServiceError(500, "SESSION_SECRET 未配置或长度不足"); return secret; }
export function issueEditorLoginCode(db: DbClient, env: AppBindings, actor: AdminUser, targetUid: string, ttlMinutes = 15): AdminLoginCodeIssueDto {
  if (!Number.isInteger(ttlMinutes) || ttlMinutes < 1 || ttlMinutes > 1440) throw new AdminServiceError(400, "登录码有效期无效");
  const secret = secretFor(env);
  if (parseOwnerUids(env).has(targetUid)) throw new AdminServiceError(403, "禁止为主管理员生成一次性登录码");
  if (actor.uid && actor.uid === targetUid) throw new AdminServiceError(403, "禁止为当前登录的主管理员自身生成一次性登录码");
  const code = generateCode(), now = new Date().toISOString(), expiresAt = new Date(Date.now() + ttlMinutes * 60000).toISOString();
  db.transaction(tx => {
    const row = tx.select().from(adminUsers).where(eq(adminUsers.uid, targetUid)).get();
    if (!row) throw new AdminServiceError(404, "管理员不存在");
    if (row.role === "owner") throw new AdminServiceError(403, "禁止为主管理员生成一次性登录码");
    if (row.role !== "editor" || row.isActive !== 1) throw new AdminServiceError(400, "仅可为启用状态的协管生成一次性登录码");
    const revokedPreviousCount = tx.update(adminLoginCodes).set({ revokedAt: now }).where(and(eq(adminLoginCodes.targetUid, targetUid), isNull(adminLoginCodes.usedAt), isNull(adminLoginCodes.revokedAt))).returning({ id: adminLoginCodes.id }).all().length;
    tx.insert(adminLoginCodes).values({ id: randomUUID(), targetUid, codeHash: hashLoginCode(normalizeLoginCode(code), secret), issuedByUid: actor.uid, issuedByName: actor.name, expiresAt, createdAt: now }).run();
    recordAdminAudit(tx, { actor, action: "admin_user.issue_login_code", targetType: "admin_user", targetId: targetUid, targetLabel: row.name, detail: { expiresAt, ttlMinutes, revokedPreviousCount } });
  });
  return { targetUid, code, expiresAt };
}
export function revokeEditorLoginCodes(db: DbClient, actor: AdminUser, targetUid: string): { revokedCount: number } {
  return db.transaction(tx => { const row = tx.select().from(adminUsers).where(eq(adminUsers.uid, targetUid)).get(); if (!row) throw new AdminServiceError(404, "管理员不存在");
    const revokedCount = tx.update(adminLoginCodes).set({ revokedAt: new Date().toISOString() }).where(and(eq(adminLoginCodes.targetUid, targetUid), isNull(adminLoginCodes.usedAt), isNull(adminLoginCodes.revokedAt))).returning({ id: adminLoginCodes.id }).all().length;
    recordAdminAudit(tx, { actor, action: "admin_user.revoke_login_code", targetType: "admin_user", targetId: targetUid, targetLabel: row.name, detail: { revokedCount } }); return { revokedCount };
  });
}
export function redeemEditorLoginCode(db: DbClient, env: AppBindings, rawCode: string): AdminUser {
  const hash = hashLoginCode(normalizeLoginCode(rawCode), secretFor(env)), now = new Date().toISOString();
  return db.transaction(tx => {
    const claimed = tx.update(adminLoginCodes).set({ usedAt: now }).where(and(eq(adminLoginCodes.codeHash, hash), isNull(adminLoginCodes.usedAt), isNull(adminLoginCodes.revokedAt), gt(adminLoginCodes.expiresAt, now))).returning().all();
    if (claimed.length !== 1) throw new AdminServiceError(401, "一次性登录码无效、已使用或已过期");
    const uid = claimed[0].targetUid, row = tx.select().from(adminUsers).where(eq(adminUsers.uid, uid)).get();
    if (parseOwnerUids(env).has(uid) || !row || row.role !== "editor" || row.isActive !== 1) throw new AdminServiceError(403, "协管权限已失效");
    tx.update(adminUsers).set({ lastLoginAt: now, updatedAt: now }).where(eq(adminUsers.uid, uid)).run();
    const user: AdminUser = { uid, name: row.name, avatarUrl: row.avatarUrl, role: "editor", authMode: "one-time-code" };
    recordAdminAudit(tx, { actor: user, action: "auth.one_time_login", targetType: "auth", targetId: uid, targetLabel: row.name, detail: { loginCodeId: claimed[0].id } }); return user;
  });
}
