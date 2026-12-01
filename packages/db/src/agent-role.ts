import type { Pool } from "pg";

/**
 * The app agent holds the Docker socket, so it gets its own Postgres login that
 * can only touch the tables it needs: app jobs and installs, and adding
 * notifications. Run after every migration; it is idempotent.
 */
export const AGENT_ROLE = "panel_agent";

const GRANTS = [
  // Installs are created by the web app; the agent only updates and removes them.
  "REVOKE INSERT ON app_installs FROM panel_agent",
  "GRANT SELECT, UPDATE, DELETE ON app_installs TO panel_agent",
  "GRANT SELECT, UPDATE ON app_jobs TO panel_agent",
  "GRANT SELECT, INSERT ON notifications TO panel_agent",
];

export async function ensureAgentRole(pool: Pool, password: string): Promise<void> {
  if (password.length < 16) throw new Error("APP_AGENT_DB_PASSWORD must be at least 16 characters");
  const client = await pool.connect();
  try {
    const { rowCount } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [AGENT_ROLE]);
    if (!rowCount) await client.query(`CREATE ROLE ${AGENT_ROLE} LOGIN`);
    // Utility statements take no bind parameters: let Postgres quote the literals.
    const statements = await client.query<{ password: string; connect: string }>(
      "SELECT format('ALTER ROLE panel_agent WITH LOGIN PASSWORD %L', $1::text) AS password, format('GRANT CONNECT ON DATABASE %I TO panel_agent', current_database()) AS connect",
      [password],
    );
    await client.query(statements.rows[0]!.password);
    await client.query(statements.rows[0]!.connect);
    await client.query("GRANT USAGE ON SCHEMA public TO panel_agent");
    for (const grant of GRANTS) await client.query(grant);
  } finally {
    client.release();
  }
}
