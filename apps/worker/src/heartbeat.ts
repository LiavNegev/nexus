import { schema, type Database } from "@panel/db";

export const HEARTBEAT_KEY = "worker.heartbeat";
const INTERVAL_MS = 60_000;

/** Records that the worker is alive; the dashboard reads this row. */
export function startHeartbeat(db: Database): () => void {
  const startedAt = new Date().toISOString();
  const beat = async () => {
    try {
      await db
        .insert(schema.systemState)
        .values({ key: HEARTBEAT_KEY, value: { startedAt }, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: schema.systemState.key,
          set: { value: { startedAt }, updatedAt: new Date() },
        });
    } catch (error) {
      console.error("[heartbeat] failed:", error);
    }
  };
  void beat();
  const timer = setInterval(() => void beat(), INTERVAL_MS);
  return () => clearInterval(timer);
}
