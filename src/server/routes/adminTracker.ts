import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { getRequestDb, getRuntimeEnv, type AppEnv } from "../env";
import { requireOwner } from "../middleware/auth";
import { recordAdminAudit } from "../services/adminAudit";
import {
  resolveEffectiveTrackerOpsConfig,
  saveTrackerOpsConfig,
  syncLivesFromTracker,
  TrackerOpsClient,
  TrackerOpsError,
  trackerOpsConfigPatchSchema,
  trackerSyncLivesSchema,
} from "../services/trackerOps";

export const adminTrackerRoutes = new Hono<AppEnv>();

adminTrackerRoutes.use("*", requireOwner);

function audit(
  c: Context<AppEnv>,
  action: string,
  targetId: string | null,
  targetLabel: string,
  detail?: Record<string, unknown>,
) {
  const actor = c.get("adminUser");
  const database = getRequestDb(c);
  if (actor && database) {
    recordAdminAudit(database, {
      actor,
      action,
      targetType: "settings",
      targetId,
      targetLabel,
      detail,
    });
  }
}

async function buildClient(c: Context<AppEnv>): Promise<TrackerOpsClient> {
  const database = getRequestDb(c);
  if (!database) throw new TrackerOpsError(503, "Database is not configured");
  const { runtime } = await resolveEffectiveTrackerOpsConfig(database, getRuntimeEnv(c));
  return new TrackerOpsClient({
    baseUrl: runtime.baseUrl,
    adminApiToken: runtime.adminApiToken,
    publicApiKey: runtime.publicApiKey,
  });
}

function handleError(c: Context<AppEnv>, error: unknown) {
  if (error instanceof TrackerOpsError) {
    const status = (error.status >= 400 && error.status <= 599 ? error.status : 502) as ContentfulStatusCode;
    return c.json({ ok: false, error: error.message, ...(error.upstreamCode ? { code: error.upstreamCode } : {}) }, status);
  }
  const message = error instanceof Error ? error.message : String(error);
  return c.json({ ok: false, error: message || "Internal Server Error" }, 500);
}

