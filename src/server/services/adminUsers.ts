import { and, eq, gt, isNull } from "drizzle-orm";
import type { AdminUser, AdminUserRecordDto } from "../../shared/types";
import type { DbClient } from "../db";
import { adminLoginCodes, adminUsers } from "../db/schema";
import type { AppBindings } from "../env";
import { recordAdminAudit } from "./adminAudit";
import { fetchBilibiliUserProfile } from "./bilibili";

export class AdminServiceError extends Error { constructor(public status: 400 | 401 | 403 | 404 | 409 | 500, message: string) { super(message); } }
export function parseOwnerUids(env: AppBindings): Set<string> { return new Set((env.ADMIN_OWNER_UIDS ?? "").split(",").map(s => s.trim()).filter(s => /^\d+$/.test(s))); }
export function extractBilibiliUid(input: string): string | null {
  const s = input.trim(); if (/^\d+$/.test(s)) return s;
  try { const u = new URL(s); if ((u.protocol === "https:" || u.protocol === "http:") && u.hostname.toLowerCase() === "space.bilibili.com") return u.pathname.match(/^\/(\d+)(?:\/|$)/)?.[1] ?? null; } catch { /* invalid URL */ } return null;
}
export function resolveActiveAdminUser(db: DbClient, env: AppBindings, uid: string, authMode: "bilibili-qr" | "one-time-code"): AdminUser | null {
  const owner = parseOwnerUids(env).has(uid), row = db.select().from(adminUsers).where(eq(adminUsers.uid, uid)).get();
  if (authMode === "one-time-code") return !owner && row?.role === "editor" && row.isActive === 1 ? { uid, name: row.name, avatarUrl: row.avatarUrl, role: "editor", authMode } : null;
  if (owner) return { uid, name: row?.name ?? `UID ${uid}`, avatarUrl: row?.avatarUrl ?? null, role: "owner", authMode };
  return row?.isActive === 1 ? { uid, name: row.name, avatarUrl: row.avatarUrl, role: row.role === "owner" ? "owner" : "editor", authMode } : null;
}
export async function listAdminUsers(db: DbClient, env: AppBindings): Promise<AdminUserRecordDto[]> {
  const owners = parseOwnerUids(env), rows = db.select().from(adminUsers).all(), codes = db.select().from(adminLoginCodes).where(and(isNull(adminLoginCodes.usedAt), isNull(adminLoginCodes.revokedAt), gt(adminLoginCodes.expiresAt, new Date().toISOString()))).all();
  const items: AdminUserRecordDto[] = rows.map(row => ({ ...row, role: owners.has(row.uid) || row.role === "owner" ? "owner" : "editor", isActive: owners.has(row.uid) || row.isActive === 1, isEnvOwner: owners.has(row.uid), activeLoginCodeExpiresAt: codes.filter(c => c.targetUid === row.uid).reduce<string | null>((a, c) => !a || c.expiresAt > a ? c.expiresAt : a, null) }));
  for (const uid of owners) if (!rows.some(r => r.uid === uid)) items.push({ uid, name: `UID ${uid}`, avatarUrl: null, role: "owner", isActive: true, isEnvOwner: true, note: null, lastLoginAt: null, activeLoginCodeExpiresAt: null, createdAt: "", updatedAt: "" });
  return items.sort((a, b) => (a.isEnvOwner ? 0 : a.role === "owner" ? 1 : 2) - (b.isEnvOwner ? 0 : b.role === "owner" ? 1 : 2) || b.createdAt.localeCompare(a.createdAt));
}
export async function createCollaborator(db: DbClient, env: AppBindings, actor: AdminUser, input: { uid: string; name?: string | null; note?: string | null; isActive?: boolean }, profileFetcher: typeof fetchBilibiliUserProfile = fetchBilibiliUserProfile) {
  const uid = extractBilibiliUid(input.uid); if (!uid) throw new AdminServiceError(400, "无效的 B 站 UID");
  if (parseOwnerUids(env).has(uid) || db.select().from(adminUsers).where(eq(adminUsers.uid, uid)).get()) throw new AdminServiceError(409, "管理员已存在");
  let name = input.name?.trim() ?? "", avatarUrl: string | null = null;
  try { const profile = await profileFetcher(uid); name = profile.name || name; avatarUrl = profile.avatarUrl; } catch { if (!name) throw new AdminServiceError(400, "拉取 B 站用户资料失败，请手动填写昵称兜底"); }
  if (!name) throw new AdminServiceError(400, "请填写昵称");
  const now = new Date().toISOString(), isActive = input.isActive ?? true, note = input.note ?? null;
  db.transaction(tx => { tx.insert(adminUsers).values({ uid, name, avatarUrl, role: "editor", isActive: isActive ? 1 : 0, note, createdAt: now, updatedAt: now }).run(); recordAdminAudit(tx, { actor, action: "admin_user.create", targetType: "admin_user", targetId: uid, targetLabel: name, detail: { role: "editor", isActive, note } }); });
  return (await listAdminUsers(db, env)).find(r => r.uid === uid)!;
}
export async function updateAdminUserRecord(db: DbClient, env: AppBindings, actor: AdminUser, uid: string, input: { name?: string; note?: string | null; isActive?: boolean }) {
  const owner = parseOwnerUids(env).has(uid);
  if (input.isActive === false && (owner || actor.uid === uid)) throw new AdminServiceError(403, "禁止禁用主管理员或当前用户");
  const now = new Date().toISOString();
  db.transaction(tx => {
    const row = tx.select().from(adminUsers).where(eq(adminUsers.uid, uid)).get();
    if (!row && !owner) throw new AdminServiceError(404, "管理员不存在");
    const name = input.name?.trim() || row?.name || `UID ${uid}`;
    if (!row) tx.insert(adminUsers).values({ uid, name, role: "owner", isActive: 1, note: input.note ?? null, createdAt: now, updatedAt: now }).run();
    else tx.update(adminUsers).set({ name, note: input.note === undefined ? row.note : input.note, isActive: owner ? 1 : input.isActive === undefined ? row.isActive : input.isActive ? 1 : 0, updatedAt: now }).where(eq(adminUsers.uid, uid)).run();
    recordAdminAudit(tx, { actor, action: "admin_user.update", targetType: "admin_user", targetId: uid, targetLabel: name, detail: { ...input } });
  });
  return (await listAdminUsers(db, env)).find(r => r.uid === uid)!;
}
export function deleteAdminUserRecord(db: DbClient, env: AppBindings, actor: AdminUser, uid: string) {
  if (parseOwnerUids(env).has(uid) || actor.uid === uid) throw new AdminServiceError(403, "禁止删除主管理员或当前用户");
  db.transaction(tx => { const row = tx.select().from(adminUsers).where(eq(adminUsers.uid, uid)).get(); if (!row) throw new AdminServiceError(404, "管理员不存在"); tx.delete(adminUsers).where(eq(adminUsers.uid, uid)).run(); recordAdminAudit(tx, { actor, action: "admin_user.delete", targetType: "admin_user", targetId: uid, targetLabel: row.name }); });
}
export function upsertBilibiliLoginUser(db: DbClient, env: AppBindings, profile: { uid: string; name: string; avatarUrl: string | null }): AdminUser | null {
  return db.transaction(tx => { const now = new Date().toISOString(), owner = parseOwnerUids(env).has(profile.uid), row = tx.select().from(adminUsers).where(eq(adminUsers.uid, profile.uid)).get();
    if (!owner && (!row || row.isActive !== 1)) return null;
    if (owner) tx.insert(adminUsers).values({ ...profile, role: "owner", isActive: 1, lastLoginAt: now, createdAt: now, updatedAt: now }).onConflictDoUpdate({ target: adminUsers.uid, set: { name: profile.name, avatarUrl: profile.avatarUrl, role: "owner", isActive: 1, lastLoginAt: now, updatedAt: now } }).run();
    else tx.update(adminUsers).set({ name: profile.name, avatarUrl: profile.avatarUrl, lastLoginAt: now, updatedAt: now }).where(eq(adminUsers.uid, profile.uid)).run();
    const user: AdminUser = { ...profile, role: owner || row?.role === "owner" ? "owner" : "editor", authMode: "bilibili-qr" };
    recordAdminAudit(tx, { actor: user, action: "auth.bilibili_login", targetType: "auth", targetId: profile.uid, targetLabel: profile.name }); return user;
  });
}
