import { schema } from "@panel/db";
import { readLatestRelease } from "@panel/core/mobile-release";
import { broadcastAppUpdate, loadServiceAccount } from "@panel/core/push";
import { eq, inArray } from "drizzle-orm";
import type { JobContext } from "../../jobs";

const STATE_KEY = "mobile.last-notified-version";
let warnedNoFirebase = false;

/**
 * Tells registered app installs when a newer APK is published (ADR-025). The last version we
 * announced lives in system_state, so each release is pushed once. Without a Firebase service
 * account the job does nothing: the app still checks by itself every 12 hours.
 */
export async function pushAppUpdate({ db }: JobContext): Promise<void> {
  const file = process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
  if (!file) {
    if (!warnedNoFirebase) console.log("[mobile.push-app-update] FIREBASE_SERVICE_ACCOUNT_FILE is not set: push is off");
    warnedNoFirebase = true;
    return;
  }
  const release = await readLatestRelease();
  if (!release) return;
  const [state] = await db.select({ value: schema.systemState.value }).from(schema.systemState).where(eq(schema.systemState.key, STATE_KEY));
  const last = typeof state?.value?.versionCode === "number" ? state.value.versionCode : 0;
  if (release.versionCode <= last) return;

  const devices = await db.select({ pushToken: schema.mobileDevices.pushToken }).from(schema.mobileDevices);
  const tokens = [...new Set(devices.map((d) => d.pushToken))];
  const account = await loadServiceAccount(file);
  const result = await broadcastAppUpdate(account, tokens, { versionCode: release.versionCode, versionName: release.versionName });
  if (result.dead.length > 0) await db.delete(schema.mobileDevices).where(inArray(schema.mobileDevices.pushToken, result.dead));
  // Record only when nothing was left undelivered, so a Firebase outage retries on the next run.
  if (result.failed === 0) {
    await db
      .insert(schema.systemState)
      .values({ key: STATE_KEY, value: { versionCode: release.versionCode } })
      .onConflictDoUpdate({ target: schema.systemState.key, set: { value: { versionCode: release.versionCode }, updatedAt: new Date() } });
  }
  console.log(`[mobile.push-app-update] v${release.versionCode}: sent ${result.sent}, failed ${result.failed}, removed ${result.dead.length} dead token(s)`);
}