adminTrackerRoutes.get("/bili/auth", async c => {
  try {
    const client = await buildClient(c);
    const auth = await client.getBiliAuth();
    return c.json({ ok: true, auth });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.post("/bili/qr/generate", async c => {
  try {
    const client = await buildClient(c);
    const session = await client.generateBiliQr();
    audit(c, "tracker.bili.qr_generate", session.sessionId, "发起国内节点 B 站扫码登录", {
      expiresAt: session.expiresAt,
    });
    return c.json({ ok: true, session });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.post("/bili/qr/:sessionId/poll", async c => {
  try {
    const sessionId = c.req.param("sessionId").trim();
    if (!sessionId) return c.json({ ok: false, error: "Invalid sessionId" }, 400);
    const client = await buildClient(c);
    const result = await client.pollBiliQr(sessionId);
    if (result.status === "confirmed") {
      audit(c, "tracker.bili.qr_confirmed", sessionId, "完成国内节点 B 站扫码登录", {
        mid: result.mid ?? null,
        uname: result.uname ?? null,
        updatedAt: result.updatedAt,
      });
    }
    return c.json({ ok: true, result });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.delete("/bili/qr/:sessionId", async c => {
  try {
    const sessionId = c.req.param("sessionId").trim();
    if (!sessionId) return c.json({ ok: false, error: "Invalid sessionId" }, 400);
    const client = await buildClient(c);
    const res = await client.cancelBiliQr(sessionId);
    audit(c, "tracker.bili.qr_cancel", sessionId, "取消国内节点 B 站扫码会话");
    return c.json({ ok: true, deleted: res.deleted });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.get("/config", async c => {
  try {
    const database = getRequestDb(c);
    if (!database) return c.json({ ok: false, error: "Database is not configured" }, 503);
    const { view } = await resolveEffectiveTrackerOpsConfig(database, getRuntimeEnv(c));
    return c.json({ ok: true, config: view });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.patch("/config", async c => {
  try {
    const database = getRequestDb(c);
    if (!database) return c.json({ ok: false, error: "Database is not configured" }, 503);
    let raw: unknown;
    try { raw = await c.req.json(); } catch { return c.json({ ok: false, error: "Invalid JSON body" }, 400); }
    const parsed = trackerOpsConfigPatchSchema.safeParse(raw);
    if (!parsed.success) return c.json({ ok: false, error: "Invalid request body", details: parsed.error.issues }, 400);
    const { view } = await saveTrackerOpsConfig(database, getRuntimeEnv(c), parsed.data);
    audit(c, "tracker.config.update", "tracker_ops_config", "国内节点连接配置", {
      trackerUrl: parsed.data.trackerUrl,
      updatedAdminApiToken: Boolean(parsed.data.adminApiToken?.trim()),
      clearAdminApiToken: Boolean(parsed.data.clearAdminApiToken),
      updatedPublicApiKey: Boolean(parsed.data.publicApiKey?.trim()),
      clearPublicApiKey: Boolean(parsed.data.clearPublicApiKey),
    });
    return c.json({ ok: true, config: view });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.get("/health", async c => {
  try {
    const client = await buildClient(c);
    const { health, latencyMs } = await client.getHealth();
    return c.json({ ok: true, reachable: true, latencyMs, health });
  } catch (error) {
    if (error instanceof TrackerOpsError && (error.status === 400 || error.status === 502 || error.status === 503)) {
      return c.json({ ok: true, reachable: false, error: error.message });
    }
    return handleError(c, error);
  }
});

adminTrackerRoutes.post("/sync-lives", async c => {
  try {
    const database = getRequestDb(c);
    if (!database) return c.json({ ok: false, error: "Database is not configured" }, 503);
    let raw: unknown = {};
    const text = await c.req.text();
    if (text.trim()) {
      try { raw = JSON.parse(text); } catch { return c.json({ ok: false, error: "Invalid JSON body" }, 400); }
    }
    const parsed = trackerSyncLivesSchema.safeParse(raw);
    if (!parsed.success) return c.json({ ok: false, error: "Invalid request body", details: parsed.error.issues }, 400);
    const client = await buildClient(c);
    const result = await syncLivesFromTracker(database, client, parsed.data);
    audit(c, "tracker.lives.sync", result.uid, `补拉直播场次（UID ${result.uid}）`, {
      date: parsed.data.date ?? null,
      limit: parsed.data.limit ?? 100,
      fetched: result.fetched,
      imported: result.imported,
      updated: result.updated,
      skipped: result.skipped,
    });
    return c.json({ ok: true, ...result });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.get("/settings", async c => {
  try {
    const client = await buildClient(c);
    const snapshot = await client.getRuntimeSettings();
    return c.json({ ok: true, snapshot });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.patch("/settings", async c => {
  try {
    let raw: unknown;
    try { raw = await c.req.json(); } catch { return c.json({ ok: false, error: "Invalid JSON body" }, 400); }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return c.json({ ok: false, error: "Invalid request body" }, 400);
    }
    const client = await buildClient(c);
    const snapshot = await client.patchRuntimeSettings(raw as Record<string, unknown>);
    const keys = Object.keys(raw as Record<string, unknown>);
    audit(c, "tracker.settings.update", "remote_runtime_settings", "国内节点运行时配置", {
      keys,
      patch: raw as Record<string, unknown>,
    });
    return c.json({ ok: true, snapshot });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.delete("/settings", async c => {
  try {
    const client = await buildClient(c);
    const snapshot = await client.resetRuntimeSettings();
    audit(c, "tracker.settings.reset", "remote_runtime_settings", "重置国内节点全部运行时配置");
    return c.json({ ok: true, snapshot });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.delete("/settings/:key", async c => {
  try {
    const key = c.req.param("key");
    const client = await buildClient(c);
    const snapshot = await client.resetRuntimeSettings(key);
    audit(c, "tracker.settings.reset", key, `重置国内节点参数 ${key}`, { key });
    return c.json({ ok: true, snapshot });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.get("/alerts/channels", async c => {
  try {
    const client = await buildClient(c);
    const data = await client.listAlertChannels();
    return c.json({ ok: true, items: data.items ?? [], envSmtpFallback: data.envSmtpFallback });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.post("/alerts/channels", async c => {
  try {
    let raw: unknown;
    try { raw = await c.req.json(); } catch { return c.json({ ok: false, error: "Invalid JSON body" }, 400); }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return c.json({ ok: false, error: "Invalid request body" }, 400);
    }
    const payload = raw as Record<string, unknown>;
    const client = await buildClient(c);
    const res = await client.upsertAlertChannel(payload);
    audit(c, "tracker.alert_channel.save", res.item.id, `报警渠道：${res.item.name}`, {
      type: res.item.type,
      enabled: res.item.enabled,
      categories: res.item.categories,
    });
    return c.json({ ok: true, item: res.item });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.patch("/alerts/channels/:id", async c => {
  try {
    const id = c.req.param("id");
    let raw: unknown;
    try { raw = await c.req.json(); } catch { return c.json({ ok: false, error: "Invalid JSON body" }, 400); }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return c.json({ ok: false, error: "Invalid request body" }, 400);
    }
    const client = await buildClient(c);
    const res = await client.patchAlertChannel(id, raw as Record<string, unknown>);
    audit(c, "tracker.alert_channel.update", res.item.id, `报警渠道：${res.item.name}`, {
      type: res.item.type,
      enabled: res.item.enabled,
      categories: res.item.categories,
    });
    return c.json({ ok: true, item: res.item });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.delete("/alerts/channels/:id", async c => {
  try {
    const id = c.req.param("id");
    const client = await buildClient(c);
    await client.deleteAlertChannel(id);
    audit(c, "tracker.alert_channel.delete", id, `删除报警渠道 ${id}`);
    return c.json({ ok: true, deleted: true });
  } catch (error) {
    return handleError(c, error);
  }
});

adminTrackerRoutes.post("/alerts/channels/:id/test", async c => {
  try {
    const id = c.req.param("id");
    let raw: { subject?: string; text?: string } | undefined;
    const text = await c.req.text();
    if (text.trim()) {
      try { raw = JSON.parse(text) as { subject?: string; text?: string }; } catch { return c.json({ ok: false, error: "Invalid JSON body" }, 400); }
    }
    const client = await buildClient(c);
    const res = await client.testAlertChannel(id, raw);
    audit(c, "tracker.alert_channel.test", id, `试发报警渠道 ${id}`);
    return c.json({ ok: true, sent: Boolean(res.sent) });
  } catch (error) {
    return handleError(c, error);
  }
});
