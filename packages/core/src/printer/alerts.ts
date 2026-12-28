import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import { eq, isNotNull, and, sql } from "drizzle-orm";
import type { HaState } from "../home-assistant/client";
import { getHomeAssistantForOwner, type HomeAssistantHandle } from "../home-assistant/store";
import { createNotification } from "../notifications";
import { readNotificationPrefs, wants, type NotificationPrefs } from "../preferences";
import { buildPrinterStatus, mapPrintState, SUFFIXES, type PrinterStatus } from "./bambu";

// "Print finished" and "print failed", from what Home Assistant reports. Only GET requests:
// nothing is changed in Home Assistant or on the printer.

const { moduleInstances, systemState, user, userPreferences } = schema;

type State = PrinterStatus["state"];

/** The last state worth remembering, per person. */
export interface SeenPrint {
  prefix: string;
  state: State;
  /** ISO time of the last answer that made sense. */
  seenAt: string;
}

const STATE_KEY = "printer.lastState";
/** After a longer silence we no longer know which print the old state was about. */
const FORGET_AFTER_MS = 24 * 60 * 60_000;

const known = (state: State) => state !== "offline" && state !== "unknown";

/**
 * What the change means. No alert the first time a printer is seen, nor while it (or Home
 * Assistant) does not answer; a print that ended during such a gap is reported when it is over.
 */
export function printTransition(last: SeenPrint | undefined, prefix: string, state: State, now: Date): "finished" | "failed" | null {
  if (state !== "finished" && state !== "failed") return null;
  if (!last || last.prefix !== prefix || now.getTime() - Date.parse(last.seenAt) > FORGET_AFTER_MS) return null;
  return last.state === "printing" || last.state === "paused" ? state : null;
}

/** What to remember after this answer: an answer without a real state keeps the last one. */
export const nextSeen = (last: SeenPrint | undefined, prefix: string, state: State, now: Date): SeenPrint | undefined =>
  known(state) ? { prefix, state, seenAt: now.toISOString() } : last?.prefix === prefix ? last : undefined;

/**
 * A print stopped by a person ends as "failed" too. The integration then shows this error on its
 * print_error sensor ("The task was canceled"), but only for a few seconds, so its recent history counts.
 */
const CANCELLED = "0300_400C";
export const wasCancelled = (errors: readonly Pick<HaState, "attributes">[]) => errors.some((s) => String(s.attributes?.code ?? "").toUpperCase().replace("-", "_") === CANCELLED);

async function cancelled(ha: HomeAssistantHandle, prefix: string, since: Date): Promise<boolean> {
  try {
    return wasCancelled(await ha.client.getHistory(`binary_sensor.${prefix}_print_error`, since));
  } catch {
    return false; // no history (recorder off): better an alert too many than a missed failure
  }
}

async function check(db: Database, person: { id: string; prefix: string; prefs: NotificationPrefs }, last: SeenPrint | undefined, now: Date): Promise<SeenPrint | undefined> {
  const { id, prefix, prefs } = person;
  const ha = await getHomeAssistantForOwner(db, id);
  if (!ha) return undefined;
  const status = await ha.client.getState(`sensor.${prefix}_${SUFFIXES.status[0]}`);
  const state = status ? mapPrintState(status.state) : "unknown";
  const outcome = printTransition(last, prefix, state, now);
  if (outcome) {
    const type = outcome === "finished" ? "printerFinished" : "printerFailed";
    const silent = !wants(prefs, type) || (outcome === "failed" && (await cancelled(ha, prefix, new Date(Date.parse(last!.seenAt) - 60_000))));
    if (!silent) {
      const { jobName } = buildPrinterStatus(await ha.getStates(), prefix);
      await createNotification(db, {
        userId: id,
        module: "printer",
        kind: `printer.${outcome}`,
        severity: outcome === "failed" ? "warning" : "info",
        params: { name: jobName ?? "" },
        link: "/printer",
        // Written before the new state is stored: after a crash in between, the same end is not told twice.
        dedupeKey: `printer:${prefix}:${outcome}:${status!.last_changed}`,
        once: true,
      });
    }
  }
  return nextSeen(last, prefix, state, now);
}

/** One look at every printer whose owner wants to hear about it. */
export async function checkPrinters(db: Database, now = new Date()): Promise<void> {
  const prefix = sql<string | null>`${moduleInstances.settings}->>'entityPrefix'`;
  const rows = await db
    .select({ id: user.id, prefix, stored: userPreferences.notifications })
    .from(moduleInstances)
    .innerJoin(user, eq(moduleInstances.ownerId, user.id))
    .leftJoin(userPreferences, eq(userPreferences.userId, user.id))
    .where(and(eq(moduleInstances.module, "printer"), isNotNull(prefix)));
  const people = rows.flatMap(({ id, prefix: name, stored }) => {
    const prefs = readNotificationPrefs(stored);
    return name && (wants(prefs, "printerFinished") || wants(prefs, "printerFailed")) ? [{ id, prefix: name, prefs }] : [];
  });

  const [row] = await db.select({ value: systemState.value }).from(systemState).where(eq(systemState.key, STATE_KEY)).limit(1);
  const before = (row?.value ?? {}) as Record<string, SeenPrint>;
  if (!people.length && !Object.keys(before).length) return;

  // Whoever is not on the list any more is forgotten, so switching alerts back on starts fresh.
  const after: Record<string, SeenPrint> = {};
  await Promise.all(
    people.map(async (person) => {
      const last = before[person.id];
      // Home Assistant not answering is not news about the print: keep what we knew.
      const seen = await check(db, person, last, now).catch(() => last);
      if (seen) after[person.id] = seen;
    }),
  );
  await db
    .insert(systemState)
    .values({ key: STATE_KEY, value: after })
    .onConflictDoUpdate({ target: systemState.key, set: { value: after, updatedAt: now } });
}
