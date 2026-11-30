import { Hono } from "hono";
import { siteConfig } from "../config/site.config";
import type { PublicAboutDto, PublicMetaResponse } from "../shared/types";
import type { AppEnv } from "./env";
import { healthRoutes } from "./routes/health";
import { accessMiddleware } from "./middleware/access";
import { adminRoutes } from "./routes/admin";
import { publicRoutes } from "./routes/public";
import { createDb } from "./db";
import { blocklist, contributors, trackedUps } from "./db/schema";
import { toContributorDto, toTrackedUpDto } from "./services/admin";

export const app = new Hono<AppEnv>();

app.use("/api/admin/*", accessMiddleware);
app.use("/admin", accessMiddleware);
app.use("/admin/*", accessMiddleware);
app.get("/api/admin/me", (c) => c.json({ ok: true, user: c.get("adminUser") }));
app.route("/api/admin", adminRoutes);
app.route("/api/health", healthRoutes);
app.route("/api/public", publicRoutes);
// Reserved mount points: /api/suggestions/* and /api/ingest/* (not enabled in S1).
app.get("/api/public/meta", (c) => {
  const response: PublicMetaResponse = {
    name: siteConfig.name,
    subtitle: siteConfig.subtitle,
    streamerName: siteConfig.streamerName,
    timezone: siteConfig.timezone,
    phase: siteConfig.phase,
    defaultTheme: siteConfig.defaultTheme,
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
  if (c.env?.DB) {
    const database = createDb(c.env.DB);
    const blocked = new Set((await database.select().from(blocklist)).filter(row => row.targetType === "uid").map(row => row.targetValue));
    response.trackedUps = (await database.select().from(trackedUps)).filter(row => row.showInThanks === 1 && !blocked.has(row.uid)).map(toTrackedUpDto);
    response.contributors = (await database.select().from(contributors).orderBy(contributors.createdAt, contributors.id)).filter(row => !row.uid || !blocked.has(row.uid)).map(toContributorDto);
  }
  return c.json({ ok: true, ...response });
});
app.notFound((c) => c.json({ ok: false, error: "Not Found" }, 404));
app.onError((_error, c) => c.json({ ok: false, error: "Internal Server Error" }, 500));

export default app;
