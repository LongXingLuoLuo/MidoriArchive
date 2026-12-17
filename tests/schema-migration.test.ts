import { expect, it } from "bun:test";
import { createTestDb } from "./helpers/testDb";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { createDb, runMigrations } from "../src/server/db";

it("migrates both legacy tracked UP roles without changing other fields and runs only once", () => {
  const directory = join(process.cwd(), "drizzle");
  const previous = mkdtempSync(join(tmpdir(), "tracked-up-migrations-"));
  const migration = "0011_tracked_up_roles";
  const sqlite = new Database(":memory:");
  try {
    const journal = JSON.parse(readFileSync(join(directory, "meta", "_journal.json"), "utf8"));
    const entries = journal.entries.filter((entry: { tag: string }) => entry.tag < migration);
    mkdirSync(join(previous, "meta"));
    writeFileSync(join(previous, "meta", "_journal.json"), JSON.stringify({ ...journal, entries }));
    for (const { tag } of entries) copyFileSync(join(directory, tag + ".sql"), join(previous, tag + ".sql"));

    const db = createDb(sqlite);
    runMigrations(db, previous);
    sqlite.exec(`
      INSERT INTO tracked_ups (uid, name, avatar_url, role, is_active, show_in_thanks, created_at, updated_at)
      VALUES ('101', 'Archive', 'https://example.com/a.jpg', 'archiver', 1, 0, 't1', 't2'),
             ('102', 'Clips', NULL, 'clipper', 0, 1, 't3', 't4');
    `);
    const select = sqlite.query("SELECT * FROM tracked_ups ORDER BY uid");
    const before = select.all() as Array<Record<string, unknown> & { role: string }>;
    const expected = before.map(({ role, ...row }) => ({ ...row, roles_json: JSON.stringify([role]), source_priority: role === "archiver" ? 1 : null }));
    runMigrations(db, directory);
    expect(select.all()).toEqual(expected);
    const history = sqlite.query("SELECT * FROM __drizzle_migrations ORDER BY id").all();
    expect(history).toHaveLength(journal.entries.length);
    runMigrations(db, directory);
    expect(select.all()).toEqual(expected);
    expect(sqlite.query("SELECT * FROM __drizzle_migrations ORDER BY id").all()).toEqual(history);
  } finally {
    sqlite.close();
    rmSync(previous, { recursive: true, force: true });
  }
});

it("backfills legacy recording priorities and appends the other archivers in creation order", () => {
  const sqlite = new Database(":memory:");
  try {
    const directory = join(process.cwd(), "drizzle");
    const migration = "0012_tracked_up_source_priority.sql";
    const statements = (name: string) =>
      readFileSync(join(directory, name), "utf8").split("--> statement-breakpoint");
    for (const name of readdirSync(directory).filter(name => name.endsWith(".sql") && name < migration).sort()) {
      for (const sql of statements(name)) sqlite.exec(sql);
    }
    sqlite.exec(`
      INSERT INTO tracked_ups (uid, name, roles_json, created_at, updated_at)
      VALUES ('10', 'A', '["archiver"]', 't1', 't'),
             ('20', 'B', '["archiver"]', 't1', 't'),
             ('30', 'C', '["archiver","clipper"]', 't0', 't'),
             ('40', 'D', '["clipper"]', 't0', 't'),
             ('50', 'E', '["archiver"]', 't2', 't'),
             ('60', 'F', '["archiver"]', 't3', 't');
      INSERT INTO site_settings (key, value_json, updated_at)
      VALUES ('video_source_priority',
        '{"uploaderOrder":[{"uid":"missing"},{"uid":"60"},{"uid":"40"},{"uid":null},{"uid":"50"},{"uid":"60"}]}', 't'),
        ('other_setting', '{}', 't');
    `);
    const [addColumn, backfill, removeLegacy] = statements(migration);
    sqlite.exec(addColumn);
    const select = sqlite.query("SELECT uid, source_priority FROM tracked_ups ORDER BY uid");
    const expected = [
      { uid: "10", source_priority: 4 }, { uid: "20", source_priority: 5 },
      { uid: "30", source_priority: 3 }, { uid: "40", source_priority: null },
      { uid: "50", source_priority: 2 }, { uid: "60", source_priority: 1 },
    ];
    for (let attempt = 0; attempt < 2; attempt++) {
      sqlite.exec(backfill);
      sqlite.exec(removeLegacy);
      expect(select.all()).toEqual(expected);
      expect(sqlite.query("SELECT key FROM site_settings ORDER BY key").all()).toEqual([{ key: "other_setting" }]);
    }
  } finally { sqlite.close(); }
});

