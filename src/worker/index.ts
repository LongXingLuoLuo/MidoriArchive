import { Hono } from "hono";
import { siteConfig } from "../config/site.config";
import type { PublicAboutResponse, PublicMetaResponse } from "../shared/types";
import type { AppEnv } from "./env";
import { healthRoutes } from "./routes/health";
import { accessMiddleware } from "./middleware/access";
import { adminRoutes } from "./routes/admin";
import { createDb } from "./db";
import { contributors, uploaders } from "./db/schema";
import { sortUploaders, toContributorDto, toUploaderDto } from "./services/admin";

export const app = new Hono<AppEnv>();

app.use("/api/admin/*", accessMiddleware);
app.use("/admin", accessMiddleware);
app.use("/admin/*", accessMiddleware);
app.get("/api/admin/me", (c) => c.json({ ok: true, user: c.get("adminUser") }));
app.route("/api/admin", adminRoutes);
app.route("/api/health", healthRoutes);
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
  const response: PublicAboutResponse = {
    site: { name: siteConfig.name, subtitle: siteConfig.subtitle, streamerName: siteConfig.streamerName,
      disclaimer: siteConfig.disclaimer, license: siteConfig.license, timezone: siteConfig.timezone,
      purpose: siteConfig.aboutPurpose, principles: siteConfig.aboutPrinciples },
    uploaders: [], contributors: [],
  };
  if (c.env?.DB) {
    const database = createDb(c.env.DB);
    response.uploaders = sortUploaders((await database.select().from(uploaders)).map(toUploaderDto))
      .map(({ id, uid, name, avatarUrl, defaultSourceType, status }) => ({ id, uid, name, avatarUrl, defaultSourceType, status }));
    response.contributors = (await database.select().from(contributors).orderBy(contributors.createdAt, contributors.id)).map(toContributorDto);
  }
  return c.json(response);
});
app.notFound((c) => c.json({ ok: false, error: "Not Found" }, 404));
app.onError((_error, c) => c.json({ ok: false, error: "Internal Server Error" }, 500));

export default app;
