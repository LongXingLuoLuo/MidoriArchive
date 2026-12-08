import { Hono } from "hono";
import { join } from "node:path";
import { getRequestDb, getRuntimeEnv, type AppEnv } from "../env";
import { isAllowedMediaRequest, MediaProxyError, resolveMediaImage } from "../services/mediaProxy";
import { AboutAssetError, readAboutAsset } from "../services/aboutAssets";
import { getEffectiveImageCacheMaxBytes } from "../services/systemSettings";

export const mediaRoutes = new Hono<AppEnv>();
const cacheControl = "public, max-age=2592000, immutable";
mediaRoutes.get("/assets/:filename", async c => {
  try {
    const image = await readAboutAsset(c.req.param("filename"), getRuntimeEnv(c).DATA_DIR);
    return new Response(image.bytes, { headers: {
      "Content-Type": image.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    if (error instanceof AboutAssetError) return c.text(error.message, error.status);
    throw error;
  }
});
mediaRoutes.get("/proxy", async c => {
  const url = c.req.query("url");
  if (!url) return c.text("Missing URL", 400);
  const env = getRuntimeEnv(c);
  const trustProxy = (env.TRUST_PROXY ?? process.env.TRUST_PROXY) === "true";
  if (!isAllowedMediaRequest(c.req.raw, trustProxy)) return c.text("Forbidden", 403);
  try {
    const dataDir = env.DATA_DIR ?? process.env.DATA_DIR;
    const db = getRequestDb(c);
    const configuredMax = Number(env.IMAGE_CACHE_MAX_MB);
    const image = await resolveMediaImage(url, {
      cacheDir: dataDir ? join(dataDir, "image-cache") : undefined,
      maxBytes: db ? getEffectiveImageCacheMaxBytes(db, env) : env.IMAGE_CACHE_MAX_MB === undefined ? undefined :
        (Number.isFinite(configuredMax) && configuredMax > 0 ? configuredMax : 1024) * 1024 * 1024,
    });
    const etag = `"${image.key}"`;
    const headers = { "ETag": etag, "Cache-Control": cacheControl, "X-Content-Type-Options": "nosniff" };
    if (c.req.header("if-none-match")?.split(",").some(value => value.trim() === etag || value.trim() === "*"))
      return new Response(null, { status: 304, headers });
    return new Response(Buffer.from(image.bytes), { headers: { ...headers, "Content-Type": image.contentType, "Content-Length": String(image.size) } });
  } catch (error) {
    return new Response(error instanceof MediaProxyError ? error.message : "Proxy failed", { status: error instanceof MediaProxyError ? error.status : 502 });
  }
});
