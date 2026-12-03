import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import * as schema from "./schema";

export function createDb(sqlite: Database) {
  return drizzle(sqlite, { schema });
}
export type DbClient = ReturnType<typeof createDb>;
export type DbTransaction = Parameters<Parameters<DbClient["transaction"]>[0]>[0];
export interface SqliteConnection {
  sqlite: Database;
  db: DbClient;
  close: () => void;
}
export function createSqliteConnection(filename: string): SqliteConnection {
  if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true });
  const sqlite = new Database(filename, { create: true });
  sqlite.exec("PRAGMA journal_mode = WAL;");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec("PRAGMA busy_timeout = 5000;");
  const db = createDb(sqlite);
  return { sqlite, db, close: () => sqlite.close() };
}
export function runMigrations(db: DbClient, migrationsFolder = join(process.cwd(), "drizzle")): void {
  migrate(db, { migrationsFolder });
}
