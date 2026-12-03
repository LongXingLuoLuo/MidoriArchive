import { describe, expect, it } from "bun:test";
import { app } from "../src/server/index";

describe("admin access", () => {
  it("rejects requests without the development bypass", async () => {
    expect((await app.request("/api/admin/me", {}, {})).status).toBe(401);
  });

  it("injects the local owner when explicitly enabled", async () => {
    const response = await app.request("/api/admin/me", {}, { DEV_BYPASS_ACCESS: "true" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      user: { uid: null, name: "Local Dev", avatarUrl: null, role: "owner", authMode: "dev-bypass" },
    });
  });

  it("rejects the bypass in production", async () => {
    expect((await app.request("/api/admin/me", {}, { NODE_ENV: "production", DEV_BYPASS_ACCESS: "true" })).status).toBe(401);
  });
});
