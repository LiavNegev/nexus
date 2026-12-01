import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema/index";

export { schema };
export type Database = NodePgDatabase<typeof schema>;

export function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return url;
}

export function createDatabase(connectionString = requireDatabaseUrl()): {
  db: Database;
  pool: Pool;
} {
  const pool = new Pool({ connectionString, max: 10 });
  return { db: drizzle(pool, { schema }), pool };
}

// One pool per process. The global survives Next.js dev hot reloads.
const globalStore = globalThis as unknown as { __panelDb?: { db: Database; pool: Pool } };

export function getDb(): Database {
  globalStore.__panelDb ??= createDatabase();
  return globalStore.__panelDb.db;
}
