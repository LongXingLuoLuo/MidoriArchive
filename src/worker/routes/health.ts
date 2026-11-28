import { Hono } from "hono";
import { siteConfig } from "../../config/site.config";
import type { HealthResponse } from "../../shared/types";
import type { AppEnv } from "../env";

export const healthRoutes = new Hono<AppEnv>();

healthRoutes.get("/", async (c) => {
  const d1: HealthResponse["d1"] = { connected: false };
  try {
    if (!c.env?.DB) throw new Error("D1 binding is not configured");
    const start = performance.now();
    await c.env.DB.prepare("SELECT 1").first();
    d1.connected = true;
    d1.latencyMs = Math.max(0, performance.now() - start);
  } catch (error) {
    d1.error = error instanceof Error ? error.message : "D1 connection failed";
  }
  const response: HealthResponse = {
    ok: true,
    service: siteConfig.name,
    phase: siteConfig.phase,
    timestamp: new Date().toISOString(),
    d1,
  };
  return c.json(response);
});
