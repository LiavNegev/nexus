import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { ensureAgentRole } from "./agent-role";
import { createDatabase } from "./index";

export async function runMigrations(): Promise<void> {
  const migrationsFolder = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
  const { db, pool } = createDatabase();
  try {
    await migrate(db, { migrationsFolder });
    // The app store's agent logs in with its own, narrow role (see agent-role.ts).
    const agentPassword = process.env.APP_AGENT_DB_PASSWORD;
    if (agentPassword) await ensureAgentRole(pool, agentPassword);
    else console.warn("APP_AGENT_DB_PASSWORD is not set: the app store agent will not be able to log in");
  } finally {
    await pool.end();
  }
}
