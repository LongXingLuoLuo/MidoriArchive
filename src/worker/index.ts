import { Hono } from "hono";
import { siteConfig } from "../config/site.config";
import type { PublicMetaResponse } from "../shared/types";
import type { AppEnv } from "./env";
import { healthRoutes } from "./routes/health";
import { accessMiddleware } from "./middleware/access";
import { adminRoutes } from "./routes/admin";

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
app.notFound((c) => c.json({ ok: false, error: "Not Found" }, 404));
app.onError((_error, c) => c.json({ ok: false, error: "Internal Server Error" }, 500));

export default app;
