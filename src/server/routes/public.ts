import { Hono } from "hono";
import { getRequestDb, type AppEnv } from "../env";
import { getPublicStream, getPublicWork, listPublicStreams, listPublicWorks } from "../services/public";

export const publicRoutes = new Hono<AppEnv>();
publicRoutes.use("*", async (c, next) => {
  if (!getRequestDb(c)) return c.json({ ok: false, error: "Database is not configured" }, 503);
  await next();
});
publicRoutes.get("/works", async c => c.json(await listPublicWorks(getRequestDb(c)!, new URL(c.req.url).searchParams)));
publicRoutes.get("/works/:slug", async c => {
  const item = await getPublicWork(getRequestDb(c)!, c.req.param("slug"));
  return item ? c.json({ ok: true, item }) : c.json({ ok: false, error: "作品不存在" }, 404);
});
publicRoutes.get("/streams", async c => c.json(await listPublicStreams(getRequestDb(c)!, new URL(c.req.url).searchParams)));
publicRoutes.get("/streams/:id", async c => {
  const item = await getPublicStream(getRequestDb(c)!, c.req.param("id"));
  return item ? c.json({ ok: true, item }) : c.json({ ok: false, error: "场次不存在" }, 404);
});
