import type {
  BiliBatchAvailabilityResponse,
  BiliGatewayStatus,
  BiliSeasonSeriesItem,
  BiliVideoCandidate,
  BiliVideoViewResult,
  CookieState,
} from "./types";

export class BiliGatewayRiskControlError extends Error {
  constructor(
    public readonly endpoint: string,
    public readonly retryAfterSec?: number,
    public readonly cookieState?: CookieState,
    message?: string,
  ) {
    super(message || `Bili gateway risk control at ${endpoint}`);
    this.name = "BiliGatewayRiskControlError";
  }
}

export interface BiliGatewayClientOptions {
  baseUrl: string;
  token: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class BiliGatewayClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private globalCircuitOpen = false;
  private replyCircuitOpen = false;

  constructor(options: BiliGatewayClientOptions) {
    this.baseUrl = options.baseUrl.trim().replace(/\/+$/, "");
    this.token = options.token.trim();
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  isConfigured(): boolean {
    return Boolean(this.baseUrl && this.token);
  }

  isGlobalCircuitOpen(): boolean {
    return this.globalCircuitOpen;
  }

  isReplyCircuitOpen(): boolean {
    return this.replyCircuitOpen;
  }

  private async request<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
    if (!this.isConfigured()) {
      throw new Error("BILI_GATEWAY_URL and BILI_GATEWAY_TOKEN are required");
    }
    if (this.globalCircuitOpen && !path.startsWith("/api/bili/status")) {
      throw new BiliGatewayRiskControlError(path);
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/json",
    };
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init.timeoutMs ?? this.timeoutMs),
    });
    const text = await response.text();
    let json: Record<string, unknown> = {};
    if (text) {
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        if (!response.ok) throw new Error(`Bili gateway ${path} HTTP ${response.status}: ${text.slice(0, 300)}`);
        throw new Error(`Bili gateway ${path} returned invalid JSON`);
      }
    }
    if (response.status === 503 && json.code === "RISK_CONTROL_OPEN") {
      this.globalCircuitOpen = true;
      throw new BiliGatewayRiskControlError(
        path,
        typeof json.retryAfterSec === "number" ? json.retryAfterSec : undefined,
        typeof json.cookieState === "string" ? (json.cookieState as CookieState) : undefined,
        typeof json.error === "string" ? json.error : undefined,
      );
    }
    if (response.status === 404) {
      throw new Error(`Bili gateway ${path} HTTP 404: 网关未启用（请确认 bili-live-tracker 已开启 BILI_GATEWAY_ENABLED）或网关地址配置有误`);
    }
    if (!response.ok || json.ok === false) {
      throw new Error(`Bili gateway ${path} HTTP ${response.status}: ${typeof json.error === "string" ? json.error : text.slice(0, 300)}`);
    }
    return json as T;
  }

  async getStatus(options: { refreshAuth?: boolean } = {}): Promise<BiliGatewayStatus> {
    const query = options.refreshAuth ? "?refreshAuth=true" : "";
    const data = await this.request<{
      ok: true;
      cookieState: CookieState;
      globalCircuitOpen: boolean;
      replyCircuitOpen: boolean;
      cooldownRemainingSec?: number;
      account?: { mid: number; uname: string };
    }>(`/api/bili/status${query}`);
    this.globalCircuitOpen = Boolean(data.globalCircuitOpen);
    this.replyCircuitOpen = Boolean(data.replyCircuitOpen);
    return {
      cookieState: data.cookieState ?? "none",
      globalCircuitOpen: this.globalCircuitOpen,
      replyCircuitOpen: this.replyCircuitOpen,
      cooldownRemainingSec: Number(data.cooldownRemainingSec ?? 0),
      ...(data.account ? { account: data.account } : {}),
    };
  }

  async getUpCollections(uid: string, page = 1, pageSize = 20): Promise<BiliSeasonSeriesItem[]> {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    const data = await this.request<{ ok: true; items: BiliSeasonSeriesItem[] }>(
      `/api/bili/up/${encodeURIComponent(uid)}/collections?${params.toString()}`,
    );
    return Array.isArray(data.items) ? data.items : [];
  }

  async getCollectionVideos(uid: string, kind: "season" | "series", id: number, page = 1, pageSize = 30): Promise<BiliVideoCandidate[]> {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    const data = await this.request<{ ok: true; items: BiliVideoCandidate[] }>(
      `/api/bili/up/${encodeURIComponent(uid)}/collections/${kind}/${id}/videos?${params.toString()}`,
    );
    return Array.isArray(data.items) ? data.items : [];
  }

  async getUpVideos(uid: string, page = 1, pageSize = 30): Promise<BiliVideoCandidate[]> {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    const data = await this.request<{ ok: true; items: BiliVideoCandidate[] }>(
      `/api/bili/up/${encodeURIComponent(uid)}/videos?${params.toString()}`,
    );
    return Array.isArray(data.items) ? data.items : [];
  }

  async searchVideos(keyword: string, page = 1, order: "pubdate" | "totalrank" | "click" = "pubdate"): Promise<BiliVideoCandidate[]> {
    const params = new URLSearchParams({ keyword, page: String(page), order });
    const data = await this.request<{ ok: true; items: BiliVideoCandidate[] }>(
      `/api/bili/search/videos?${params.toString()}`,
    );
    return Array.isArray(data.items) ? data.items : [];
  }

  async getVideoView(
    bvid: string,
    options: { includeTags?: boolean; includeReplies?: boolean; replyPageSize?: number } = {},
  ): Promise<BiliVideoViewResult> {
    const params = new URLSearchParams();
    if (options.includeTags) params.set("includeTags", "true");
    if (options.includeReplies && !this.replyCircuitOpen) params.set("includeReplies", "true");
    if (options.replyPageSize) params.set("replyPageSize", String(options.replyPageSize));
    const qs = params.toString();
    const data = await this.request<BiliVideoViewResult & { ok: true }>(
      `/api/bili/video/${encodeURIComponent(bvid)}${qs ? `?${qs}` : ""}`,
    );
    if (data.status === "ok" && data.replyCircuitOpen) {
      this.replyCircuitOpen = true;
    }
    return data;
  }

  async checkVideosAvailability(bvids: string[]): Promise<BiliBatchAvailabilityResponse> {
    if (!bvids.length) return { items: [], riskControlTriggered: false };
    // Batch check can take several minutes due to 3-5s serial throttling on the gateway
    const timeoutMs = Math.max(this.timeoutMs, bvids.length * 8_000 + 30_000);
    const data = await this.request<{ ok: true } & BiliBatchAvailabilityResponse>("/api/bili/videos/availability", {
      method: "POST",
      body: { bvids },
      timeoutMs,
    });
    if (data.riskControlTriggered) {
      this.globalCircuitOpen = true;
    }
    return {
      items: Array.isArray(data.items) ? data.items : [],
      riskControlTriggered: Boolean(data.riskControlTriggered),
    };
  }
}
