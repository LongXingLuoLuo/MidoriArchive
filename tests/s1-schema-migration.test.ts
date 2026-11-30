import { expect, it } from "vitest";
import { createTestD1 } from "./helpers/d1Mock";

it("loads the S1 schema without legacy tables", () => {
  const db = createTestD1();
  try {
    const names = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x => x.name);
    for (const name of ["works", "streams", "stream_works", "stream_videos", "clips", "tracked_ups", "contributors", "blocklist", "site_settings", "suggestions", "ingest_jobs"]) expect(names).toContain(name);
    for (const name of ["tags", "stream_tags", "stream_categories", "segments", "uploaders", "video_sources", "submissions"]) expect(names).not.toContain(name);
    expect(db.sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally { db.sqlite.close(); }
});

it.each(["streams", "works"])("enforces cascade and set-null when deleting %s", (table) => {
  const db = createTestD1();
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
  } finally { db.sqlite.close(); }
});

it("enforces S1 unique keys", () => {
  const db = createTestD1();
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
  } finally { db.sqlite.close(); }
});
