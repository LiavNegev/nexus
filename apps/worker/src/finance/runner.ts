import { syncStartDate, type SyncResult } from "@panel/core/finance";
import { claimNextSync, readCredentials, requeueInterruptedSyncs, saveSyncResult } from "@panel/core/finance-store";
import { createNotification } from "@panel/core/notifications";
import type { Database } from "@panel/db";
import { isScraperProvider, scrapeWithLibrary } from "./israeli-scrapers";
import { syncMeitav } from "./meitav";

const POLL_MS = 10_000;
// A hung browser must not block every later sync.
const HARD_TIMEOUT_MS = 5 * 60 * 1000;

function withTimeout(work: Promise<SyncResult>): Promise<SyncResult> {
  return Promise.race([
    work,
    new Promise<SyncResult>((resolve) =>
      setTimeout(() => resolve({ ok: false, errorType: "timeout", message: "The sync did not finish within 5 minutes" }), HARD_TIMEOUT_MS),
    ),
  ]);
}

/**
 * Works through the sync queue one connection at a time (a headless browser is
 * heavy, and banks dislike parallel logins). The web app and the schedule add
 * to the queue by setting `syncRequestedAt`.
 */
export function startFinanceRunner(db: Database): () => void {
  let busy = false;
  let stopped = false;

  const drain = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      for (;;) {
        const connection = await claimNextSync(db);
        if (!connection || stopped) break;
        const startedAt = new Date();
        const wasOk = connection.lastSuccessAt !== null && connection.lastErrorType === null;
        console.log(`[finance] syncing ${connection.provider} (${connection.id})`);

        let result: SyncResult;
        try {
          const credentials = readCredentials(connection);
          result = await withTimeout(
            isScraperProvider(connection.provider)
              ? scrapeWithLibrary(connection.provider, credentials, syncStartDate(connection.lastSuccessAt, startedAt))
              : syncMeitav(credentials),
          );
        } catch (error) {
          result = { ok: false, errorType: "unknown", message: error instanceof Error ? error.message : String(error) };
        }

        const added = await saveSyncResult(db, connection, startedAt, result);
        const seconds = Math.round((Date.now() - startedAt.getTime()) / 1000);
        if (result.ok) {
          console.log(`[finance] ${connection.provider} ok in ${seconds}s: ${result.accounts.length} account(s), ${added} new transaction(s)`);
        } else {
          console.warn(`[finance] ${connection.provider} failed in ${seconds}s: ${result.errorType}: ${result.message}`);
          // Tell the user once when a connection that used to work breaks.
          if (wasOk) {
            await createNotification(db, {
              userId: connection.userId,
              module: "finance",
              kind: "finance.syncFailed",
              severity: "warning",
              params: { name: connection.label },
              link: "/finance?tab=connections",
              dedupeKey: `finance:sync-failed:${connection.id}`,
            });
          }
        }
      }
    } catch (error) {
      console.error("[finance] runner error:", error);
    } finally {
      busy = false;
    }
  };

  void requeueInterruptedSyncs(db)
    .catch((error: unknown) => console.error("[finance] could not requeue:", error))
    .then(drain);
  const timer = setInterval(() => void drain(), POLL_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
