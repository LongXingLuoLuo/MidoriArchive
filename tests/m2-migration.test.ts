import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

it("preserves populated links and foreign-key actions when upgrading in a transaction", () => {
  const database = new DatabaseSync(":memory:");
  try {
    database.exec("PRAGMA foreign_keys=ON");
    const files = readdirSync("drizzle").filter((name) => name.endsWith(".sql")).sort();
    const migration = (prefix: string) => readFileSync(`drizzle/${files.find((name) => name.startsWith(prefix))!}`, "utf8");
    database.exec(migration("0000"));
    // Some local databases applied the originally generated 0001 without SET NULL.
    database.exec(migration("0001").replace("REFERENCES uploaders(id) ON DELETE SET NULL", "REFERENCES uploaders(id)"));
    database.exec(`
      INSERT INTO streams(id, stream_date, title, created_at, updated_at) VALUES ('s','2026-01-01','s','t','t');
      INSERT INTO uploaders(id, uid, name, created_at, updated_at) VALUES ('u','123','u','t','t');
      INSERT INTO video_sources(id, stream_id, bvid, title, uploader_name, uploader_id, source_type, created_at, updated_at)
        VALUES ('v','s','BV1234567890','v','snapshot','u','official','t','t');
      INSERT INTO segments(id, stream_id, source_id, segment_type, title, created_at, updated_at) VALUES ('n','s','v','chat','n','t','t');
      INSERT INTO submissions(id, type, target_source_id, payload_json, ip_hash, created_at, updated_at) VALUES ('p','correction','v','{}','x','t','t');
      BEGIN;
    `);
    database.exec(migration("0002"));
    database.exec("COMMIT");
    expect(database.prepare("SELECT uploader_id FROM video_sources WHERE id='v'").get()?.uploader_id).toBe("u");
    expect(database.prepare("SELECT source_id FROM segments WHERE id='n'").get()?.source_id).toBe("v");
    expect(database.prepare("SELECT target_source_id FROM submissions WHERE id='p'").get()?.target_source_id).toBe("v");
    expect(database.prepare("PRAGMA foreign_key_check").all()).toHaveLength(0);
    database.exec("DELETE FROM uploaders WHERE id='u'");
    expect(database.prepare("SELECT uploader_id FROM video_sources WHERE id='v'").get()?.uploader_id).toBeNull();
    database.exec("DELETE FROM streams WHERE id='s'");
    expect(database.prepare("SELECT COUNT(*) AS n FROM video_sources").get()?.n).toBe(0);
  } finally { database.close(); }
});

it("upgrades legacy orphan segments and duplicate tags with intact foreign keys", () => {
  const database = new DatabaseSync(":memory:");
  try {
    database.exec("PRAGMA foreign_keys=ON");
    const files = readdirSync("drizzle").filter((name) => name.endsWith(".sql")).sort();
    for (const file of files.filter((name) => name < "0004")) database.exec(readFileSync(`drizzle/${file}`, "utf8"));
    database.exec(`
      INSERT INTO streams(id,stream_date,title,created_at,updated_at) VALUES ('s','2020-01-01','S','t','t');
      INSERT INTO works(id,slug,category,title,created_at,updated_at) VALUES ('w','w','game','W','t','t');
      INSERT INTO video_sources(id,stream_id,bvid,title,uploader_name,source_type,created_at,updated_at) VALUES ('v','s','BV1234567890','V','U','official','t','t');
      INSERT INTO segments(id,stream_id,source_id,work_id,segment_type,title,created_at,updated_at) VALUES ('a','s','v','w','game','A','t','t'),('b','s',NULL,'w','chat','B','t','t');
      INSERT INTO tags(id,slug,name) VALUES ('a','a','same'),('b','b','same');
    `);
    database.exec("BEGIN");
    database.exec(readFileSync(`drizzle/${files.find((name) => name.startsWith("0004"))!}`, "utf8"));
    database.exec("COMMIT");
    expect(database.prepare("SELECT id,segment_type FROM segments").all()).toMatchObject([{ id: "a", segment_type: null }]);
    expect(database.prepare("SELECT * FROM stream_works").all()).toHaveLength(1);
    expect(database.prepare("SELECT DISTINCT name FROM tags").all()).toHaveLength(2);
    expect(database.prepare("PRAGMA foreign_key_check").all()).toHaveLength(0);
    database.exec("DELETE FROM video_sources WHERE id='v'");
    expect(database.prepare("SELECT * FROM segments").all()).toHaveLength(0);
  } finally { database.close(); }
});

it("applies 0000 through 0008 and preserves existing work, source and uploader data", () => {
  const database = new DatabaseSync(":memory:");
  try {
    database.exec("PRAGMA foreign_keys=ON");
    const files = readdirSync("drizzle").filter((name) => name.endsWith(".sql")).sort();
    for (const file of files.filter((name) => name < "0005")) database.exec(readFileSync(`drizzle/${file}`, "utf8"));
    database.exec("INSERT INTO works(id,slug,category,title,cover_url,created_at,updated_at) VALUES ('w','w','anime','Work','landscape','t','t')");
    database.exec("INSERT INTO uploaders(id,uid,name,created_at,updated_at) VALUES ('u','123','Old','t','t')");
    database.exec(readFileSync(`drizzle/${files.find((name) => name.startsWith("0005"))!}`, "utf8"));
    database.exec(readFileSync(`drizzle/${files.find((name) => name.startsWith("0006"))!}`, "utf8"));
    database.exec(readFileSync(`drizzle/${files.find((name) => name.startsWith("0007"))!}`, "utf8"));
    database.exec("INSERT INTO streams(id,stream_date,title,created_at,updated_at) VALUES ('s','2020-01-01','Stream','t','t')");
    database.exec("INSERT INTO video_sources(id,stream_id,bvid,title,uploader_name,source_type,created_at,updated_at) VALUES ('v','s','BV1234567890','Old video','Old','official','t','t')");
    database.exec(readFileSync(`drizzle/${files.find((name) => name.startsWith("0008"))!}`, "utf8"));
    expect(database.prepare("SELECT title,cover_url FROM video_sources").get()).toMatchObject({ title: "Old video", cover_url: null });
    database.exec("INSERT INTO site_settings(key,value_json,updated_at) VALUES ('test','{}','t')");
    expect(database.prepare("SELECT key FROM site_settings").get()?.key).toBe("test");
    expect(database.prepare("SELECT title,cover_url,poster_url FROM works").get()).toMatchObject({ title: "Work", cover_url: "landscape", poster_url: null });
    expect(database.prepare("SELECT name,avatar_url FROM uploaders").get()).toMatchObject({ name: "Old", avatar_url: null });
    database.exec("INSERT INTO contributors(id,name,created_at,updated_at) VALUES ('c1','One','t','t'),('c2','Two','t','t')");
    expect(database.prepare("SELECT COUNT(*) AS n FROM contributors").get()?.n).toBe(2);
    expect(database.prepare("PRAGMA foreign_key_check").all()).toHaveLength(0);
  } finally { database.close(); }
});
