import { createMiddleware } from "hono/factory";
import { getRuntimeEnv, type AppEnv } from "../env";

export function createAccessMiddleware() {
  return createMiddleware<AppEnv>(async (c, next) => {
    const env = getRuntimeEnv(c);
    if (env.NODE_ENV !== "production" && env.DEV_BYPASS_ACCESS === "true") {
      c.set("adminUser", { uid: null, name: "Local Dev", avatarUrl: null, role: "owner", authMode: "dev-bypass" });
      await next();
      return;
    }
    return c.json({ ok: false, error: "Unauthorized" }, 401);
  });
}
export const accessMiddleware = createAccessMiddleware();
