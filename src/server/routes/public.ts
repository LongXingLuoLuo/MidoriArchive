import { Hono } from "hono";
import { getRequestDb, type AppEnv } from "../env";
import { getPublicStream, getPublicWork, listPublicStreams, listPublicWorks } from "../services/public";
import { getPublicRecap, listRecapYears, resolveDefaultRecapYear } from "../services/recap";

export const publicRoutes = new Hono<AppEnv>();
publicRoutes.use("*", async (c, next) => {
  if (!getRequestDb(c)) return c.json({ ok: false, error: "Database is not configured" }, 503);
  await next();
});
publicRoutes.get("/recap", c => {
  const database = getRequestDb(c)!;
  const availableYears = listRecapYears(database);
  const now = new Date();
  return c.json(getPublicRecap(database, resolveDefaultRecapYear(availableYears, now), availableYears, now));
});
publicRoutes.get("/recap/:year", c => {
  const yearParam = c.req.param("year");
  if (!/^\d{4}$/.test(yearParam)) return c.json({ ok: false, error: "年份必须为 4 位数字" }, 400);
  const database = getRequestDb(c)!;
  const availableYears = listRecapYears(database);
  const year = Number(yearParam);
  if (!availableYears.includes(year)) return c.json({ ok: false, error: "该年份暂无年度报告数据" }, 404);
  return c.json(getPublicRecap(database, year, availableYears));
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
