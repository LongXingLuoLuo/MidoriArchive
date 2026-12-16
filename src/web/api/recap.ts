import type {
  PublicRecapResponse,
  RecapEntryConfig,
  RecapEntryConfigResponse,
} from "@/shared/types";
import { AdminApiError } from "@/web/api/admin";
import { PublicApiError } from "@/web/api/public";

async function requestPublicRecapJson<T>(
  url: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  const payload = (await response.json().catch(() => null)) as
    | ({ ok?: boolean; error?: string } & Record<string, unknown>)
    | null;

  if (!response.ok || payload?.ok === false) {
    const message =
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error
        : `请求失败（${response.status}）`;
    throw new PublicApiError(response.status, message);
  }

  return payload as T;
}

async function requestAdminRecapJson<T>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, {
    ...init,
    credentials: "include",
    headers,
  });

  const payload = (await response.json().catch(() => null)) as
    | ({ ok?: boolean; error?: string; code?: string; details?: unknown } & Record<
        string,
        unknown
      >)
    | null;

  if (!response.ok || payload?.ok === false) {
    const message =
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error
        : `请求失败（${response.status}）`;
    throw new AdminApiError(
      response.status,
      message,
      payload?.details,
      typeof payload?.code === "string" ? payload.code : undefined,
    );
  }

  return payload as T;
}

/**
 * 获取公开年度报告数据。
 * 未传 year 时请求 `/api/public/recap` 由后端返回默认年份；
 * 传入 year 时请求 `/api/public/recap/:year`。
 */
export async function fetchPublicRecap(
  year?: number,
  signal?: AbortSignal,
): Promise<PublicRecapResponse> {
  const endpoint =
    typeof year === "number" && Number.isInteger(year) && year > 2000
      ? `/api/public/recap/${year}`
      : "/api/public/recap";
  const payload = await requestPublicRecapJson<
    PublicRecapResponse & { ok?: boolean }
  >(endpoint, signal);

  return {
    year: payload.year,
    availableYears: Array.isArray(payload.availableYears)
      ? payload.availableYears
      : [],
    generatedAt: payload.generatedAt,
    overview: payload.overview,
    contentMix: Array.isArray(payload.contentMix) ? payload.contentMix : [],
    featuredWorksLegend: Array.isArray(payload.featuredWorksLegend)
      ? payload.featuredWorksLegend
      : [],
    monthly: Array.isArray(payload.monthly) ? payload.monthly : [],
    schedule: payload.schedule,
    topGames: Array.isArray(payload.topGames) ? payload.topGames : [],
    watchWorks: Array.isArray(payload.watchWorks) ? payload.watchWorks : [],
  };
}

/** 获取后台「年度报告入口显示策略」配置 */
export async function fetchRecapEntryConfig(
  signal?: AbortSignal,
): Promise<RecapEntryConfigResponse> {
  const { ok: _ok, ...data } = await requestAdminRecapJson<
    { ok: true } & RecapEntryConfigResponse
  >("/api/admin/settings/recap-entry", { method: "GET", signal });
  return data;
}

/** 更新后台「年度报告入口显示策略」配置 */
export async function updateRecapEntryConfig(
  config: RecapEntryConfig,
): Promise<RecapEntryConfigResponse> {
  const { ok: _ok, ...data } = await requestAdminRecapJson<
    { ok: true } & RecapEntryConfigResponse
  >("/api/admin/settings/recap-entry", {
    method: "PUT",
    body: JSON.stringify(config),
  });
  return data;
}

/** 重置后台「年度报告入口显示策略」为默认值 */
export async function resetRecapEntryConfig(): Promise<RecapEntryConfigResponse> {
  const { ok: _ok, ...data } = await requestAdminRecapJson<
    { ok: true } & RecapEntryConfigResponse
  >("/api/admin/settings/recap-entry", { method: "DELETE" });
  return data;
}
