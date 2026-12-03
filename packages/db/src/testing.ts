import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { createDatabase, type Database } from "./index";

/**
 * Throwaway databases for tests that need real Postgres (authorization, migrations).
 * Set TEST_DATABASE_URL to a server where the user may CREATE DATABASE, e.g.
 * postgres://postgres:test@127.0.0.1:5434/nexus_test (see docs/contributing.md).
 * Each call creates a fresh database with all migrations applied; drop() removes it.
 */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;

export interface TestDatabase {
  db: Database;
  url: string;
  drop(): Promise<void>;
}

export async function createTestDatabase(): Promise<TestDatabase> {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is not set");
  const name = `nexus_t_${randomBytes(6).toString("hex")}`;
  const admin = new Pool({ connectionString: testDatabaseUrl, max: 1 });
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(testDatabaseUrl);
  url.pathname = `/${name}`;
  const { db, pool } = createDatabase(url.toString());
  // DROP DATABASE ... WITH (FORCE) terminates any connection still open (code 57P01), and pg
  // reports that as an "error" event; without a listener it crashes the test run. Only that
  // expected teardown error is ignored; anything else is still thrown.
  let dropping = false;
  pool.on("error", (error: Error & { code?: string }) => {
    if (dropping && error.code === "57P01") return;
    throw error;
  });
  const migrationsFolder = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
  await migrate(db, { migrationsFolder });
  return {
    db,
    url: url.toString(),
    async drop() {
      dropping = true;
      await pool.end();
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}
