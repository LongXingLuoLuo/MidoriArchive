import { createHash, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import type { AdminUser } from "../../shared/types";
import { getRequestDb, getRuntimeEnv, type AppEnv } from "../env";
import { clearSessionCookieHeader, createSessionCookieHeader, getClientIp, getSessionSecret, isSecureRequest, resolveSessionAdminUser } from "../middleware/auth";
import { recordAdminAudit } from "../services/adminAudit";
import { redeemEditorLoginCode } from "../services/adminLoginCodes";
import { AdminServiceError, upsertBilibiliLoginUser } from "../services/adminUsers";
import { checkAuthRateLimit, clearAuthRateLimit, generateBilibiliQrCode, pollBilibiliQrCode } from "../services/bilibiliAuth";

export const authRoutes = new Hono<AppEnv>();
authRoutes.get("/session", c => {
  const { user } = resolveSessionAdminUser(c);
  c.header("Cache-Control", "no-store");
  return c.json({ ok: true, user });
});
authRoutes.post("/bilibili/qr", async c => {
  if (!checkAuthRateLimit("qr", getClientIp(c), true)) return c.json({ ok: false, error: "请求过于频繁，请稍后再试" }, 429);
  try { return c.json({ ok: true, ...await generateBilibiliQrCode() }); } catch { return c.json({ ok: false, error: "获取 B 站登录二维码失败" }, 502); }
});
authRoutes.get("/bilibili/poll", async c => {
  const key = c.req.query("qrcodeKey")?.trim(); if (!key) return c.json({ ok: false, error: "缺少二维码标识" }, 400);
  const env = getRuntimeEnv(c), db = getRequestDb(c); if (!db || !getSessionSecret(env)) return c.json({ ok: false, error: "服务配置不可用" }, 500);
  let result; try { result = await pollBilibiliQrCode(key); } catch { return c.json({ ok: false, error: "查询 B 站登录状态失败" }, 502); }
  if (result.status !== "confirmed") return c.json({ ok: true, status: result.status });
  const user = upsertBilibiliLoginUser(db, env, result.profile);
  if (!user) return c.json({ ok: false, error: `当前 B 站账号（UID: ${result.profile.uid}）未获后台授权，请将该 UID 发给站长添加白名单` }, 403);
  c.header("Set-Cookie", createSessionCookieHeader({ uid: user.uid, authMode: "bilibili-qr" }, env, isSecureRequest(c)));
  return c.json({ ok: true, status: "confirmed", user });
});
authRoutes.post("/one-time-login", async c => {
  const body = await c.req.json().catch(() => null) as { code?: unknown } | null;
  if (typeof body?.code !== "string" || !body.code.trim()) return c.json({ ok: false, error: "请输入一次性登录码" }, 400);
  const ip = getClientIp(c), env = getRuntimeEnv(c), db = getRequestDb(c);
  if (!checkAuthRateLimit("one-time-code", ip, false)) return c.json({ ok: false, error: "请求过于频繁，请稍后再试" }, 429);
  if (!db || !getSessionSecret(env)) return c.json({ ok: false, error: "服务配置不可用" }, 500);
  try { const user = redeemEditorLoginCode(db, env, body.code); clearAuthRateLimit("one-time-code", ip); c.header("Set-Cookie", createSessionCookieHeader({ uid: user.uid, authMode: "one-time-code" }, env, isSecureRequest(c))); return c.json({ ok: true, user }); }
  catch (e) { if (e instanceof AdminServiceError && (e.status === 401 || e.status === 403)) { checkAuthRateLimit("one-time-code", ip, true); return c.json({ ok: false, error: e.message }, e.status); } throw e; }
});
authRoutes.post("/emergency-login", async c => {
  const env = getRuntimeEnv(c), password = env.ADMIN_FALLBACK_PASSWORD; if (!password?.trim()) return c.json({ ok: false, error: "未配置应急口令，当前不可使用应急登录" }, 503);
  const body = await c.req.json().catch(() => null) as { password?: unknown } | null, ip = getClientIp(c);
  if (!checkAuthRateLimit("emergency-password", ip, false)) return c.json({ ok: false, error: "请求过于频繁，请稍后再试" }, 429);
  const hash = (s: string) => createHash("sha256").update(s).digest();
  if (typeof body?.password !== "string" || !timingSafeEqual(hash(body.password), hash(password))) { checkAuthRateLimit("emergency-password", ip, true); return c.json({ ok: false, error: "应急口令不正确" }, 401); }
  if (!getSessionSecret(env)) return c.json({ ok: false, error: "服务配置不可用" }, 500);
  clearAuthRateLimit("emergency-password", ip);
  const user: AdminUser = { uid: null, name: "主管理员（应急）", avatarUrl: null, role: "owner", authMode: "emergency-password" }, db = getRequestDb(c);
  if (db) recordAdminAudit(db, { actor: user, action: "auth.emergency_login", targetType: "auth", targetId: user.uid, targetLabel: user.name });
  c.header("Set-Cookie", createSessionCookieHeader({ uid: null, authMode: "emergency-password" }, env, isSecureRequest(c))); return c.json({ ok: true, user });
});
authRoutes.post("/logout", c => { c.header("Set-Cookie", clearSessionCookieHeader(isSecureRequest(c))); return c.json({ ok: true }); });
