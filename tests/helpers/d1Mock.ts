import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

export function createTestD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  const directory = join(process.cwd(), "drizzle");
  for (const name of readdirSync(directory).filter((x) => x.endsWith(".sql")).sort()) {
    for (const statement of readFileSync(join(directory, name), "utf8").split("--> statement-breakpoint")) {
      if (statement.trim()) sqlite.exec(statement);
    }
  }
  class Statement {
    constructor(private sql: string, private args: SQLInputValue[] = []) {}
    bind(...args: SQLInputValue[]) { return new Statement(this.sql, args); }
    async raw() { const statement = sqlite.prepare(this.sql); statement.setReturnArrays(true); return statement.all(...this.args); }
    async all() { return { success: true, results: sqlite.prepare(this.sql).all(...this.args), meta: {} }; }
    async first(column?: string) {
      const row = sqlite.prepare(this.sql).get(...this.args);
      return column && row ? row[column] : row ?? null;
    }
    async run() {
      const result = sqlite.prepare(this.sql).run(...this.args);
      return { success: true, results: [], meta: { changes: result.changes, last_row_id: result.lastInsertRowid } };
    }
  }
  const d1 = {
    prepare(sql: string) { return new Statement(sql); },
    async batch(statements: Statement[]) {
      sqlite.exec("BEGIN");
      try { const result = []; for (const statement of statements) result.push(await statement.run()); sqlite.exec("COMMIT"); return result; }
      catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    },
    async exec(sql: string) { sqlite.exec(sql); return { count: 0, duration: 0 }; },
  } as unknown as D1Database;
  return { d1, sqlite };
}
