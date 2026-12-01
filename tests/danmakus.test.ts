import { afterEach, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { clearDanmakusCache, fetchDanmakusLives, setDanmakusTestFetcher } from "../src/worker/services/danmakus";
import { createTestD1 } from "./helpers/d1Mock";

afterEach(() => { setDanmakusTestFetcher(); clearDanmakusCache(); });

it("normalizes finished lives, caches per UID, and refreshes on demand", async () => {
  let calls = 0;
  setDanmakusTestFetcher((async (input: RequestInfo | URL) => {
    calls++; expect(String(input)).toContain("/api/v2/channel?uId=2132180406");
    return Response.json({ data: { lives: [
      { liveId: "a", title: " 夜场 ", isFinish: true, startDate: Date.parse("2026-01-01T16:05:00Z"), stopDate: Date.parse("2026-01-01T16:10:00Z") },
      { liveId: "short", isFinish: true, startDate: 1000000, stopDate: 1299999 },
      { liveId: "ongoing", isFinish: false, startDate: 1000000, stopDate: 2000000 },
      { liveId: "bad", isFinish: true, startDate: null, stopDate: 2000000 },
    ] } });
  }) as typeof fetch);
  expect(await fetchDanmakusLives()).toMatchObject([{ liveId: "a", title: "夜场", streamDate: "2026-01-02", startTime: "00:05", durationSec: 300 }]);
  await fetchDanmakusLives(); expect(calls).toBe(1);
  await fetchDanmakusLives(undefined, { forceRefresh: true }); expect(calls).toBe(2);
});

it("filters dates and titles, marks saved lives, and rejects duplicate bindings", async () => {
  const test = createTestD1();
  try {
    let calls = 0;
    setDanmakusTestFetcher((async () => {
      calls++;
      return Response.json({ lives: [
        { liveId: "next", title: "游戏", isFinish: true, startDate: "2026-01-03T12:00:00Z", stopDate: "2026-01-03T13:00:00Z" },
        { liveId: "same", title: "游戏 夜场", isFinish: true, startDate: "2026-01-02T12:00:00Z", stopDate: "2026-01-02T13:00:00Z" },
        { liveId: "prev", title: "聊天", isFinish: true, startDate: "2026-01-01T12:00:00Z", stopDate: "2026-01-01T13:00:00Z" },
        { liveId: "old", title: "游戏", isFinish: true, startDate: "2025-12-30T12:00:00Z", stopDate: "2025-12-30T13:00:00Z" },
      ] });
    }) as typeof fetch);
    const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true" };
    const post = () => app.request("/api/admin/streams", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "存档", streamDate: "2026-01-02", externalLiveId: "same" }) }, env);
    const created = await post(); expect(created.status).toBe(201);
    const saved = await created.json() as any; expect(saved.item.externalLiveId).toBe("same");
    const duplicate = await post(); expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toEqual({ ok: false, error: "该 Danmakus 直播场次已存在于档案库中", existingStreamId: saved.item.id });
    const get = async (query: string) => (await app.request(`/api/admin/danmakus/lives?${query}`, {}, env)).json() as Promise<any>;
    const list = await get("date=2026-01-02");
    expect(list.items.map((x: any) => x.liveId)).toEqual(["same", "next", "prev"]);
    expect(list.items[0].existingStreamId).toBe(saved.item.id);
    expect(list.items[1].existingStreamId).toBeNull();
    expect((await get("date=2026-01-02&q=游戏&limit=1")).items.map((x: any) => x.liveId)).toEqual(["same"]);
    expect((await get("q=2026-01-01")).items[0].liveId).toBe("prev");
    expect(calls).toBe(1); await get("refresh=1"); expect(calls).toBe(2);
    setDanmakusTestFetcher((async () => { throw new Error("offline"); }) as typeof fetch);
    const failure = await app.request("/api/admin/danmakus/lives?refresh=1", {}, env);
    expect(failure.status).toBe(502); expect(await failure.json()).toMatchObject({ ok: false });
  } finally { test.sqlite.close(); }
});

it("imports multiple Danmakus lives as drafts and skips existing and repeated IDs", async () => {
  const test = createTestD1();
  try {
    const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true" };
    const items = [
      { externalLiveId: "one", title: "第一场", streamDate: "2026-01-01", startTime: "12:30", durationSec: 3600 },
      { externalLiveId: "two", title: "第二场", streamDate: "2026-01-02" },
      { externalLiveId: "one", title: "重复", streamDate: "2026-01-03" },
    ];
    const post = (data: unknown) => app.request("/api/admin/streams/batch-danmakus", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items: data }),
    }, env);
    const first = await post(items);
    expect(first.status).toBe(201);
    const result = await first.json() as any;
    expect(result.created).toHaveLength(2);
    expect(result.created[0]).toMatchObject({ externalLiveId: "one", title: "第一场", status: "draft", quickTags: [], startTime: "12:30", durationSec: 3600 });
    expect(result.created[1]).toMatchObject({ externalLiveId: "two", status: "draft" });
    expect(result.skippedLiveIds).toEqual(["one"]);
    const second = await post([items[0], { externalLiveId: "three", title: "第三场", streamDate: "2026-01-04" }, items[1]]);
    expect(second.status).toBe(201);
    expect(await second.json()).toMatchObject({ created: [{ externalLiveId: "three", status: "draft" }], skippedLiveIds: ["one", "two"] });
    const third = await post(items);
    expect(third.status).toBe(200);
    expect(await third.json()).toEqual({ ok: true, created: [], skippedLiveIds: ["one", "two", "one"] });
  } finally { test.sqlite.close(); }
});
