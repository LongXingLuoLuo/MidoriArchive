import { generateKeyPair, SignJWT, jwtVerify } from "jose";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AppEnv } from "../src/worker/env";
import { app } from "../src/worker/index";
import { createAccessMiddleware } from "../src/worker/middleware/access";

describe("admin access", () => {
  it("fails closed and uses HTML for page requests", async () => {
    expect((await app.request("/api/admin/me", {}, {})).status).toBe(401);
    const page = await app.request("/admin", {}, {});
    expect(page.status).toBe(401);
    expect(page.headers.get("content-type")).toContain("text/html");
  });

  it("allows an explicit local bypass and delegates assets", async () => {
    const env = { DEV_BYPASS_ACCESS: "true", ASSETS: { fetch: async () => new Response("spa") } } as unknown as AppEnv["Bindings"];
    expect(await (await app.request("/admin", {}, env)).text()).toBe("spa");
    expect(await (await app.request("/api/admin/me", {}, env)).json()).toMatchObject({
      user: { email: "dev@local.midori", authMode: "dev-bypass" },
    });
    expect((await app.request("/api/admin/me", {}, { ...env, CF_ACCESS_AUD: "configured" })).status).toBe(401);
  });

  it("verifies JWT signatures and claims using an injected key", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const issuer = "https://example.cloudflareaccess.com";
    const router = new Hono<AppEnv>();
    router.use("*", createAccessMiddleware(async (token, expectedIssuer, audience) =>
      (await jwtVerify(token, publicKey, { issuer: expectedIssuer, audience })).payload));
    router.get("/api/admin/me", (c) => c.json(c.get("adminUser")));
    const env = { CF_ACCESS_TEAM_DOMAIN: "example", CF_ACCESS_AUD: "aud" };
    const token = await new SignJWT({ email: "admin@example.com" }).setProtectedHeader({ alg: "RS256" })
      .setIssuer(issuer).setAudience("aud").setExpirationTime("1h").sign(privateKey);
    const response = await router.request("/api/admin/me", { headers: { Cookie: `CF_Authorization=${token}` } }, env);
    expect(await response.json()).toEqual({ email: "admin@example.com", authMode: "cloudflare-access" });
    expect((await router.request("/api/admin/me", { headers: { "Cf-Access-Jwt-Assertion": token } }, { ...env, CF_ACCESS_AUD: "wrong" })).status).toBe(401);
    expect((await router.request("/api/admin/me", { headers: { "Cf-Access-Jwt-Assertion": "invalid" } }, env)).status).toBe(401);
  });
});
