import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { siteConfig } from "../config/site.config";
import type { PublicMetaResponse } from "../shared/types";
import { getRequestDb, type AppBindings, type AppEnv } from "./env";
import { healthRoutes } from "./routes/health";
import { authMiddleware } from "./middleware/auth";
import { authRoutes } from "./routes/auth";
import { adminRoutes } from "./routes/admin";
import { adminUsersRoutes } from "./routes/adminUsers";
import { adminAuditLogsRoutes } from "./routes/adminAuditLogs";
import { adminTrackerRoutes } from "./routes/adminTracker";
import { mediaRoutes } from "./routes/media";
import { publicRoutes } from "./routes/public";
import { createSqliteConnection, runMigrations, type DbClient } from "./db";
import { getPublicAbout } from "./services/public";
import { ingestRoutes } from "./routes/ingest";
import { suggestionsRoutes } from "./routes/suggestions";
import { startLivePollScheduler } from "./services/livePollScheduler";
import { ArchiveSyncScheduler, resolveEffectiveArchiveSyncSettings } from "./services/archiveSync";
import { pruneImageCache } from "./services/mediaProxy";
import { getRecapEntryConfig, getSiteProfileConfig, resolveEffectiveRuntimeOpsConfig } from "./services/systemSettings";
import { isRecapWindowActive, listRecapYears, resolveDefaultRecapYear } from "./services/recap";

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
  app.route("/api/admin/tracker", adminTrackerRoutes);
  app.route("/api/admin", adminRoutes);
  app.route("/api/health", healthRoutes);
  app.route("/api/ingest", ingestRoutes);
  app.route("/api/suggestions", suggestionsRoutes);
  app.get("/api/public/meta", (c) => {
    const db = getRequestDb(c);
    const now = new Date();
    const config = getRecapEntryConfig(db);
    const availableYears = db ? listRecapYears(db) : [];
    const response: PublicMetaResponse = {
      ...getSiteProfileConfig(db).config,
      timezone: siteConfig.timezone, phase: siteConfig.phase,
      recapEntry: {
        ...config, availableYears, defaultYear: resolveDefaultRecapYear(availableYears, now),
        isEntryVisible: availableYears.length > 0 && isRecapWindowActive(config, now),
      },
    };
    return c.json(response);
  });
  app.get("/api/public/about", async (c) => {
    return c.json({ ok: true, ...await getPublicAbout(getRequestDb(c)) });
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
  const { db, sqlite, close } = createSqliteConnection(join(dataDir, "midori.sqlite"));
  runMigrations(db);
  const { runtime: ops } = resolveEffectiveRuntimeOpsConfig(db, process.env);
  const livePollScheduler = startLivePollScheduler(db, { enabled: ops.livePollEnabled, intervalMs: ops.livePollIntervalMs });
  void pruneImageCache(join(dataDir, "image-cache"), ops.imageCacheMaxBytes).catch(error => console.error("[image-cache:prune]", error));
  const { runtime: archiveSyncConfig } = await resolveEffectiveArchiveSyncSettings(db, process.env as AppBindings);
  const archiveSyncScheduler = new ArchiveSyncScheduler({ db, config: archiveSyncConfig });
  const serverApp = createServerApp({
    db,
    sqlite,
    env: { ...(process.env as AppBindings), archiveSyncScheduler, livePollScheduler },
    staticDir: join(process.cwd(), "dist", "client"),
  });
  const server = Bun.serve({
    port,
    fetch(request, server) {
      return serverApp.fetch(request, { peerIp: server.requestIP(request)?.address });
    },
  });
  console.log(`MidoriArchive listening on http://localhost:${server.port}`);
  archiveSyncScheduler.start();
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    livePollScheduler.stop();
    void archiveSyncScheduler.stop().finally(() => {
      server.stop();
      close();
      process.exit(0);
    });
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
