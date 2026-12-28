import { deliverPushes } from "@panel/core/push-outbox";
import type { Database } from "@panel/db";

const INTERVAL_MS = 5_000;

/** Pushes new notifications to browsers within seconds, whichever process wrote them. */
export function startPushSender(db: Database): () => void {
  let running = false;
  const tick = async () => {
    if (running) return; // a slow push service must not pile up runs
    running = true;
    try {
      const { sent, failed, gone } = await deliverPushes(db);
      if (sent || failed || gone) console.log(`[web-push] ${sent} sent, ${failed} failed, ${gone} subscription(s) gone`);
    } catch (error) {
      console.error("[web-push] failed:", error instanceof Error ? error.message : error);
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), INTERVAL_MS);
  return () => clearInterval(timer);
}
