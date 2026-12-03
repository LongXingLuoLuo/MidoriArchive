import type { DbClient } from "../db";
import { pollBilibiliLiveStatus } from "./liveSessions";

export function startLivePollScheduler(db: DbClient, options?: { intervalMs?: number; poll?: (db: DbClient) => Promise<unknown>; onError?: (error: unknown) => void }) {
  const { intervalMs = 120_000, poll = pollBilibiliLiveStatus, onError = (error: unknown) => console.error("[cron:live-poll]", error) } = options ?? {};
  let running = false;
  const runOnce = async (): Promise<boolean> => {
    if (running) return false;
    running = true;
    try { await poll(db); } catch (error) { onError(error); } finally { running = false; }
    return true;
  };
  const timer = intervalMs > 0 ? setInterval(() => { void runOnce(); }, intervalMs) : undefined;
  timer?.unref?.();
  return { runOnce, stop: () => { if (timer) clearInterval(timer); } };
}
