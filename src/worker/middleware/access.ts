import { createMiddleware } from "hono/factory";
import { getCookie } from "hono/cookie";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey, type JWTPayload } from "jose";
import type { AppEnv } from "../env";

type Verify = (token: string, issuer: string, audience: string) => Promise<JWTPayload>;
const keys = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export function createAccessMiddleware(verify?: Verify) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const env = c.env ?? {};
    const page = !c.req.path.startsWith("/api/");
    const reject = () => page
      ? c.html("<!doctype html><html><body><h1>Authentication required</h1><p>Authenticate with Cloudflare Access, or set DEV_BYPASS_ACCESS=true in local .dev.vars.</p></body></html>", 401)
      : c.json({ ok: false, error: "Unauthorized" }, 401);
    if (env.DEV_BYPASS_ACCESS === "true" && (!env.CF_ACCESS_AUD || env.ENVIRONMENT === "development")) {
      c.set("adminUser", { email: env.DEV_ADMIN_EMAIL || "dev@local.midori", authMode: "dev-bypass" });
    } else {
      const domain = env.CF_ACCESS_TEAM_DOMAIN?.trim();
      const audience = env.CF_ACCESS_AUD?.trim();
      const token = c.req.header("Cf-Access-Jwt-Assertion") || getCookie(c, "CF_Authorization");
      if (!domain || !audience || !token) return reject();
      try {
        const issuer = domain.startsWith("https://") ? new URL(domain).origin : `https://${domain.includes(".") ? domain : `${domain}.cloudflareaccess.com`}`;
        if (new URL(issuer).protocol !== "https:") return reject();
        let payload: JWTPayload;
        if (verify) payload = await verify(token, issuer, audience);
        else {
          let key = keys.get(issuer);
          if (!key) {
            key = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
            keys.set(issuer, key);
          }
          payload = (await jwtVerify(token, key as JWTVerifyGetKey, { issuer, audience })).payload;
        }
        const email = typeof payload.email === "string" && payload.email || payload.sub;
        if (!email) return reject();
        c.set("adminUser", { email, authMode: "cloudflare-access" });
      } catch {
        return reject();
      }
    }
    if (page) return env.ASSETS ? env.ASSETS.fetch(c.req.raw) : c.html("<!doctype html><html><body>Admin Studio</body></html>");
    await next();
  });
}

export const accessMiddleware = createAccessMiddleware();
