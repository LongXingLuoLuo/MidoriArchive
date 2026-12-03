import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { siteConfig } from "../../config/site.config";
import type { HealthResponse } from "../../shared/types";
import { getRequestDb, getRequestSqlite, type AppEnv } from "../env";

export const healthRoutes = new Hono<AppEnv>();
healthRoutes.get("/", async (c) => {
  const start = performance.now();
  try {
    const sqlite = getRequestSqlite(c);
    const db = getRequestDb(c);
    if (sqlite) sqlite.query("SELECT 1 AS ok").get();
    else if (db) db.get(sql`SELECT 1 AS ok`);
    else throw new Error("Database is not configured");
    const response: HealthResponse = { ok: true, service: siteConfig.name, phase: siteConfig.phase, runtime: "bun", db: "ok", latencyMs: Math.max(0, performance.now() - start), timestamp: new Date().toISOString() };
    return c.json(response);
  } catch (error) {
    const response: HealthResponse = { ok: false, service: siteConfig.name, phase: siteConfig.phase, runtime: "bun", db: "error", error: error instanceof Error ? error.message : String(error), timestamp: new Date().toISOString() };
    return c.json(response, 503);
  }
});
