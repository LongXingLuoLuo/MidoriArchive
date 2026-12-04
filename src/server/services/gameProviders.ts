import type { WorkLookupConfig } from "../../shared/types";

type Fetcher = typeof fetch;
type Json = Record<string, any>;
const tokens = new Map<string, { token: string; expires: number }>();
const pending = new Map<string, Promise<string>>();

async function igdbToken(clientId: string, secret: string, fetcher: Fetcher): Promise<string> {
  const key = JSON.stringify([clientId, secret]);
  const cached = tokens.get(key);
  if (cached && cached.expires > Date.now()) return cached.token;
  const existing = pending.get(key);
  if (existing) return existing;
  const request = (async () => {
    const body = new URLSearchParams({ client_id: clientId, client_secret: secret, grant_type: "client_credentials" });
    const response = await fetcher("https://id.twitch.tv/oauth2/token", { method: "POST", body, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("IGDB authentication failed");
    const data = await response.json() as Json;
    if (typeof data.access_token !== "string" || !data.access_token) throw new Error("Invalid IGDB token");
    tokens.set(key, { token: data.access_token, expires: Date.now() + Math.max(0, Number(data.expires_in ?? 0) - 60) * 1000 });
    return data.access_token as string;
  })();
  pending.set(key, request);
  try { return await request; } finally { pending.delete(key); }
}

export async function queryIgdb(input: { query?: string; id?: string; clientId: string; clientSecret: string; fetcher: Fetcher; config: WorkLookupConfig }): Promise<Json[]> {
  const token = await igdbToken(input.clientId, input.clientSecret, input.fetcher);
  const selector = input.id && /^\d+$/.test(input.id) ? `where id = ${input.id};` : `search "${(input.query ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]/g, " ")}";`;
  const fields = "name,alternative_names.name,first_release_date,cover.image_id,artworks.image_id,screenshots.image_id,external_games.category,external_games.uid";
  const response = await input.fetcher(`${input.config.providers.igdb.apiBaseUrl ?? "https://api.igdb.com"}/v4/games`, {
    method: "POST", headers: { "Client-ID": input.clientId, Authorization: `Bearer ${token}`, "Content-Type": "text/plain" },
    body: `${selector} fields ${fields}; limit ${input.config.providers.igdb.maxResults};`, signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("IGDB request failed");
  const data = await response.json();
  return Array.isArray(data) ? data : [];
}

export async function queryVndb(input: { query?: string; id?: string; fetcher: Fetcher; config: WorkLookupConfig; screenshots?: boolean }): Promise<Json[]> {
  const response = await input.fetcher(`${input.config.providers.vndb.apiBaseUrl ?? "https://api.vndb.org"}/kana/vn`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ filters: input.id ? ["id", "=", input.id] : ["search", "=", input.query ?? ""],
      fields: `id,title,alttitle,titles{title,main,official,lang},released,image.url,extlinks{name,id}${input.screenshots ? ",screenshots.url" : ""}`,
      results: input.config.providers.vndb.maxResults }), signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("VNDB request failed");
  const data = await response.json() as Json;
  return Array.isArray(data.results) ? data.results : [];
}

export function igdbSteamId(item: Json): string | null {
  const id = item.external_games?.find((x: Json) => x.category === 1 && /^\d+$/.test(String(x.uid)))?.uid;
  return id == null ? null : String(id);
}
export function vndbSteamId(item: Json): string | null {
  const id = item.extlinks?.find((x: Json) => String(x.name).toLowerCase() === "steam" && /^\d+$/.test(String(x.id)))?.id;
  return id == null ? null : String(id);
}
export function igdbImage(id: unknown, size: string, config: WorkLookupConfig): string | null {
  return typeof id === "string" && /^[a-zA-Z0-9_-]+$/.test(id) ? `${config.providers.igdb.imageBaseUrl ?? "https://images.igdb.com"}/igdb/image/upload/${size}/${id}.jpg` : null;
}
export function vndbImage(value: unknown, config: WorkLookupConfig): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    return config.providers.vndb.imageBaseUrl && url.hostname === "t.vndb.org" ? `${config.providers.vndb.imageBaseUrl}${url.pathname}${url.search}` : url.href;
  } catch { return null; }
}
