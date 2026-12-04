import { createHmac, timingSafeEqual } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import type { AdminAuthMode, AdminUser } from "../../shared/types";
import { getRequestDb, getRuntimeEnv, type AppBindings, type AppEnv } from "../env";
import { resolveActiveAdminUser } from "../services/adminUsers";

export const SESSION_COOKIE_NAME = "midori_admin_session";
const ttl = 30 * 24 * 60 * 60;
export interface SessionPayload { uid: string | null; authMode: AdminAuthMode; iat: number; exp: number }
export function getSessionSecret(env: AppBindings): string | null { const secret = env.SESSION_SECRET?.trim(); return secret ? env.NODE_ENV === "production" && secret.length < 16 ? null : secret : env.NODE_ENV !== "production" ? "dev-only-midori-session-secret-not-for-prod" : null; }
export function createSessionCookieHeader(payload: { uid: string | null; authMode: AdminAuthMode }, env: AppBindings, isSecure = false): string {
  const secret = getSessionSecret(env); if (!secret) throw new Error("SESSION_SECRET 未配置或长度不足");
  const iat = Math.floor(Date.now() / 1000), value = Buffer.from(JSON.stringify({ ...payload, iat, exp: iat + ttl })).toString("base64url");
  const signature = createHmac("sha256", secret).update(value).digest("base64url");
  return `${SESSION_COOKIE_NAME}=${value}.${signature}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${ttl}${isSecure ? "; Secure" : ""}`;
}
export function clearSessionCookieHeader(isSecure = false): string { return `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${isSecure ? "; Secure" : ""}`; }
export function verifySessionCookie(cookieHeader: string | undefined, env: AppBindings): SessionPayload | null {
  const secret = getSessionSecret(env), value = cookieHeader?.split(";").map(s => s.trim()).find(s => s.startsWith(`${SESSION_COOKIE_NAME}=`))?.slice(SESSION_COOKIE_NAME.length + 1);
  if (!secret || !value) return null;
  try { const [data, signature, extra] = value.split("."); if (!data || !signature || extra || !/^[A-Za-z0-9_-]+$/.test(signature)) return null;
    const expected = createHmac("sha256", secret).update(data).digest(), actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const p = JSON.parse(Buffer.from(data, "base64url").toString()) as SessionPayload, now = Math.floor(Date.now() / 1000);
    if (!(p.uid === null || typeof p.uid === "string") || !["bilibili-qr", "one-time-code", "emergency-password"].includes(p.authMode) || !Number.isInteger(p.iat) || !Number.isInteger(p.exp) || p.iat > now || p.exp <= now || p.exp - p.iat > ttl) return null;
    return p;
  } catch { return null; }
}
export function isSecureRequest(c: Context<AppEnv>): boolean { const env = getRuntimeEnv(c); return env.NODE_ENV === "production" || (env.TRUST_PROXY === "true" && c.req.header("X-Forwarded-Proto") === "https") || c.req.url.startsWith("https://"); }
export function getClientIp(c: Context<AppEnv>): string {
  const { TRUST_PROXY, peerIp } = getRuntimeEnv(c);
  const forwardedIp = TRUST_PROXY === "true"
    ? c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() || c.req.header("X-Real-IP")?.trim()
    : undefined;
  return (forwardedIp || peerIp || "direct").replace(/^::ffff:/i, "");
}
export function resolveSessionAdminUser(c: Context<AppEnv>): { user: AdminUser | null; cookiePresent: boolean } {
  const env = getRuntimeEnv(c), header = c.req.header("Cookie"), cookiePresent = header?.split(";").some(s => s.trim().startsWith(`${SESSION_COOKIE_NAME}=`)) ?? false, session = verifySessionCookie(header, env);
  if (session?.authMode === "emergency-password" && env.ADMIN_FALLBACK_PASSWORD?.trim()) return { user: { uid: null, name: "主管理员（应急）", avatarUrl: null, role: "owner", authMode: "emergency-password" }, cookiePresent };
  if (session && (session.authMode === "bilibili-qr" || session.authMode === "one-time-code")) {
    const db = getRequestDb(c), user = db && session.uid ? resolveActiveAdminUser(db, env, session.uid, session.authMode) : null;
    if (user) return { user, cookiePresent };
  }
  if (!cookiePresent && env.NODE_ENV !== "production" && env.DEV_BYPASS_ACCESS === "true") return { user: { uid: null, name: "Local Dev", avatarUrl: null, role: "owner", authMode: "dev-bypass" }, cookiePresent };
  return { user: null, cookiePresent };
}
export function createAuthMiddleware(): MiddlewareHandler<AppEnv> { return async (c, next) => {
  const { user, cookiePresent } = resolveSessionAdminUser(c);
  if (user) { c.set("adminUser", user); await next(); return; }
  if (cookiePresent) return c.json({ ok: false, error: "登录凭证已失效或权限已被吊销，请重新登录" }, 401);
  return c.json({ ok: false, error: "登录状态已失效，请重新登录管理后台" }, 401);
}; }
export const authMiddleware = createAuthMiddleware();
export const requireOwner: MiddlewareHandler<AppEnv> = async (c, next) => { if (c.get("adminUser")?.role !== "owner") return c.json({ ok: false, error: "仅主管理员可执行此操作" }, 403); await next(); };
