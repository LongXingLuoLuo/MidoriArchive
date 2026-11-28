export interface AppBindings {
  DB?: D1Database;
  DEV_BYPASS_ACCESS?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  TURNSTILE_SECRET_KEY?: string;
  IP_HASH_SALT?: string;
}

export interface AppEnv {
  Bindings: AppBindings;
}
