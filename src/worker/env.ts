export interface AppBindings {
  DB?: D1Database;
  ASSETS?: Fetcher;
  DEV_BYPASS_ACCESS?: string;
  DEV_ADMIN_EMAIL?: string;
  ENVIRONMENT?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  TURNSTILE_SECRET_KEY?: string;
  IP_HASH_SALT?: string;
  TMDB_API_TOKEN?: string;
  LIVE_INGEST_TOKEN?: string;
}

export interface AppEnv {
  Bindings: AppBindings;
  Variables: { adminUser?: { email: string; authMode: "cloudflare-access" | "dev-bypass" } };
}