it("maps historical work statuses and preserves valid statuses", () => {
  const sqlite = new Database(":memory:");
  try {
    const directory = join(process.cwd(), "drizzle");
    const migration = "0007_shrink_work_statuses.sql";
    const execute = (name: string) => {
      for (const statement of readFileSync(join(directory, name), "utf8").split("--> statement-breakpoint")) {
        if (statement.trim()) sqlite.exec(statement);
      }
    };
    for (const name of readdirSync(directory).filter(x => x.endsWith(".sql") && x < migration).sort()) execute(name);
    const rows = [
      ["offline", "anime", "completed_offline", "completed"],
      ["tried", "game", "tried", "paused"],
      ["dropped", "anime", "dropped", "paused"],
      ["watch-recurring", "movie", "recurring", "in_progress"],
      ["game-recurring", "game", "recurring", "recurring"],
      ["progress", "anime", "in_progress", "in_progress"],
      ["completed", "game", "completed", "completed"],
      ["paused", "anime", "paused", "paused"],
    ];
    const insert = sqlite.prepare("INSERT INTO works(id,slug,category,title,status,created_at,updated_at) VALUES(?,?,?,?,?,'t','t')");
    for (const [id, category, status] of rows) insert.run(id, id, category, id, status);
    execute(migration);
    for (const [id, , , expected] of rows) {
      expect(sqlite.prepare("SELECT status FROM works WHERE id=?").get(id)).toEqual({ status: expected });
    }
  } finally { sqlite.close(); }
});

it("cleans historical game episodes while migrating", () => {
  const sqlite = new Database(":memory:");
  try {
    const directory = join(process.cwd(), "drizzle");
    const execute = (name: string) => {
      for (const statement of readFileSync(join(directory, name), "utf8").split("--> statement-breakpoint")) {
        if (statement.trim()) sqlite.exec(statement);
      }
    };
    for (const name of readdirSync(directory).filter(x => x.endsWith(".sql") && x < "0003_lazy_avengers.sql").sort()) execute(name);
    sqlite.exec(`INSERT INTO works(id,slug,category,title,current_episode,total_episodes,created_at,updated_at) VALUES
      ('g','g','game','Game',5,10,'t','t'),('w','w','anime','Watch',5,10,'t','t');
      INSERT INTO streams(id,stream_date,title,created_at,updated_at) VALUES ('s','2026-01-01','S','t','t');
      INSERT INTO stream_works(stream_id,work_id,episode_end,created_at,updated_at) VALUES ('s','g',5,'t','t'),('s','w',5,'t','t');`);
    execute("0003_lazy_avengers.sql");
    expect(sqlite.prepare("SELECT current_episode, total_episodes FROM works WHERE id='g'").get()).toMatchObject({ current_episode: null, total_episodes: null });
    expect(sqlite.prepare("SELECT episode_end FROM stream_works WHERE work_id='g'").get()).toMatchObject({ episode_end: null });
    expect(sqlite.prepare("SELECT current_episode, total_episodes FROM works WHERE id='w'").get()).toMatchObject({ current_episode: 5, total_episodes: 10 });
    expect(sqlite.prepare("SELECT episode_end FROM stream_works WHERE work_id='w'").get()).toMatchObject({ episode_end: 5 });
  } finally { sqlite.close(); }
});

it("migrates legacy commentary to the other category without dropping stream links", () => {
  const sqlite = new Database(":memory:");
  try {
    const directory = join(process.cwd(), "drizzle");
    const sqlFiles = readdirSync(directory).filter(name => name.endsWith(".sql")).sort();
    const migration = "0009_silky_killer_shrike.sql";
    const statements = (name: string) =>
      readFileSync(join(directory, name), "utf8").split("--> statement-breakpoint").filter(sql => sql.trim());
    for (const name of sqlFiles.filter(name => name < migration)) {
      for (const sql of statements(name)) sqlite.exec(sql);
    }
    sqlite.exec(`INSERT INTO works(id,slug,category,title,created_at,updated_at) VALUES
      ('c','c','commentary','Commentary','t','t'),('w','w','other','Other','t','t'),('g','g','game','Game','t','t');
      INSERT INTO streams(id,stream_date,title,created_at,updated_at) VALUES ('s','2026-01-01','Stream','t','t');
      INSERT INTO stream_works(stream_id,work_id,episode_end,created_at,updated_at) VALUES ('s','c',5,'t','t');`);
    const [addColumn, backfill] = statements(migration);
    sqlite.exec(addColumn);
    sqlite.exec(backfill);
    sqlite.exec(backfill);
    expect(sqlite.query("SELECT id, category, is_commentary FROM works ORDER BY id").all()).toEqual([
      { id: "c", category: "other", is_commentary: 1 },
      { id: "g", category: "game", is_commentary: 0 },
      { id: "w", category: "other", is_commentary: 0 },
    ]);
    expect(sqlite.query("SELECT work_id, episode_end FROM stream_works").all()).toEqual([
      { work_id: "c", episode_end: 5 },
    ]);
  } finally { sqlite.close(); }
});

