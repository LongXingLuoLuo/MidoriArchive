import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { siteConfig } from "../config/site.config";
import type { PublicAboutDto, PublicMetaResponse } from "../shared/types";
import { getRequestDb, type AppBindings, type AppEnv } from "./env";
import { healthRoutes } from "./routes/health";
import { authMiddleware } from "./middleware/auth";
import { authRoutes } from "./routes/auth";
import { adminRoutes } from "./routes/admin";
import { adminUsersRoutes } from "./routes/adminUsers";
import { adminAuditLogsRoutes } from "./routes/adminAuditLogs";
import { mediaRoutes } from "./routes/media";
import { publicRoutes } from "./routes/public";
import { createSqliteConnection, runMigrations, type DbClient } from "./db";
import { blocklist, contributors, trackedUps } from "./db/schema";
import { toContributorDto, toTrackedUpDto } from "./services/admin";
import { ingestRoutes } from "./routes/ingest";
import { suggestionsRoutes } from "./routes/suggestions";
import { startLivePollScheduler } from "./services/livePollScheduler";
import { pruneImageCache } from "./services/mediaProxy";

export function createServerApp(options?: { db?: DbClient; sqlite?: Database; env?: Partial<AppBindings>; staticDir?: string }) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    const env: AppBindings = { ...options?.env, ...(options?.db ? { db: options.db } : {}), ...(options?.sqlite ? { sqlite: options.sqlite } : {}), ...c.env };
    c.set("runtimeEnv", env);
    c.set("requestDb", env.db);
    c.set("requestSqlite", env.sqlite);
    await next();
  });
  app.route("/api/auth", authRoutes);
  app.route("/api/media", mediaRoutes);
  app.use("/api/admin/*", authMiddleware);
  app.get("/api/admin/me", (c) => c.json({ ok: true, user: c.get("adminUser") }));
  app.route("/api/admin/users", adminUsersRoutes);
  app.route("/api/admin/audit-logs", adminAuditLogsRoutes);
  app.route("/api/admin", adminRoutes);
  app.route("/api/health", healthRoutes);
  app.route("/api/ingest", ingestRoutes);
  app.route("/api/suggestions", suggestionsRoutes);
  app.get("/api/public/meta", (c) => {
    const response: PublicMetaResponse = {
      name: siteConfig.name, subtitle: siteConfig.subtitle, streamerName: siteConfig.streamerName,
      timezone: siteConfig.timezone, phase: siteConfig.phase, defaultTheme: siteConfig.defaultTheme,
    };
    return c.json(response);
  });
  app.get("/api/public/about", async (c) => {
    const response: PublicAboutDto = {
      site: { name: siteConfig.name, subtitle: siteConfig.subtitle, streamerName: siteConfig.streamerName,
        disclaimer: siteConfig.disclaimer, license: siteConfig.license, timezone: siteConfig.timezone,
        purpose: siteConfig.aboutPurpose, principles: siteConfig.aboutPrinciples },
      trackedUps: [], contributors: [],
    };
    const database = getRequestDb(c);
    if (database) {
      const blocked = new Set((await database.select().from(blocklist)).filter(row => row.targetType === "uid").map(row => row.targetValue));
      response.trackedUps = (await database.select().from(trackedUps)).filter(row => row.showInThanks === 1 && !blocked.has(row.uid)).map(toTrackedUpDto);
      response.contributors = (await database.select().from(contributors).orderBy(contributors.createdAt, contributors.id)).filter(row => !row.uid || !blocked.has(row.uid)).map(toContributorDto);
    }
    return c.json({ ok: true, ...response });
  });
  app.route("/api/public", publicRoutes);
  const staticDir = options?.staticDir;
  if (staticDir && existsSync(join(staticDir, "index.html"))) {
    const indexHtmlPath = join(staticDir, "index.html");
    const staticFiles = serveStatic({
      root: staticDir,
      onFound: (path, c) => {
        if (path === indexHtmlPath) c.header("Cache-Control", "no-cache");
      },
    });
    app.use("/assets/*", serveStatic({
      root: staticDir,
      onFound: (_path, c) => { c.header("Cache-Control", "public, max-age=31536000, immutable"); },
    }));
    app.get("*", async (c, next) => {
      if (c.req.path === "/api" || c.req.path.startsWith("/api/")) return next();
      const response = await staticFiles(c, async () => {
        c.res = new Response(Bun.file(indexHtmlPath), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" } });
      });
      if (response) return response;
    });
  }
  app.notFound((c) => c.json({ ok: false, error: "Not Found" }, 404));
  app.onError((_error, c) => c.json({ ok: false, error: "Internal Server Error" }, 500));
  return app;
}

export const app = createServerApp();

if (import.meta.main) {
  const port = Number(process.env.PORT ?? "3080");
  const dataDir = process.env.DATA_DIR ?? "./data";
  const imageCacheMaxMb = Number(process.env.IMAGE_CACHE_MAX_MB);
  const imageCacheMaxBytes = (Number.isFinite(imageCacheMaxMb) && imageCacheMaxMb > 0 ? imageCacheMaxMb : 1024) * 1024 * 1024;
  void pruneImageCache(join(dataDir, "image-cache"), imageCacheMaxBytes);
  const { db, sqlite, close } = createSqliteConnection(join(dataDir, "midori.sqlite"));
  runMigrations(db);
  const serverApp = createServerApp({ db, sqlite, env: process.env as AppBindings, staticDir: join(process.cwd(), "dist", "client") });
  const server = Bun.serve({
    port,
    fetch(request, server) {
      return serverApp.fetch(request, { peerIp: server.requestIP(request)?.address });
    },
  });
  console.log(`MidoriArchive listening on http://localhost:${server.port}`);
  const scheduler = process.env.ENABLE_LIVE_POLL_CRON !== "false" ? startLivePollScheduler(db) : undefined;
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    scheduler?.stop();
    server.stop();
    close();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
