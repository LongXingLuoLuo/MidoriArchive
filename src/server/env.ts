import type { Database } from "bun:sqlite";
import type { Context } from "hono";
import type { AdminUser } from "../shared/types";
import type { DbClient } from "./db";

export interface AppBindings {
  db?: DbClient;
  sqlite?: Database;
  PORT?: string;
  DATA_DIR?: string;
  NODE_ENV?: string;
  SESSION_SECRET?: string;
  ADMIN_OWNER_UIDS?: string;
  ADMIN_FALLBACK_PASSWORD?: string;
  LIVE_INGEST_TOKEN?: string;
  TMDB_API_TOKEN?: string;
  IGDB_CLIENT_ID?: string;
  IGDB_CLIENT_SECRET?: string;
  STEAMGRIDDB_API_KEY?: string;
  ENABLE_LIVE_POLL_CRON?: string;
  IMAGE_CACHE_MAX_MB?: string;
  TRUST_PROXY?: string;
  DEV_BYPASS_ACCESS?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
  IP_HASH_SALT?: string;
  SUGGESTION_ALLOW_MATH_FALLBACK?: string;
  SUGGESTION_RECEIPT_SECRET?: string;
  peerIp?: string;
}

export interface AppEnv {
  Bindings: AppBindings;
  Variables: {
    adminUser?: AdminUser;
    requestDb?: DbClient;
    requestSqlite?: Database;
    runtimeEnv?: AppBindings;
  };
}

export function getRuntimeEnv(c: Context<AppEnv>): AppBindings {
  return c.get("runtimeEnv") ?? c.env ?? {};
}
export function getRequestDb(c: Context<AppEnv>): DbClient | undefined {
  return c.get("requestDb") ?? getRuntimeEnv(c).db;
}
export function getRequestSqlite(c: Context<AppEnv>): Database | undefined {
  return c.get("requestSqlite") ?? getRuntimeEnv(c).sqlite;
}