it("loads the S1 schema without legacy tables", () => {
  const db = createTestDb();
  try {
    const names = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x => x.name);
    for (const name of ["works", "streams", "stream_works", "stream_videos", "clips", "tracked_ups", "contributors", "blocklist", "site_settings", "suggestions", "ingest_jobs", "live_sessions", "admin_users", "admin_login_codes", "admin_audit_logs"]) expect(names).toContain(name);
    for (const name of ["tags", "stream_tags", "stream_categories", "segments", "uploaders", "video_sources", "submissions"]) expect(names).not.toContain(name);
    expect(db.sqlite.prepare("PRAGMA table_info(works)").all()).toContainEqual(expect.objectContaining({ name: "progress_summary", notnull: 0 }));
    expect(db.sqlite.prepare("PRAGMA table_info(clips)").all()).toContainEqual(expect.objectContaining({ name: "last_checked_at", notnull: 0 }));
    expect(db.sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally { db.close(); }
});

it.each(["streams", "works"])("enforces cascade and set-null when deleting %s", (table) => {
  const db = createTestDb();
  try {
    db.sqlite.exec(`
      INSERT INTO works(id,slug,category,title,created_at,updated_at) VALUES ('w','slug','game','W','t','t');
      INSERT INTO streams(id,stream_date,title,created_at,updated_at) VALUES ('s','2026-01-01','S','t','t');
      INSERT INTO stream_works(stream_id,work_id,created_at,updated_at) VALUES ('s','w','t','t');
      INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_name,created_at,updated_at) VALUES ('v','s','BV1234567890','V','U','t','t');
      INSERT INTO clips(id,bvid,work_id,stream_id,title,uploader_name,created_at,updated_at) VALUES ('c','BV1234567891','w','s','C','U','t','t');
    `);
    db.sqlite.exec(`DELETE FROM ${table}`);
    expect(db.sqlite.prepare("SELECT * FROM stream_works").all()).toHaveLength(0);
    expect(db.sqlite.prepare("SELECT * FROM stream_videos").all()).toHaveLength(table === "streams" ? 0 : 1);
    expect(db.sqlite.prepare(`SELECT ${table === "streams" ? "stream_id" : "work_id"} AS id FROM clips`).get()?.id).toBeNull();
  } finally { db.close(); }
});

it("enforces S1 unique keys", () => {
  const db = createTestDb();
  try {
    db.sqlite.exec(`
      INSERT INTO works(id,slug,category,title,external_ref,created_at,updated_at) VALUES ('w','slug','game','W','ref','t','t');
      INSERT INTO streams(id,stream_date,title,created_at,updated_at) VALUES ('s','2026-01-01','S','t','t');
      INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_name,created_at,updated_at) VALUES ('v','s','BV1234567890','V','U','t','t');
      INSERT INTO clips(id,bvid,title,uploader_name,created_at,updated_at) VALUES ('c','BV1234567890','C','U','t','t');
      INSERT INTO blocklist(target_type,target_value,created_at) VALUES ('uid','123','t');
    `);
    for (const sql of [
      "INSERT INTO works(id,slug,category,title,created_at,updated_at) VALUES ('x','slug','game','X','t','t')",
      "INSERT INTO works(id,slug,category,title,external_ref,created_at,updated_at) VALUES ('x','x','game','X','ref','t','t')",
      "INSERT INTO stream_videos(id,stream_id,bvid,title,uploader_name,created_at,updated_at) VALUES ('x','s','BV1234567890','V','U','t','t')",
      "INSERT INTO clips(id,bvid,title,uploader_name,created_at,updated_at) VALUES ('x','BV1234567890','C','U','t','t')",
      "INSERT INTO blocklist(target_type,target_value,created_at) VALUES ('uid','123','t')",
    ]) expect(() => db.sqlite.exec(sql)).toThrow(/UNIQUE/);
  } finally { db.close(); }
});

it("enforces login code uniqueness and cascades user deletion", () => {
  const test = createTestDb();
  try {
    test.sqlite.exec(`INSERT INTO admin_users(uid,name,created_at,updated_at) VALUES ('u','User','t','t');
      INSERT INTO admin_login_codes(id,target_uid,code_hash,issued_by_name,expires_at,created_at)
      VALUES ('c','u','hash','Admin','t','t');`);
    expect(() => test.sqlite.exec(`INSERT INTO admin_login_codes(id,target_uid,code_hash,issued_by_name,expires_at,created_at)
      VALUES ('c2','u','hash','Admin','t','t')`)).toThrow(/UNIQUE/);
    expect(test.sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    test.sqlite.exec("DELETE FROM admin_users WHERE uid='u'");
    expect(test.sqlite.prepare("SELECT * FROM admin_login_codes").all()).toEqual([]);
    expect(test.sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally { test.close(); }
});
