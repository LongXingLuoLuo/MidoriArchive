import { afterEach, describe, expect, it } from "vitest";
import { app } from "../src/worker/index";
import { createTestD1 } from "./helpers/d1Mock";
import { sortVideoSources } from "../src/worker/services/admin";

describe("admin CRUD with real SQLite constraints", () => {
  const databases: ReturnType<typeof createTestD1>[] = [];
  afterEach(() => { for (const db of databases.splice(0)) db.sqlite.close(); });
  it("creates multiple works and treats repeated external references idempotently", async () => {
    const test = createTestD1(); databases.push(test);
    const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true" };
    const post = (items: unknown[]) => app.request("/api/admin/works/batch", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items }),
    }, env);
    const season = (n: number) => ({ title: `Season ${n}`, category: "anime", externalRef: `bgm:${n}`, coverUrl: "landscape", posterUrl: "portrait" });
    const first = await post([season(1), season(2), season(1)]);
    expect(first.status).toBe(201);
    const firstResult = await first.json() as any;
    expect(firstResult.created).toHaveLength(2);
    expect(firstResult.existing).toHaveLength(1);
    expect(firstResult.existing[0].id).toBe(firstResult.created[0].id);
    expect(firstResult.created[0]).toMatchObject({ streamCount: 0, latestEpisode: null, latestProgressNote: null });
    expect(firstResult.created[0]).toMatchObject({ coverUrl: "landscape", posterUrl: "portrait" });
    const second = await post([season(2), season(3)]);
    expect(second.status).toBe(201);
    const secondResult = await second.json() as any;
    expect(secondResult.created.map((x: any) => x.externalRef)).toEqual(["bgm:3"]);
    expect(secondResult.existing.map((x: any) => x.externalRef)).toEqual(["bgm:2"]);
    expect((await post([])).status).toBe(400);
    expect((await post(Array.from({ length: 31 }, (_, i) => season(i)))).status).toBe(400);
  });
  it("sorts sources by availability, type, creation time, then ID", () => {
    const source = (id: string, sourceType: string, availability = "active", createdAt = "2026-01-01") =>
      ({ id, sourceType, availability, createdAt });
    const items = [
      source("reported", "official", "reported"), source("clip", "clip"), source("archive-b", "archive_group", "active", "2026-01-02"),
      source("wild", "wild_backup"), source("archive-a2", "archive_group"), source("official", "official"),
      source("archive-a1", "archive_group"), source("broken", "official", "broken"),
    ];
    expect(sortVideoSources(items).map((x) => x.id)).toEqual(["official", "archive-a1", "archive-a2", "archive-b", "wild", "clip", "reported", "broken"]);
  });
  it("separates work categories and manages multiple stream categories", async () => {
    const test = createTestD1(); databases.push(test);
    const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true" };
    const request = async (method: string, path: string, data?: unknown, expected = 200) => {
      const response = await app.request(`/api/admin${path}`, { method, ...(data === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(data) }) }, env);
      const result = await response.json() as Record<string, any>;
      expect(response.status, JSON.stringify(result)).toBe(expected);
      return result;
    };
    for (const category of ["game", "anime", "movie", "tokusatsu", "drama", "book", "other"]) {
      const item = (await request("POST", "/works", { slug: category, title: category, category }, 201)).item;
      expect((await request("GET", `/works?category=${category}`)).items.map((work: any) => work.id)).toEqual([item.id]);
    }
    await request("POST", "/works", { slug: "bad", title: "bad", category: "dream_flower" }, 400);
    await request("POST", "/streams", { title: "Duplicate", streamDate: "2026-01-01", categories: ["chat", "chat"] }, 400);
    const stream = (await request("POST", "/streams", { title: "Show", streamDate: "2026-01-01", categories: ["dream_flower", "chat"] }, 201)).item;
    expect(stream.categories).toEqual(["chat", "dream_flower"]);
    await request("POST", "/streams", { title: "Other", streamDate: "2026-01-02", categories: ["chat"] }, 201);
    expect((await request("GET", "/streams?category=dream_flower")).items.map((item: any) => item.id)).toEqual([stream.id]);
    expect((await request("GET", "/streams?q=梦境之花")).items.map((item: any) => item.id)).toEqual([stream.id]);
    expect(test.sqlite.prepare("select search_text from streams where id = ?").get(stream.id)!.search_text).toContain("梦境之花");
    expect((await request("PATCH", `/streams/${stream.id}`, { categories: ["radio"] })).item.categories).toEqual(["radio"]);
    expect((await request("GET", "/streams?category=dream_flower")).items).toHaveLength(0);
    expect(test.sqlite.prepare("select search_text from streams where id = ?").get(stream.id)!.search_text).not.toContain("梦境之花");
    expect((await request("PATCH", `/streams/${stream.id}`, { categories: [] })).item.categories).toEqual([]);
    await request("PATCH", `/streams/${stream.id}`, { categories: ["chat"] });
    await request("DELETE", `/streams/${stream.id}`);
    expect(test.sqlite.prepare("select count(*) as n from stream_categories where stream_id = ?").get(stream.id)!.n).toBe(0);
    expect(test.sqlite.prepare("PRAGMA foreign_key_list(stream_categories)").all()).toEqual(expect.arrayContaining([expect.objectContaining({ table: "streams", on_delete: "CASCADE" })]));
  });
  it("completes the admin workflow", async () => {
    const test = createTestD1(); databases.push(test);
    const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true" };
    const request = async (method: string, path: string, data?: unknown, expected = 200) => {
      const response = await app.request(`/api/admin${path}`, { method, ...(data === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(data) }) }, env);
      const result = await response.json() as Record<string, any>;
      expect(response.status, JSON.stringify(result)).toBe(expected);
      return result;
    };
    const workData = { slug: "work", title: "Original Work", category: "game", aliases: ["Alias"] };
    const work = (await request("POST", "/works", workData, 201)).item;
    await request("POST", "/works", workData, 409);
    expect((await request("GET", "/works?q=alias")).items).toHaveLength(1);
    expect((await request("GET", `/works/${work.id}`)).item.id).toBe(work.id);
    const tag = (await request("POST", "/tags", { name: "Tag One" }, 201)).item;
    await request("POST", "/tags", { name: "Tag One" }, 409);
    const tag2 = (await request("POST", "/tags", { name: "Second" }, 201)).item;
    const stream = (await request("POST", "/streams", { title: "Show", streamDate: "2026-01-01", tagIds: [tag.id, tag2.id] }, 201)).item;
    const other = (await request("POST", "/streams", { title: "Other", streamDate: "2026-01-02" }, 201)).item;
    const one = (await request("POST", `/streams/${stream.id}/sources`, { bvid: "BV1234567890", title: "One", uploaderName: "u", sourceType: "official", availability: "reported" }, 201)).item;
    const two = (await request("POST", `/streams/${stream.id}/sources`, { bvid: "BV1234567891", title: "Two", uploaderName: "u", sourceType: "clip" }, 201)).item;
    await request("POST", `/streams/${stream.id}/sources`, { bvid: "BV1234567890", title: "dup", uploaderName: "u", sourceType: "official" }, 409);
    expect((await request("GET", `/streams/${stream.id}`)).item.sources.map((x: any) => x.id)).toEqual([two.id, one.id]);
    const node = (await request("POST", `/streams/${stream.id}/segments`, { title: "Manual", segmentType: "main", sourceId: one.id, workId: work.id }, 201)).item;
    await request("POST", `/streams/${other.id}/segments`, { title: "Wrong", segmentType: "main", sourceId: one.id }, 400);
    await request("PATCH", `/segments/${node.id}`, { sourceId: "" }, 400);
    await request("PATCH", `/sources/${two.id}`, { bvid: "bad" }, 400);
    await request("PATCH", `/sources/${two.id}`, { bvid: "BV1234567890" }, 409);
    await request("PATCH", `/streams/${stream.id}`, { title: "Updated" });
    expect((await request("GET", "/streams?status=draft&q=updated")).items).toHaveLength(1);
    const preview = await request("POST", "/segments/parse", { rawText: "00:30 游戏" });
    expect(preview.segments).toHaveLength(1);
    const imported = await request("POST", `/streams/${stream.id}/segments/import`, { rawText: "00:30 游戏\n01:00 番剧", sourceId: one.id, mode: "append" }, 201);
    expect(imported.items.map((x: any) => x.startSec)).toEqual([30, 60]);
    const meta = test.sqlite.prepare("select ai_raw_meta, search_text from streams where id = ?").get(stream.id)!;
    expect(JSON.parse(meta.ai_raw_meta as string).source).toBe("rule_import");
    expect(meta.search_text).toContain("original work");
    expect(meta.search_text).toContain("tag one");
    await request("PATCH", `/works/${work.id}`, { title: "Renamed" });
    const search = test.sqlite.prepare("select search_text from streams where id = ?").get(stream.id)!.search_text as string;
    expect(search).toContain("renamed"); expect(search).not.toContain("original work");
    expect(test.sqlite.prepare("select search_text from works where id = ?").get(work.id)!.search_text).toContain("renamed");
    await request("PATCH", `/streams/${stream.id}/status`, { status: "published" });
    expect((await request("PATCH", `/streams/${stream.id}/status`, { status: "archived" })).item.status).toBe("archived");
    await request("DELETE", `/sources/${one.id}`);
    expect((await request("GET", `/streams/${stream.id}`)).item.segments.find((x: any) => x.id === node.id)).toBeUndefined();
    await request("POST", `/streams/${stream.id}/segments/import`, { rawText: "02:00 替换", sourceId: two.id, mode: "replace" }, 201);
    expect((await request("GET", `/streams/${stream.id}`)).item.segments).toHaveLength(1);
    await request("PATCH", `/tags/${tag.id}`, { name: "Changed" });
    expect(test.sqlite.prepare("select search_text from streams where id = ?").get(stream.id)!.search_text).toContain("changed");
    await request("DELETE", `/tags/${tag.id}`);
    expect(test.sqlite.prepare("select search_text from streams where id = ?").get(stream.id)!.search_text).not.toContain("changed");
    const linked = (await request("POST", `/streams/${stream.id}/segments`, { title: "Linked", segmentType: "main", sourceId: two.id, workId: work.id }, 201)).item;
    await request("DELETE", `/works/${work.id}`);
    const afterWorkDelete = (await request("GET", `/streams/${stream.id}`)).item;
    expect(afterWorkDelete.segments.find((x: any) => x.id === linked.id).workId).toBeNull();
    expect(test.sqlite.prepare("select search_text from streams where id = ?").get(stream.id)!.search_text).not.toContain("renamed");
    await request("DELETE", `/streams/${stream.id}`);
    expect(test.sqlite.prepare("select count(*) as n from segments where stream_id = ?").get(stream.id)!.n).toBe(0);
    expect(test.sqlite.prepare("select count(*) as n from video_sources where stream_id = ?").get(stream.id)!.n).toBe(0);
    await request("GET", `/streams/${stream.id}`, undefined, 404);
  });
  it("rejects missing D1 and invalid requests", async () => {
    const noDb = await app.request("/api/admin/works", {}, { DEV_BYPASS_ACCESS: "true" });
    expect(noDb.status).toBe(503);
    const test = createTestD1(); databases.push(test);
    const response = await app.request("/api/admin/works", { method: "POST", body: "{" }, { DB: test.d1, DEV_BYPASS_ACCESS: "true" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, details: expect.any(Array) });
  });
  it("derives work progress and isolates source-specific timeline replacement", async () => {
    const test = createTestD1(); databases.push(test); const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true" };
    const request = async (method: string, path: string, data?: unknown, status = 200) => {
      const response = await app.request(`/api/admin${path}`, { method, ...(data === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(data) }) }, env);
      const result = await response.json() as any; expect(response.status, JSON.stringify(result)).toBe(status); return result;
    };
    const work = (await request("POST", "/works", { title: "Example", category: "anime", totalEpisodes: 12, externalRef: "bgm:1" }, 201)).item;
    expect(work.slug).toBe("example"); expect(work).not.toHaveProperty("notes");
    await request("POST", "/works", { title: "Other", category: "anime", externalRef: "bgm:1" }, 409);
    const first = (await request("POST", "/streams", { title: "First", streamDate: "2026-01-01", works: [{ workId: work.id, episodeEnd: 12 }] }, 201)).item;
    expect(first).not.toHaveProperty("summary");
    const second = (await request("POST", "/streams", { title: "Second", streamDate: "2026-01-02" }, 201)).item;
    const update = await request("PUT", `/streams/${second.id}/works/${work.id}`, { episodeEnd: 3, progressNote: "Latest" });
    expect(update.suggestComplete).toBe(false);
    expect(update.item.work).toMatchObject({ streamCount: 2, latestEpisode: 12, latestProgressNote: "Latest" });
    expect((await request("PUT", `/streams/${second.id}/works/${work.id}`, { episodeEnd: 12 })).suggestComplete).toBe(true);
    expect((await request("GET", "/streams?q=example")).items).toHaveLength(2);
    const source = async (bvid: string) => (await request("POST", `/streams/${second.id}/sources`, { bvid, title: "Video", uploaderName: "U", sourceType: "official" }, 201)).item;
    const a = await source("BV1234567890"), b = await source("BV1234567891");
    await request("POST", `/streams/${second.id}/segments`, { title: "No source" }, 400);
    await request("POST", `/streams/${second.id}/segments`, { sourceId: b.id, title: "Keep", pageNum: 2, startSec: 10, workId: work.id }, 201);
    await request("POST", `/streams/${second.id}/segments/import`, { sourceId: a.id, rawText: "00:30 B\n00:10 A", mode: "replace" }, 201);
    const detail = (await request("GET", `/streams/${second.id}`)).item;
    expect(detail.segments.map((x: any) => x.title)).toEqual(["A", "B", "Keep"]);
    expect(detail.works[0].workId).toBe(work.id);
    await request("DELETE", `/sources/${a.id}`);
    expect((await request("GET", `/streams/${second.id}`)).item.segments).toHaveLength(1);
    await request("DELETE", `/streams/${second.id}/works/${work.id}`);
    expect((await request("GET", `/works/${work.id}`)).item.streamCount).toBe(1);
  });
  it("refuses empty replace imports without changing segments or metadata", async () => {
    const test = createTestD1(); databases.push(test);
    const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true" };
    const post = (path: string, data: unknown) => app.request(`/api/admin${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data),
    }, env);
    const created = await (await post("/streams", { title: "Show", streamDate: "2026-01-01" })).json() as { item: { id: string } };
    const id = created.item.id;
    const source = await (await post(`/streams/${id}/sources`, { bvid: "BV1234567890", title: "Video", uploaderName: "U", sourceType: "official" })).json() as { item: { id: string } };
    await post(`/streams/${id}/segments/import`, { rawText: "00:10 Original", sourceId: source.item.id, mode: "replace" });
    const before = test.sqlite.prepare("select ai_raw_meta, search_text, updated_at from streams where id = ?").get(id);
    const nodes = test.sqlite.prepare("select * from segments where stream_id = ?").all(id);
    for (const rawText of ["unrecognized line", ""]) {
      const response = await post(`/streams/${id}/segments/import`, { rawText, sourceId: source.item.id, mode: "replace" });
      expect(response.status).toBe(400);
      const result = await response.json() as { error: string; details: unknown[] };
      expect(result.error).toBe("No valid timeline segments parsed; replace aborted");
      expect(result.details).toHaveLength(rawText ? 1 : 0);
      expect(test.sqlite.prepare("select * from segments where stream_id = ?").all(id)).toEqual(nodes);
      expect(test.sqlite.prepare("select ai_raw_meta, search_text, updated_at from streams where id = ?").get(id)).toEqual(before);
    }
  });
  it("validates segment end against effective start on create and partial updates", async () => {
    const test = createTestD1(); databases.push(test);
    const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true" };
    const send = (method: string, path: string, data: unknown) => app.request(`/api/admin${path}`, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(data),
    }, env);
    const created = await (await send("POST", "/streams", { title: "Show", streamDate: "2026-01-01" })).json() as { item: { id: string } };
    const source = await (await send("POST", `/streams/${created.item.id}/sources`, { bvid: "BV1234567890", title: "Video", uploaderName: "U", sourceType: "official" })).json() as { item: { id: string } };
    const path = `/streams/${created.item.id}/segments`;
    for (const times of [{ endSec: 0 }, { startSec: 10, endSec: 10 }, { startSec: 10, endSec: 9 }]) {
      const response = await send("POST", path, { title: "Node", sourceId: source.item.id, segmentType: "chat", ...times });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: "endSec must be greater than startSec" });
    }
    const response = await send("POST", path, { title: "Node", sourceId: source.item.id, segmentType: "chat", startSec: 10, endSec: 20 });
    expect(response.status).toBe(201);
    const node = await response.json() as { item: { id: string } };
    for (const times of [{ startSec: 20 }, { endSec: 10 }, { startSec: 30, endSec: 29 }]) {
      const rejected = await send("PATCH", `/segments/${node.item.id}`, times);
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toMatchObject({ error: "endSec must be greater than startSec" });
    }
    const cleared = await send("PATCH", `/segments/${node.item.id}`, { startSec: 30, endSec: null });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({ item: { startSec: 30, endSec: null } });
  });
  it("orders all streams and filtered drafts by stream date descending", async () => {
    const test = createTestD1(); databases.push(test);
    const env = { DB: test.d1, DEV_BYPASS_ACCESS: "true" };
    const post = (data: unknown) => app.request("/api/admin/streams", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data),
    }, env);
    await post({ title: "Newer Published", streamDate: "2026-11-30", status: "published" });
    await post({ title: "Older Draft", streamDate: "2026-11-01", status: "draft" });
    await post({ title: "Newest Archived", streamDate: "2026-12-01", status: "archived" });
    await post({ title: "Newer Draft", streamDate: "2026-11-15", status: "draft" });
    const list = await (await app.request("/api/admin/streams", {}, env)).json() as { items: Array<{ title: string; status: string }> };
    expect(list.items.map((x) => `${x.status}:${x.title}`)).toEqual([
      "archived:Newest Archived",
      "published:Newer Published",
      "draft:Newer Draft",
      "draft:Older Draft",
    ]);
    const drafts = await (await app.request("/api/admin/streams?status=draft", {}, env)).json() as { items: Array<{ title: string; status: string }> };
    expect(drafts.items.map((x) => `${x.status}:${x.title}`)).toEqual([
      "draft:Newer Draft",
      "draft:Older Draft",
    ]);
  });
});
