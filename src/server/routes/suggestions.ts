import { Hono, type Context } from "hono";
import { getRequestDb, getRuntimeEnv, type AppEnv } from "../env";
import { getClientIp } from "../middleware/auth";
import { suggestionReceiptSchema } from "../services/suggestionInput";
import { lookupSuggestionReceipts, submitSuggestion, SuggestionError } from "../services/suggestions";
import { getSuggestionIpSalt, getSuggestionReceiptSecret, hashClientIp, issueSuggestionChallenge, SuggestionConfigError } from "../services/suggestionVerification";
import { resolveEffectiveRuntimeOpsConfig } from "../services/systemSettings";

function getEffectiveSuggestionEnv(c: Context<AppEnv>) {
  const env = getRuntimeEnv(c);
  const db = getRequestDb(c);
  if (!db) return env;
  const { runtime } = resolveEffectiveRuntimeOpsConfig(db, env);
  return {
    ...env,
    TURNSTILE_SITE_KEY: runtime.turnstileSiteKey ?? undefined,
    TURNSTILE_SECRET_KEY: runtime.turnstileSecretKey ?? undefined,
    SUGGESTION_ALLOW_MATH_FALLBACK: String(runtime.suggestionAllowMathFallback),
  };
}

export const suggestionsRoutes = new Hono<AppEnv>();

suggestionsRoutes.onError((error, c) => {
  if (error instanceof SuggestionConfigError) {
    return c.json({ ok: false, error: "反馈服务密钥未配置，暂不可用" }, 503);
  }
  if (error instanceof SuggestionError) {
    return c.json({
      ok: false, error: error.message,
      ...(error.challenge ? { code: "CHALLENGE_REQUIRED", challenge: error.challenge } : {}),
    }, error.status);
  }
  return c.json({ ok: false, error: "Internal Server Error" }, 500);
});

suggestionsRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  const env = getRuntimeEnv(c);
  getSuggestionIpSalt(env);
  getSuggestionReceiptSecret(env);
  await next();
});

suggestionsRoutes.get("/challenge", c => {
  const env = getEffectiveSuggestionEnv(c);
  return c.json(issueSuggestionChallenge(env, hashClientIp(getClientIp(c), env)));
});

suggestionsRoutes.post("/", async c => {
  const db = getRequestDb(c);
  if (!db) return c.json({ ok: false, error: "数据库不可用" }, 503);
  const body = await c.req.json<unknown>().catch(() => null);
  const result = await submitSuggestion(db, getEffectiveSuggestionEnv(c), getClientIp(c), body);
  return c.json(result, result.merged ? 200 : 201);
});

suggestionsRoutes.post("/receipts", async c => {
  const db = getRequestDb(c);
  if (!db) return c.json({ ok: false, error: "数据库不可用" }, 503);
  const body = suggestionReceiptSchema.safeParse(await c.req.json<unknown>().catch(() => null));
  if (!body.success) return c.json({ ok: false, error: "回执查询参数无效" }, 400);
  return c.json({ ok: true, items: lookupSuggestionReceipts(db, getRuntimeEnv(c), body.data.items) });
});
