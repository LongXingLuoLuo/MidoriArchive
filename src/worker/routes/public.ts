import { Hono } from "hono";
import { createDb } from "../db";
import type { AppEnv } from "../env";
import { getPublicStream, getPublicWork, listPublicStreams, listPublicWorks } from "../services/public";

export const publicRoutes = new Hono<AppEnv>();
publicRoutes.get("/works", async c => c.json(await listPublicWorks(createDb(c.env.DB!), new URL(c.req.url).searchParams)));
publicRoutes.get("/works/:slug", async c => {
  const item = await getPublicWork(createDb(c.env.DB!), c.req.param("slug"));
  return item ? c.json({ ok: true, item }) : c.json({ ok: false, error: "作品不存在" }, 404);
});
publicRoutes.get("/streams", async c => c.json(await listPublicStreams(createDb(c.env.DB!), new URL(c.req.url).searchParams)));
publicRoutes.get("/streams/:id", async c => {
  const item = await getPublicStream(createDb(c.env.DB!), c.req.param("id"));
  return item ? c.json({ ok: true, item }) : c.json({ ok: false, error: "场次不存在" }, 404);
});
