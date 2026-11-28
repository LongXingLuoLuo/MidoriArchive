export type ThemeId = "neutral-mint" | "warm-paper" | "midnight-tea";
export type SegmentCategory = "watch" | "game" | "book" | "chat" | "highlight" | "other";
export type SourceType = "official" | "archive_group" | "wild_backup" | "clip";
export type WorkProgressStatus = "planned" | "in_progress" | "completed" | "paused" | "dropped";

export interface HealthResponse {
  ok: boolean;
  service: string;
  phase: string;
  timestamp: string;
  d1: {
    connected: boolean;
    latencyMs?: number;
    error?: string;
  };
}

export interface PublicMetaResponse {
  name: string;
  subtitle: string;
  streamerName: string;
  timezone: string;
  phase: string;
  defaultTheme: ThemeId;
}
