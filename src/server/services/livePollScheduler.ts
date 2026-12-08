import type { DbClient } from "../db";
import { pollBilibiliLiveStatus } from "./liveSessions";

type LivePollConfig = { enabled: boolean; intervalMs: number };

export interface LivePollScheduler {
  runOnce(): Promise<boolean>;
  stop(): void;
  reload(next: LivePollConfig): void;
  getStatus(): LivePollConfig & { running: boolean };
}

export function startLivePollScheduler(db: DbClient, options?: { enabled?: boolean; intervalMs?: number; poll?: (db: DbClient) => Promise<unknown>; onError?: (error: unknown) => void }): LivePollScheduler {
  const { enabled = true, intervalMs = 120_000, poll = pollBilibiliLiveStatus, onError = (error: unknown) => console.error("[cron:live-poll]", error) } = options ?? {};
  let config: LivePollConfig = { enabled: false, intervalMs };
  let timer: ReturnType<typeof setInterval> | undefined;
  let running = false;
  const runOnce = async (): Promise<boolean> => {
    if (running) return false;
    running = true;
    try { await poll(db); } catch (error) { onError(error); } finally { running = false; }
    return true;
  };
  const reload = (next: LivePollConfig) => {
    if (config.enabled === next.enabled && config.intervalMs === next.intervalMs) return;
    if (timer !== undefined) clearInterval(timer);
    config = { ...next };
    timer = config.enabled && config.intervalMs > 0
      ? setInterval(() => { void runOnce(); }, config.intervalMs) : undefined;
    timer?.unref?.();
  };
  reload({ enabled, intervalMs });
  return {
    runOnce,
    reload,
    stop: () => reload({ ...config, enabled: false }),
    getStatus: () => ({ ...config, running }),
  };
}
