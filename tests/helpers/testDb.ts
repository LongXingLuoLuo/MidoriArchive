import { createSqliteConnection, runMigrations } from "../../src/server/db";

export function createTestDb() {
  const connection = createSqliteConnection(":memory:");
  runMigrations(connection.db);
  return connection;
}
